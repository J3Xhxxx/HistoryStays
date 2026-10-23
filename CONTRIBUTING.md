# Contributing

Use Node 22.13+ (or 24+) and npm. Run `npm ci`, `npm run build`, and `npm test` before submitting changes.

`npm run test:integration` requires a local Codex CLI. `npm run test:acceptance` additionally uses your existing login and quota, defaults to gpt-5.5, and leaves test sessions intact. Set `HISTORYSTAYS_TEST_MODEL` to override with a suitable basic model. Astra is prohibited for tests. Never change global Codex configuration for tests.

Keep source conversations immutable. Do not edit rollout files, delete sessions, or blindly retry ambiguous writes. Keep commits small and document protocol assumptions.

Generated types are produced by `npm run generate`; never edit them by hand. Real-model tests must not run in public CI.

Harness development uses pinned official 0.2.0-rc.2 package types as dev/peer dependencies. Run `npm run test:dsh:integration` against a configured local profile, then `npm run test:dsh:acceptance` for the Flash-only model check. Use `HISTORYSTAYS_DSH_PROFILE` and `HISTORYSTAYS_DSH_TEST_MODEL` / `HISTORYSTAYS_DSH_TEST_PROVIDER` for local overrides. Tests must keep reasoning off and reject Astra/Pro/reasoner routes. Do not load the test driver plugin into a user's ordinary running application; the runner owns isolated processes.

`npm run build` checks host and browser TypeScript, then bundles the native client. Keep Harness React and UI primitives external so the panel uses the host runtime. Register UI through official slots and send operations through the authenticated Typert bridge; never call host persistence directly from the browser. Keep the DTO boundary free of SDK internals and do not render conversation text as executable HTML.

The Cordis loader/include/group development packages are pinned to the Cordis 4.0.4 generation used by this Harness version. Newer transitive releases can require a different Cordis generation even when the DSH packages are pinned. Update these together with the target runtime and rerun a clean install plus `npm ls --all`.

Use `npm run dsh:web` for visual development in the independent profile. Check sidebar discoverability, keyboard checkbox selection, expanded messages, selected-only chronology, empty/error states, and creation followed by session navigation. Repeated clicks must not create duplicate sessions. Graphical operations must leave the source unchanged; slash-command testing still requires a separate control conversation. Record actual checks in `VALIDATION.md`, and keep screenshots/reports out of Git. A client manifest change requires refreshing the installed bundle and reloading the UI.

This project uses the [MIT License](LICENSE). Preserve the existing copyright and license notice.
