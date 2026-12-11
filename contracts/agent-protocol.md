# Cross-tier wire contracts (`demo-ota` v2)

## 1. Container port and process layout

- **Front-door HTTP (`Nginx`):** `${PORT:-${TRAVEL_AGENT_PORT:-8080}}`
  - `/` -> static `/opt/ota-web` (`apps/ota-web/`)
  - `/agent` and `/agent/*` (static files `/agent`, `/agent/`, `/agent/index.html`, `/agent/app.js`, `/agent/styles.css`) -> static `/opt/chat-web` (`apps/chat-web/`)
  - `/agent/api/*` -> reverse-proxied to `http://127.0.0.1:${AGENT_PORT:-4311}/agent/api/*` (preserving `traceparent`, `tracestate`, `baggage`, `Origin`, `Host`)
  - `/api/*` -> reverse-proxied to `http://127.0.0.1:${OTA_BACKEND_PORT:-8081}/api/*` (preserving `traceparent`, `tracestate`, `baggage`, `arex-*`, `sp-*`)
  - `/__sandbox/*` -> reverse-proxied to `http://127.0.0.1:${PAYMENT_SANDBOX_PORT:-8082}/__sandbox/*`
- **Java Spring Boot (`services/travel-ota`, `/app.jar`):** `127.0.0.1:8081` (`open_ports: "8081"` for `sp-obi` and `*app.jar*` for `obi`)
- **PostgreSQL (`postgres`):** `127.0.0.1:5432/ota` (`SPRING_DATASOURCE_URL=jdbc:postgresql://127.0.0.1:5432/ota`, with embedded H2 PostgreSQL-mode fallback when `SPRING_DATASOURCE_URL` is unset in standalone JAR unit/CLI runs)
- **Go Side-Effect Sandbox (`services/ota-sandbox`):**
  - Payment listener on `127.0.0.1:8082`: `POST /v1/payments/authorize`, `GET /__sandbox/deliveries`, `DELETE /__sandbox/deliveries`, `GET /healthz`
  - Notification listener on `127.0.0.1:8083`: `POST /v1/notifications/confirmation`, `GET /healthz`

## 2. Traditional OTA APIs

The Java service accepts the same business requests from the traditional site and the agents. Its database stores orders and payments. Conversation IDs, offers selected for review, pending reviews, traveler confirmation, and manager approval belong to the agent runtime.

| Agent action | Java API |
| --- | --- |
| Search one-way economy flights | `POST /api/flights/search` with route, date and passenger count |
| Prepare a review of the selected offer | Agent-local `travel_prepare` tool |
| Confirm and submit the reservation | `POST /api/flights/book` with fare, flight, passenger and contact details |
| Independently verify the reservation or payment | `POST /api/flights/orders/query` with confirmation number and last name |
| Pay the verified reservation | `POST /api/flights/payandissue` with booking ID, amount, currency and the fixed sandbox payment details |
| Discard the review | Agent-local state transition |

## 3. Agent API

Every flavor serves these endpoints under `/agent/api`. Its state lives in memory and starts fresh after a restart.

- `GET /status` returns model and service availability and a suggested travel date.
- `POST /sessions` creates a conversation with the selected provider and model. The browser may supply a fresh UUIDv4 prefixed with `ses_`.
- `GET /sessions/{id}` reads the local conversation for load or recovery. It does not contact Java.
- `POST /sessions/{id}/messages` executes a turn synchronously. The browser sends `Prefer: return=representation` to receive the updated session with the acknowledgement.
- `POST /sessions/{id}/approve` confirms an active review and submits it once. A fare above the USD approval threshold is held for a manager unless the traveler deliberately selects the sandbox skip-approval scenario.
- `POST /sessions/{id}/pay` pays only an independently verified reservation. The current order is read once to verify the payment.
- `POST /sessions/{id}/cancel-booking` discards an unsubmitted review.
- `POST /sessions/{id}/abort` stops an active model turn.

The browser's state-changing calls can return the updated conversation via `Prefer: return=representation`. Booking and payment requests with an uncertain outcome cannot resubmit the mutation. An explicit reservation check can reconcile a known booking reference.
