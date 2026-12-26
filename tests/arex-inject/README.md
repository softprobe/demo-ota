# Classic Java injection specifications

[Arex Inject #728](https://github.com/softprobe/dev/issues/728) defines
[the 88 case IDs](https://github.com/softprobe/dev/blob/cursor/arex-inject-epic-6443/docs/plans/arex-inject-cases.md) and the proposed
Node driver. Each test title starts with its catalog ID. The seven travel
specs cover 85 business paths. The routing spec covers competing owners,
foreign traces and reuse after close.

## Review now

Run `npm ci` and `npm run typecheck` here. The declaration in `inject.d.ts`
only describes the proposed module. It cannot execute a handler. No browser,
server, credentials or database are required for this check.

## Runtime prerequisites for [#741](https://github.com/softprobe/dev/issues/741)

- Replace the declaration with the actual SDK and type-check again. Configure
  its authenticated Arex client for a disposable classic Java deployment.
  Enable external agent delivery on every client in the operation map.
- Provide `OTA_BASE_URL` for the test origin and `OTA_DATABASE_URL` for
  read access to the same isolated PostgreSQL database used by the app.
  Use the MEA tax region, downstream services enabled and email enabled.
  The UI needs its normal Bootstrap resources. Use synthetic data only.
- Deny public provider egress. Connect the baseline airline to a local
  counting provider serving CT900. The outer harness must independently
  check its ledger per test. Expect one search each in X01 and X03 and no
  other provider traffic. The harness owns database disposal.
- Run `npm test` only with the above pieces in place. Check UI or change API
  results, database rows and drained Java receipts together. C02–C08 do a
  browser lookup before a correlated API POST because the UI has no change
  submission form. Keep S05, P20 and G01–G03 active even if they expose
  application defects.
