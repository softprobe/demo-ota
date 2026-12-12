# demo-ota

Travel OTA reference application for Softprobe demos, tutorials, and end-to-end verification across Arex, Blackbox, UI Testing, and Lisa.

Every application flavor packages into one container exposing port `8080`. Upstream airline inventory uses the hosted NDC 21.3 service at `https://spair.softprobe.ai/ndc/v21.3`.

## Architecture

Each single-container image runs only the processes needed for its flavor behind Nginx on port `8080`:

- `apps/ota-web/` serves the traditional multi-page flight booking web app at `/`.
- `apps/chat-web/` serves the AI travel assistant web app at `/agent` in AI flavors.
- The Vercel AI, TypeScript LangGraph, Python LangGraph, and Google ADK agents own conversation state and expose the shared `/agent/api/*` HTTP contract.
- `services/travel-ota/` runs the Java 21 Spring Boot backend on `127.0.0.1:8081` with all nine `NdcHttpRouter` HTTP client libraries, PostgreSQL persistence on `127.0.0.1:5432`, orders, and payments. The agent runtimes enforce `TRV-01` before submitting an order.
- `services/ota-sandbox/` runs a static Go service for payment authorization on `127.0.0.1:8082` and confirmation notifications on `127.0.0.1:8083`, plus `/__sandbox/deliveries` inspection.

## Published Docker images

Plain images contain zero Softprobe or OpenTelemetry SDKs:

| Dockerfile | Image tag | Included tiers |
| :--- | :--- | :--- |
| `docker/Dockerfile.java` | `docker.io/softprobe/demo-ota:java` | Java backend, PostgreSQL, payment and notification sandbox |
| `docker/Dockerfile.classic` | `docker.io/softprobe/demo-ota:classic` | Traditional web app at `/`, Java backend, PostgreSQL, sandbox |
| `docker/Dockerfile.vercel-ai` | `docker.io/softprobe/demo-ota:vercel-ai` | `classic` plus chat UI at `/agent` and Node.js Vercel AI agent |
| `docker/Dockerfile.langgraph-py` | `docker.io/softprobe/demo-ota:langgraph-py` | `classic` plus chat UI at `/agent` and Python LangGraph agent |
| `docker/Dockerfile.google-adk-py` | `docker.io/softprobe/demo-ota:google-adk-py` | `classic` plus chat UI at `/agent` and Python Google ADK agent |

Pre-instrumented `-blackbox` images add `@softprobe/web-record`, agent telemetry preloads, and Java OBI or OpenTelemetry capture so tutorials start in one command:

| Dockerfile | Image tag | Pre-installed instrumentation |
| :--- | :--- | :--- |
| `docker/Dockerfile.classic-blackbox` | `docker.io/softprobe/demo-ota:classic-blackbox` | `@softprobe/web-record` plus OBI and Java OTel fallback |
| `docker/Dockerfile.vercel-ai-blackbox` | `docker.io/softprobe/demo-ota:vercel-ai-blackbox` | `classic-blackbox` plus `@softprobe/vercel-ai-sdk` |
| `docker/Dockerfile.langgraph-py-blackbox` | `docker.io/softprobe/demo-ota:langgraph-py-blackbox` | `classic-blackbox` plus `softprobe[langchain]` |
| `docker/Dockerfile.google-adk-py-blackbox` | `docker.io/softprobe/demo-ota:google-adk-py-blackbox` | `classic-blackbox` plus `softprobe` and Google ADK GenAI spans |

## Alternative REST backends

Build the classic site with the Go, C++, Rust, Ruby, ASP.NET Core, PHP, Kotlin/JVM, or Elixir backend and the existing payment and notification sandbox. Select the corresponding `classic-go`, `classic-cpp`, `classic-rust`, `classic-ruby`, `classic-dotnet`, `classic-php`, `classic-kotlin`, or `classic-elixir` Dockerfile.

```sh
docker build -f docker/Dockerfile.classic-go -t demo-ota:classic-go .
node tests/rest-backend/conformance.mjs demo-ota:classic-go
docker run --rm -p 127.0.0.1:8080:8080 demo-ota:classic-go
```

Open `http://127.0.0.1:8080/` to search, book, look up the order, and pay and issue. The replacement backends use the same airline and sandbox APIs. The Go, C++, Rust, Ruby, ASP.NET Core, PHP, and Elixir backends keep booking contact metadata in memory for the demo run. The airline remains the source of truth for order lookup and payment state.

The Kotlin/JVM variant implements the HTTP handlers in Kotlin and uses the existing Spring Boot business service and PostgreSQL database. Like the Java variant, it serves the separate refund, change, and baggage flows. Build and check it with the same REST conformance command:

```sh
docker build -f docker/Dockerfile.classic-kotlin -t demo-ota:classic-kotlin .
node tests/rest-backend/conformance.mjs demo-ota:classic-kotlin
```

To use an existing demo agent with a replacement backend, start its documented runtime with `TRAVEL_OTA_BASE_URL` pointing to the image's reachable HTTP address. That runtime owns the model configuration, conversation state, and approval flow.

## Run with Docker

Run the traditional travel web app and Java backend with Blackbox and UI Testing capture enabled:

```sh
docker run --rm --privileged -p 8080:8080 \
  -e INGESTION_KEY="spk_REPLACE_WITH_INGESTION_KEY" \
  docker.io/softprobe/demo-ota:classic-blackbox
```

To simulate a silent backend regression where `POST /api/flights/book` returns `200 OK` while skipping the confirmation notification request, add `-e OTA_FAULT_SKIP_EMAIL=true`.

Run the full-stack AI travel agent in Node.js Vercel AI, Python LangGraph, or Python Google ADK:

```sh
docker run --rm --privileged -p 8080:8080 \
  -e INGESTION_KEY="spk_REPLACE_WITH_INGESTION_KEY" \
  -e GOOGLE_GENERATIVE_AI_API_KEY="YOUR_GEMINI_API_KEY" \
  docker.io/softprobe/demo-ota:langgraph-py-blackbox
```

Open `http://127.0.0.1:8080/` for the traditional travel site or `http://127.0.0.1:8080/agent` for the AI travel agent. On macOS or non-privileged containers without Linux eBPF tracefs, `-blackbox` images fall back automatically to the OpenTelemetry Java agent on `travel-ota`.

### TypeScript LangGraph

Build the TypeScript profile and open `/agent`. The same browser, approval routes, Java business API and sandbox are bundled with a LangGraph model and tool loop.

```sh
docker build -f docker/Dockerfile.langgraph-js -t demo-ota:langgraph-js .
docker run --rm -p 127.0.0.1:8080:8080 -e OPENAI_API_KEY demo-ota:langgraph-js
```

The AI Blackbox images trace approval and payment on `travel-agent`, including the review request ID, action outcome, and booking status where available. The spans connect the browser request to the Java backend calls, including order verification.

The Google ADK Blackbox overlay puts model messages and tool arguments and results on the native ADK spans with `OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT=SPAN_ONLY`. Reasoning verification requires a model that exposes reasoning content.

Model provider variables supported across the AI profiles:

- `GOOGLE_GENERATIVE_AI_API_KEY` for Google Gemini
- `OPENAI_API_KEY` for OpenAI
- `ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN` for Anthropic
- `AI_COMPATIBLE_BASE_URL` and optional `AI_COMPATIBLE_API_KEY` for OpenAI-compatible endpoints

## Local Blackbox travel demo

```sh
./scripts/start-travel-demo
```

This starts local Blackbox and the v1 Vercel AI SDK travel assistant and prepares the session label used for dataset export. The [demo runbook](docker/blackbox-local/README.md) covers prerequisites, labeling, export, and switching to v2.

Run `./scripts/eval-passenger-name` to replay the Alex Chen name check on V1 and V2 with Promptfoo. The command prints the two Blackbox trace links. To use a dataset exported from Explorer SQL, pass the downloaded JSONL path as its argument.

## Release candidate images

Publish branch `feat/rc` to versioned Docker Hub image tags, then verify the reported image digests before promoting the branch.

```sh
gh workflow run release.yml --repo softprobe/demo-ota --ref feat/rc -f version=v3.0.0-rc.1
```

For example, this produces `docker.io/softprobe/demo-ota:v3.0.0-rc.1-classic-go` and `docker.io/softprobe/demo-ota:v3.0.0-rc.1-vercel-ai-blackbox`. The release workflow builds the Blackbox overlays from the matching candidate base images. Stable tags are emitted by the main and tag release workflow paths.

## Local verification

```sh
node tests/check-uninstrumented-source.mjs
(cd services/ota-sandbox && go test ./...)
mvn -B test
node tests/agent-conformance/run-conformance.mjs
```
