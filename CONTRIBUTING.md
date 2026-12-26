# Contributing

Use Node 22.13+ (or 24+) and npm. Run `npm ci`, `npm run build`, and `npm test` before submitting changes.

`npm run test:integration` requires a local Codex CLI. `npm run test:acceptance` additionally uses your existing login and quota, defaults to gpt-5.5, and leaves test sessions intact. Set `HISTORYSTAYS_TEST_MODEL` to override with a suitable basic model. Astra is prohibited for tests. Never change global Codex configuration for tests.

Keep source conversations immutable. Do not edit rollout files, delete sessions, or blindly retry ambiguous writes. Keep commits small and document protocol assumptions.

Generated types are produced by `npm run generate`; never edit them by hand. Real-model tests must not run in public CI.

Harness development uses pinned official 0.2.0-rc.2 package types as dev/peer dependencies. Run `npm run test:dsh:integration` in its fresh, isolated DSH home, then `npm run test:dsh:acceptance` for the Flash model check using an already configured non-desktop profile. Use `HISTORYSTAYS_DSH_PROFILE` and `HISTORYSTAYS_DSH_TEST_MODEL` / `HISTORYSTAYS_DSH_TEST_PROVIDER` for acceptance overrides. Keep reasoning off and reject Astra/Pro/reasoner routes. The runner owns the test processes. Never load a test driver in a user's ordinary application.

`npm run build` checks host and browser TypeScript, then bundles the native client. Keep Harness React and UI primitives external so the panel uses the host runtime. Register UI through official slots and send operations through the authenticated Typert bridge; never call host persistence directly from the browser. Keep the DTO boundary free of SDK internals and do not render conversation text as executable HTML.

The Cordis loader/include/group development packages are pinned to the Cordis 4.0.4 generation used by this Harness version. Newer transitive releases can require a different Cordis generation even when the DSH packages are pinned. Update these together with the target runtime and rerun a clean install plus `npm ls --all`.

Use `npm run dsh:demo` for visual development with five isolated Chinese fixtures. Check whole-session drag, mixed sources, long CRLF excerpts, saved plans, reload and navigation against [the walkthrough](docs/DEEPSEEK.md). Use `npm run dsh:web` to exercise the real local profile. Verify chronological selection separately. An identical admitted request must share its result, while an altered order must be rejected. Carry source identity and message ranges across generations. Record actual checks in `VALIDATION.md` and keep local screenshots and reports out of Git. Refresh the installed bundle after a manifest change.

This project uses the [MIT License](LICENSE). Preserve the existing copyright and license notice.
