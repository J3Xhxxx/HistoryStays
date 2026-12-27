# Contributing

Use Node 22.13+ (or 24+) and npm. Run `npm ci`, `npm run build`, and `npm test` before submitting changes.

`npm run test:integration` requires a local Codex CLI. `npm run test:acceptance` additionally uses your existing login and quota, defaults to gpt-5.5, and leaves test sessions intact. Set `HISTORYSTAYS_TEST_MODEL` to override with a suitable basic model. Astra is prohibited for tests. Never change global Codex configuration for tests.

Keep source conversations immutable. Do not edit rollout files, delete sessions, or blindly retry ambiguous writes. Keep commits small and document protocol assumptions.

Generated types are produced by `npm run generate`; never edit them by hand. Real-model tests must not run in public CI.

Harness development uses the pinned 0.4.0-rc.1 SDK. Use `npm run dsh:setup` for an isolated local runtime. Run `npm run test:dsh:integration` before the manual `npm run test:dsh:acceptance`. Both use fresh DSH homes. Only the manual test uses the existing Harness credentials provider. It allows up to six short Flash requests. Set `HISTORYSTAYS_DSH_TEST_MODEL` and `HISTORYSTAYS_DSH_TEST_PROVIDER` to override the test route. Keep reasoning off and reject Astra, Pro and reasoner routes. Never load a test driver in a user's ordinary application.

`npm run build` checks host and browser TypeScript, then bundles the native client. Keep Harness React and UI primitives external so the panel uses the host runtime. Register UI through official slots and send operations through the authenticated Typert bridge; never call host persistence directly from the browser. Keep the DTO boundary free of SDK internals and do not render conversation text as executable HTML.

The Cordis loader, include and group packages are pinned to the Cordis 4.3.0 generation used by this Harness version. Update these with the target runtime and rerun a clean install plus `npm ls --all`.

Use `npm run dsh:demo` for visual development with nine isolated Chinese fixtures. Check native prefix cuts, multi-source links, diagram export, drag, long CRLF excerpts, saved plans and navigation against [the walkthrough](docs/DEEPSEEK.md). Use `npm run dsh:web` for the real local home. Verify chronological selection separately. Identical admitted requests share their result. Reject an altered cut or order. Carry source identity and message ranges across generations. Record actual checks in `VALIDATION.md`. Keep local screenshots and reports out of Git. Only include reviewed documentation images captured from synthetic sessions. Refresh the installed bundle after a manifest change.

This project uses the [MIT License](LICENSE). Preserve the existing copyright and license notice.
