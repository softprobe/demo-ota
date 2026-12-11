"""Install the demo's session review field without annotating a session."""

import json
import sys
from datetime import datetime, timezone
from urllib.request import Request, urlopen


FIELD = {
    "config_id": "travel-agent-passenger-name-check",
    "name": "Passenger name check",
    "description": (
        "Before travel_prepare, ask the passenger to confirm the first and last "
        "names separately and wait for their explicit confirmation."
    ),
    "data_type": "categorical",
    "categories": ["Skipped confirmation", "Asked without waiting", "Confirmed before preparing"],
    "metadata": {"label_target": "session", "label_role": "review"},
}


def main(base):
    url = base + "/v1/score-configs"
    # TheLake returns the stored definition when this config_id already exists.
    payload = dict(FIELD, timestamp=datetime.now(timezone.utc).isoformat())
    request = Request(url, json.dumps(payload).encode(), {"Content-Type": "application/json"})
    with urlopen(request, timeout=20) as response:
        stored = json.load(response)
    if any(stored.get(key) != value for key, value in FIELD.items()):
        raise SystemExit("The installed Passenger name check field does not match the demo rubric.")


if __name__ == "__main__":
    main(sys.argv[1])
