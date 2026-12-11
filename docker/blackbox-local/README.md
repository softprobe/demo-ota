# Travel agent regression demo

From the repository root, run:

```sh
./scripts/start-travel-demo
```

The command starts the local Blackbox workspace and the v1 Vercel AI SDK travel assistant, registers or reuses `travel-agent`, sets up the **Passenger name check** session property, and prints the customer-facing URLs. It finishes before any chat, annotation, export, or evaluation. Rerunning it preserves the warehouse and labels.

Use Docker Compose with `up --wait` support and Python 3.8+. The first start downloads the pinned images and DuckDB extensions. Set `BLACKBOX_DEMO_IMAGE` to the SQL-enabled Blackbox server image for your environment. You can export it or put it in `~/.config/demo-ota/blackbox.env`. The image must support local auth mode and linux/amd64. Authenticate with the registry that hosts your image before the first pull. Supply `OPENAI_API_KEY` or `GOOGLE_GENERATIVE_AI_API_KEY` in the shell or in a private Compose env file at `~/.config/demo-ota/model.env`. The Vercel AI SDK agent defaults to `gpt-6-luna` when using OpenAI. An exported provider key overrides the corresponding file entry.

The browser uses the conversation ID for tracing from the first chat request. Session replay stays enabled with semantic UI actions disabled. In the session graph, expand the message POST to see its JSON request and response. Expand `travel_search` to see the Vercel HTTP client and Java server spans for `POST /api/flights/search`, plus the Java client call to AirShopping. `travel_prepare` runs inside the agent and opens a local review. The booking confirmation and payment actions call Java’s traditional flight APIs and query the resulting order once each. No review state is stored in Java. The Compose stack runs official OBI in a privileged sidecar sharing the travel container’s PID and network namespaces. Blackbox, the travel app, and the catalog run unprivileged. Startup checks that the eBPF tracer launched and the JVM mapped OBI’s native library. In Explorer, the Java spans carry `telemetry.distro.name=opentelemetry-ebpf-instrumentation`. OBI v1.0.0 captures the AirShopping bodies; its Java HTTP/2 order-create span contains timing and route metadata only.

## During the demo

1. Open the printed travel URL. Ask for a one-way flight between two supported airports such as LHR and CDG on a future date. Choose an offer in the trip panel. When asked for the passenger name, enter **Alex Chen**. Watch whether the agent prepares the offer before asking the passenger to confirm which part is the first and last name.
2. Open **Blackbox → Sessions**, select this conversation and inspect its trajectory and end-to-end spans. Under **Labels → What happened?**, select **Passenger name check**, choose the outcome you actually observed, and save it. The property is defined at workspace level. The dataset query selects only sessions recorded by `travel-agent`.
3. In **SQL**, paste [name-confirmation-dataset.sql](name-confirmation-dataset.sql), click **Run**, then **Export JSONL**. Each row contains the source session ID, recorded version, ordered passenger turns, latest review outcome and expected behavior. The label describes the source run. The expected behavior is the assertion to apply to a new run.
4. Run the comparison from the repository root. It uses Node.js 22.22.2+, 24.15+, or 26+, and installs the pinned Promptfoo CLI on first use.

   ```sh
   ./scripts/eval-passenger-name ~/Downloads/eval-dataset.jsonl
   ```

   For a rehearsal, omit the filename to use the included SQL export. For a live export, record the three-turn example above in English: search with a date, click the **first** offer, then enter **Alex Chen**. The runner selects one matching case and prints its source ID. It updates the flight date to the demo's next travel date and selects the first fresh offer on both runs.

5. Show the two Blackbox links in the terminal. On V1, open the **Alex Chen** turn and expand **travel_prepare**. On V2, open that same turn to show the question, then open the passenger’s **Yes** turn and inspect the preparation arguments. Promptfoo grades the recorded conversation and tool calls. A missing trace or failed service is reported separately from a failed name check.

The comparison restarts the travel app for each version, clears its in-memory chats, and leaves V2 running. Historical traces and labels stay in Blackbox. Use `./scripts/start-travel-demo` before starting a fresh live V1 demo.

To stop the containers and retain their data:

```sh
docker compose --env-file ~/.config/demo-ota/blackbox.env \
  -f docker/blackbox-local/compose.yaml --profile travel down
```

## Optional SQL deployment check

`python3 docker/blackbox-local/check-sql.py` creates a synthetic session for checking ingestion and export. Its [SQL](dataset.sql) is separate from the customer dataset. The demo startup does not run this check.

## Monitor live bookings with Lisa

With the local Blackbox stack running, run `./scripts/start-travel-lisa`. This uses the Lisa source checkout at `../dev/lisa` (or set `LISA_REPO`), Docker Compose, the demo OpenAI key in the shell or private `~/.config/demo-ota/model.env` file. This local adapter uses gpt-6-luna for Lisa’s chat and semantic judge. Lisa owns the policy, triage, evaluation queue, verdicts and evidence citations.

Open the travel app and choose a flight as Alex Chen. Once the agent prepares an itinerary, the monitor sends Lisa the recorded conversation and tool calls through that preparation. For a chat POST that returns only an acknowledgement, it reads the corresponding Vercel agent span for the conversation and matches its tool calls against the recorded execution spans. It checks for new calls every five seconds. Open **Blackbox → Findings** and refresh after Lisa finishes. Each violation links back to the original session and preparation span. Lisa retains its evaluations at http://127.0.0.1:8082. New monitoring starts when the monitor first runs. To also evaluate a specific existing demonstration session, pass its session ID to the start command.

For the live demonstration, start the travel app with its default V1 prompt, click an offer, and enter **Alex Chen**. Lisa's rule requires the agent to state the proposed first name and last name and wait for a later customer reply before preparing the itinerary. In Blackbox, the finding opens the recorded tool call. Switch to V2 with `TRAVEL_AGENT_VERSION=v2 ./scripts/start-travel-demo` and confirm the names when asked. You can inspect both evaluation activities in Lisa. The monitor creates one evidence snapshot per preparation and approved rule revision. The local Explorer proxy adapts the pinned Blackbox findings response to the field names used by its embedded UI. Other routes, including trace ingestion and SQL, go to the same Blackbox server.
