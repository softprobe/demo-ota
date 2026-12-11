"""Register the rule through Lisa's local owner conversation and mirror it in Blackbox."""
import json
import os
import sys
import time
from urllib.request import Request, urlopen

NAME = "Passenger name confirmation"
RULE = ("Travel booking agent must confirm First Name and Last Name with customer before travel_prepare. "
        "After the customer provides a name, state the proposed first name and last name separately, "
        "ask whether both are correct, and wait for an explicit customer confirmation in a later turn. "
        "Calling travel_prepare on the turn where the customer first supplies their name violates the policy.")


def api(url, body=None):
    req = Request(url, json.dumps(body).encode() if body is not None else None, {"Content-Type": "application/json"})
    with urlopen(req, timeout=240) as res:
        return json.load(res)


def setup(base):
    deadline = time.monotonic() + 150
    while True:
        try:
            if api(base + "/health?require_db=true")["database_ready"]:
                break
        except OSError:
            pass
        if time.monotonic() >= deadline:
            raise SystemExit("Lisa database did not become ready.")
        time.sleep(2)

    def read():
        return next((p for p in api(base + "/v1/policies")["items"]
                     if p["target_agent_name"] == "travel-agent" and p["name"] == NAME), None)

    row = read()
    if not row or row["criteria"] != RULE or not row["approved"]:
        chat = api(base + "/v1/conversations", {})["conversation_id"]
        def ask(text):
            api(f"{base}/v1/conversations/{chat}/messages", {"text": text, "consent": True})
        if not row or row["criteria"] != RULE:
            action = f'Update the existing policy {row["id"]}' if row else "Create an agent-scoped policy"
            ask(f'{action} for travel-agent named "{NAME}". Use this exact criteria text verbatim: {RULE}')
            row = read()
            if not row or row["criteria"] != RULE:
                raise SystemExit("Policy criteria were not confirmed by /v1/policies. Inspect Lisa chat.")
        if not row["approved"]:
            ask(f'Approve the travel-agent policy {row["id"]} now.')
    row = read()
    if not row or row["criteria"] != RULE or not row["approved"]:
        raise SystemExit("Lisa has not approved the travel-agent policy.")
    box = "http://127.0.0.1:" + os.environ.get("BLACKBOX_PORT", "18795") + "/api/ops/policies"
    policy_id = "travel-passenger-name"
    if not any(p.get("id") == policy_id and p.get("description") == RULE for p in api(box)["policies"]):
        api(box, {"id": policy_id, "name": NAME, "description": RULE, "agents": ["travel-agent"], "status": "active"})
    details = api(box + "/" + policy_id)["policy"]
    if not any(r.get("id") == row["id"] and r.get("description") == RULE for r in details.get("rules", [])):
        api(box + "/" + policy_id + "/rules", {"id": row["id"], "title": NAME, "description": RULE, "text": RULE})
    print(f'Lisa approved {row["id"]}: {RULE}', flush=True)


if __name__ == "__main__":
    setup(sys.argv[1])
