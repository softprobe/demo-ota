# Classic Java injection tests

[Arex Inject #728](https://github.com/softprobe/dev/issues/728) defines
[the 88 IDs](https://github.com/softprobe/dev/blob/35df0fc0b66c89399d65bfaea345851b8c520c4e/docs/plans/arex-inject-cases.md).
These tests use the private driver and the public browser tracing package.
Use the [workspace runner](https://github.com/softprobe/dev/issues/741) to
install the packed runtimes into a disposable copy and launch the published
classic image. No application source or image changes are required.

The runner supplies an isolated OTA_BASE_URL and OTA_DATABASE_URL, the
authenticated driver connection and synthetic provider data. It checks the
actual Playwright results, redacted receipts and independent egress together.
Keep the database private and dispose of it after the run.

C02 through C08 use a browser lookup followed by a correlated API POST
because there is no change submission form. X01 and X03 each use one
ordinary search returning CT900. X02 must reject a copied session with an
unknown trace. Keep S05, P20 and G01 through G03 active if they reveal
application defects.
