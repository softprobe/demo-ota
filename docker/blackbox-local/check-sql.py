"""Record one synthetic session and verify its labeled payload through Explorer SQL."""

import json
import os
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen


def request(path, body=None):
    port = int(os.environ.get("BLACKBOX_PORT", "18795"))
    data = json.dumps(body).encode() if body is not None else None
    req = Request(
        f"http://127.0.0.1:{port}{path}",
        data=data,
        headers={"Content-Type": "application/json"},
    )
    try:
        with urlopen(req, timeout=15) as response:
            return json.load(response)
    except HTTPError as error:
        raise SystemExit(f"{path} returned {error.code}: {error.read().decode()}") from error


def attribute(name, value):
    return {"key": name, "value": {"stringValue": value}}


def main():
    auth = request("/api/auth/config")
    workspaces = request("/api/workspaces")["workspaces"]
    if auth.get("authMode") != "local" or [w["id"] for w in workspaces] != [auth.get("localWorkspaceId")]:
        raise SystemExit("Expected a local deployment with one workspace.")

    session_id = str(uuid.uuid4())
    trace_id = uuid.uuid4().hex
    now = time.time_ns()
    span = {
        "traceId": trace_id,
        "spanId": uuid.uuid4().hex[:16],
        "name": "POST /agent/chat",
        "kind": 2,
        "startTimeUnixNano": str(now - 1_000_000),
        "endTimeUnixNano": str(now),
        "attributes": [
            attribute("session.id", session_id),
            attribute("http.request.method", "POST"),
            attribute("http.request.body", json.dumps({"message": "Alex Chen"})),
        ],
    }
    resource = {"attributes": [attribute("service.name", "travel-sql-smoke")]}
    scope = {"scope": {"name": "demo-ota-sql-check"}, "spans": [span]}
    ingest = request("/v1/traces", {"resourceSpans": [{"resource": resource, "scopeSpans": [scope]}]})
    if ingest.get("ingested_count") != 1:
        raise SystemExit(f"Unexpected trace ingestion response: {ingest}")

    request("/v1/scores", {
        "score_id": str(uuid.uuid4()),
        "trace_id": trace_id,
        "session_id": session_id,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "name": "name_confirmation",
        "source": "annotation",
        "data_type": "categorical",
        "string_value": "confirm_before_prepare",
    })

    dataset = Path(__file__).with_name("dataset.sql").read_text()
    sql = f"SELECT * FROM ({dataset}) AS dataset WHERE source_session_id = '{session_id}'"
    deadline = time.monotonic() + 60
    while True:
        result = request("/v1/query/sql", {"sql": sql})
        if result["rows"]:
            break
        if time.monotonic() >= deadline:
            raise SystemExit(f"Timed out waiting for the labeled session {session_id}")
        time.sleep(1)

    expected = [session_id, "Alex Chen", "confirm_before_prepare"]
    if result["rows"] != [expected]:
        raise SystemExit(f"Unexpected result: {result}")
    print(json.dumps(dict(zip(result["columns"], result["rows"][0]))))


if __name__ == "__main__":
    main()
