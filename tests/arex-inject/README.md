# Classic Java injection tests

See [the case catalog and source checks](https://github.com/softprobe/dev/issues/744)
for the 88 Playwright tests. Each test calls `inject.start` with its own targets,
chooses the provider response in `handle(ctx)`, verifies the ordered deliveries
with `run.verify`, and calls `run.stop` in `finally`.

Start with [P06 in payment.spec.ts](specs/payment.spec.ts). The handler
returns HTTP 402 for `authorize`. The browser receives HTTP 400 from Java.
Arex must report five deliveries ending at `authorize`. PostgreSQL must
contain the pending order and no payment.

Use the [workspace runner and revisions tracked in #741](https://github.com/softprobe/dev/issues/741)
to install the packed driver and browser tracing package in a disposable
copy. The runner launches the published classic image, sets `OTA_BASE_URL`
and `OTA_DATABASE_URL`, and supplies the authenticated driver connection.
Keep the database private and dispose of it after the run.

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
