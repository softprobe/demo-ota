# Classic Java injection tests

Each of the [88 Playwright tests](specs/) calls `inject.start` with its own targets,
chooses the provider response in `handle(ctx)`, verifies the ordered deliveries
with `run.verify`, and calls `run.stop` in `finally`.

Start with [P06 in payment.spec.ts](specs/payment.spec.ts). The handler
returns HTTP 402 for `authorize`. The browser receives HTTP 400 from Java.
Arex must report five deliveries ending at `authorize`. PostgreSQL must
contain the pending order and no payment.

## Install and run

Use Node.js 24.15 or later. From this directory, install the published
`@softprobe/injection`, `@softprobe/e2e` and `@softprobe/tracing` packages
pinned at 0.4.0 and list the cases without starting the demo.

```sh
npm ci --registry=https://registry.npmjs.org --ignore-scripts
npm run typecheck
npm test -- --list
```

For the full suite, follow the [Blackbox runner instructions](https://github.com/softprobe/blackbox/blob/f4a46848171b8f99023bcff03da4dad65855a5fb/tests/arex_hosted/README.md).
The runner verifies a pinned copy of these tests, launches the published
classic image with the Java agent mounted externally, sets `OTA_BASE_URL`
and `OTA_DATABASE_URL`, and supplies the authenticated driver connection.
The driver and agent connect directly to the same Blackbox listener.
Keep the database private and dispose of it after the run.

## Check order lookup recovery

Use a fresh paid reservation and a single browser session. Make the first airline
lookup time out, then retry with the same confirmation number and surname.
Verify the traveler sees an error after the first submission and the correct
booking after the second. Inspect uncaught browser errors on both submissions.
A successful retry alone does not establish that the error path worked.

Compare the two Java deliveries with the browser responses and retain a
recording of the full interaction. Use synthetic passenger data only.

## Read the evidence

The runner compares Playwright attachments with native receipts and the
provider log. Check the session, trace, replay ID, call, operation, attempt, outcome
and payload digest for each delivery.

- P20 expects the driver to report `FAIL` for an extra `ticketed` call after
  a failed payment. It checks all seven receipts, the payment row and
  the pending order. An accepted sequence or an `INVALID` result fails the test.
- S05, G01 through G03 and Q05 through Q10 check injection and the Java
  response. The report records page errors and presentation details separately.
- C02 through C08 call `run.post` after a browser lookup. The change modal
  only links back to search.
- X01, X02 and X03 each allow one ordinary search that returns CT900. X02
  reuses the active session baggage without marking the request for replay.
  The next marked search receives DA100 on attempt one.
