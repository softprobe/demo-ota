"""Forward recorded preparations to Lisa and publish Lisa's failures in local Blackbox."""
import hashlib
import json
import os
import re
import sqlite3
import sys
import time
from pathlib import Path
from collections import Counter
from datetime import datetime, timezone
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import psycopg
from policy import RULE
from lisa.context import WorkspaceContext
from lisa.repositories.failures import FailureRepository

BOX = "http://blackbox:8091"
LISA = "http://lisa:8082"
AGENT = "travel-agent"
SCOPE = "agent_id='travel-agent' AND service_name='travel-agent'"
STORE = "/home/lisa/travel-monitor.sqlite3"


def api(url, body=None):
    req = Request(url, None if body is None else json.dumps(body).encode(), {"Content-Type": "application/json"})
    with urlopen(req, timeout=30) as res:
        return json.load(res)


def sql(query):
    return api(BOX + "/v1/query/sql", {"sql": query})["rows"]


def valid(session):
    if not re.fullmatch(r"ses_[A-Za-z0-9_-]{1,128}", session):
        raise ValueError("Invalid travel session ID")
    return session


def attribute(key, value):
    if not isinstance(value, str):
        value = json.dumps(value, sort_keys=True)
    return {"key": key, "value": {"stringValue": value}}


def evidence(session, prepare, snapshot):
    # Each preparation is immutable in Lisa. Keep real span IDs so findings open in Blackbox.
    rows = sql(f"""SELECT trace_id, span_id, parent_span_id, message_type, epoch_ns(timestamp)::varchar,
        epoch_ns(end_timestamp)::varchar, http_request_body, http_response_body,
        json_extract_string(to_json(attributes), '$."gen_ai.tool.call.arguments"'),
        json_extract_string(to_json(attributes), '$."gen_ai.tool.call.result"'),
        json_extract_string(to_json(attributes), '$."gen_ai.tool.call.id"'),
        json_extract_string(to_json(attributes), '$."gen_ai.input.messages"'),
        json_extract_string(to_json(attributes), '$."gen_ai.output.messages"')
        FROM traces WHERE {SCOPE} AND session_id='{valid(session)}'
          AND ((ends_with(message_type,'/messages') AND span_kind='Server')
               OR starts_with(message_type,'execute_tool ') OR starts_with(message_type,'invoke_agent '))
        ORDER BY timestamp, span_id""")
    target = next(r for r in rows if r[1] == prepare)
    turns = [r for r in rows if r[3].endswith("/messages")]
    turn = next((r for r in turns if r[0] == target[0]), None)
    if not turn or not turn[7]:
        return None
    turns = [r for r in turns if int(r[4]) <= int(turn[4])]
    if not all(r[6] and r[7] for r in turns):
        return None
    inputs = [json.loads(r[6])["text"] for r in turns]
    spans = []
    def append(row, fields):
        trace, span, parent, name, start, end = row[:6]
        spans.append({"traceId": trace, "spanId": span, "parentSpanId": parent or "", "name": name,
                      "startTimeUnixNano": start, "endTimeUnixNano": end,
                      "attributes": [attribute("sp.session.id", snapshot)] +
                                    [attribute(k, v) for k, v in fields.items()]})
    for index, (row, text) in enumerate(zip(turns, inputs)):
        response = json.loads(row[7])
        messages = (response.get("session") or {}).get("messages")
        tools = [r for r in rows if r[0] == row[0] and r[3].startswith("execute_tool ")]
        fields = {"sp.input": [{"role": "user", "content": text}]}
        if messages:
            reply = messages[-1]
            if reply["role"] != "assistant":
                return None
            history = [m["text"] for m in messages if m["role"] == "user"]
            expected_tools = [t["name"] for t in reply["tools"]]
            fields["sp.output"] = [{"role": "assistant", "content": reply["text"]}]
            append(row, fields)
        else:
            # The compact HTTP response acknowledges completion. The invocation records what the model saw and did.
            agents = [r for r in rows if r[0] == row[0] and r[3].startswith("invoke_agent ")]
            if response.get("completed") is not True or len(agents) != 1 or not all(agents[0][11:13]):
                return None
            agent = agents[0]
            history = ["".join(p["content"] for p in m["parts"] if p["type"] == "text")
                       for m in json.loads(agent[11]) if m["role"] == "user"]
            parts = [p for m in json.loads(agent[12]) if m["role"] == "assistant" for p in m["parts"]]
            expected_tools = [p["name"] for p in parts if p["type"] == "tool_call"]
            output = "".join(p["content"] for p in parts if p["type"] == "text")
            if not output and not expected_tools:
                return None
            append(row, fields)
            if output:
                append(agent, {"sp.output": [{"role": "assistant", "content": output}]})
        if history != inputs[:index + 1] or Counter(expected_tools) != Counter(r[3][13:] for r in tools):
            return None  # Wait for all recorded turns and tool executions.
        for tool in tools:
            if not tool[8] or not tool[9]:
                return None
            append(tool, {"gen_ai.tool.name": tool[3][13:], "gen_ai.tool.call.id": tool[10] or tool[1],
                          "sp.input": tool[8], "sp.output": tool[9]})
    return {"resourceSpans": [{"resource": {"attributes": [attribute("service.name", AGENT),
                attribute("sp.agent.name", AGENT)]}, "scopeSpans": [{"spans": spans}]}]}


def scan(db, policy):
    since, = db.execute("SELECT started FROM monitor").fetchone()
    where = "timestamp >= TIMESTAMP '" + since + "'"
    for (session,) in db.execute("SELECT session FROM replay"):
        where += f" OR session_id='{valid(session)}'"
    revision = hashlib.sha256((policy["id"] + ":" + policy["criteria"]).encode()).hexdigest()[:16]
    for session, trace, span in sql(f"""SELECT session_id,trace_id,span_id FROM traces
          WHERE {SCOPE} AND message_type='execute_tool travel_prepare' AND ({where})"""):
        snapshot = f"{session}.{span}.{revision}"
        if db.execute("SELECT 1 FROM checks WHERE snapshot=?", (snapshot,)).fetchone():
            continue
        bundle = evidence(session, span, snapshot)
        if bundle:
            receipt = api(LISA + "/internal/v1/session-traces", bundle)
            db.execute("INSERT OR IGNORE INTO checks VALUES (?,?,?,?,0)", (session, trace, span, receipt["session_id"]))
            db.commit()
            print("Lisa queued", session, span, flush=True)
    pending = db.execute("SELECT session,trace,span,snapshot FROM checks WHERE finished=0 AND snapshot LIKE ?", ("%." + revision,)).fetchall()
    if not pending:
        return
    with psycopg.connect(os.environ["LISA_DATABASE_READ_URL"]) as conn:
        for session, trace, span, snapshot in pending:
            result = conn.execute("""SELECT e.verdict,e.evaluation_id,t.decision FROM lisa.readable_evaluation_triage t
                LEFT JOIN lisa.readable_evaluations e USING (session_id,policy_id)
                WHERE t.session_id=%s AND t.policy_id=%s ORDER BY e.finished_at DESC NULLS LAST LIMIT 1""",
                (snapshot, policy["id"])).fetchone()
            if not result:
                continue
            verdict, evaluation, decision = result
            if verdict == "fail":
                failures = FailureRepository(WorkspaceContext.from_environment()).list_all()
                failure = next((f for f in failures if f["session_id"] == snapshot and f["policy_id"] == policy["id"]), None)
                if not failure:
                    continue
                reason = failure["rationale"]
                finding_id = "lisa-" + str(evaluation)
                # A retry after a crash must preserve any human review already in Blackbox.
                try:
                    api(BOX + "/api/ops/findings/" + finding_id)
                except HTTPError as error:
                    if error.code != 404:
                        raise
                    api(BOX + "/api/ops/findings", {"findingId": finding_id, "evalRunId": str(evaluation),
                        "evalName": policy["name"], "result": "fail", "agentId": AGENT, "policyId": "travel-passenger-name", "ruleId": policy["id"],
                        "issue": "Itinerary prepared before passenger name confirmation",
                        "expectedBehavior": policy["criteria"], "reason": reason, "whatHappened": reason,
                        "whyWrong": reason, "sessionId": session, "spanId": span, "traceId": trace})
            elif not verdict and decision != "no_violation_found":
                continue
            db.execute("UPDATE checks SET finished=1 WHERE snapshot=?", (snapshot,))
            db.commit()
            print(session, span, verdict or decision, flush=True)


def main():
    db = sqlite3.connect(STORE, timeout=15)
    db.executescript("""CREATE TABLE IF NOT EXISTS replay(session TEXT PRIMARY KEY);
        CREATE TABLE IF NOT EXISTS monitor(started TEXT);
        CREATE TABLE IF NOT EXISTS checks(session TEXT,trace TEXT,span TEXT,snapshot TEXT PRIMARY KEY,finished INTEGER);""")
    if len(sys.argv) > 1:
        db.execute("INSERT OR IGNORE INTO replay VALUES (?)", (valid(sys.argv[1]),))
        db.commit()
        print("Requested session", sys.argv[1])
        return
    if not db.execute("SELECT 1 FROM monitor").fetchone():
        db.execute("INSERT INTO monitor VALUES (?)", (datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S"),))
        db.commit()
    while True:
        try:
            policies = api(LISA + "/v1/policies")["items"]
            policy = next(p for p in policies if p["target_agent_name"] == AGENT and
                          p["criteria"] == RULE and p["approved"])
            scan(db, policy)
            Path("/tmp/travel-lisa-poll").touch()
        except Exception as error:
            print("Monitor retry:", type(error).__name__, str(error)[:240], flush=True)
        time.sleep(5)


if __name__ == "__main__":
    main()
