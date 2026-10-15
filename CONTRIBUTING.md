# Contributing

Use Node 22.13+ (or 24+) and npm. Run `npm ci`, `npm run build`, and `npm test` before submitting changes.

`npm run test:integration` requires a local Codex CLI. `npm run test:acceptance` additionally uses your existing login and quota, defaults to gpt-5.5, and leaves test sessions intact. Set `HISTORYSTAYS_TEST_MODEL` to override with a suitable basic model. Astra is prohibited for tests. Never change global Codex configuration for tests.

Keep source conversations immutable. Do not edit rollout files, delete sessions, or blindly retry ambiguous writes. Keep commits small and document protocol assumptions.

Generated types are produced by `npm run generate`; never edit them by hand. Real-model tests must not run in public CI.

Harness development uses pinned official 0.2.0-rc.2 package types as dev/peer dependencies. Run `npm run test:dsh:integration` against a configured local profile, then `npm run test:dsh:acceptance` for the Flash-only model check. Use `HISTORYSTAYS_DSH_PROFILE` and `HISTORYSTAYS_DSH_TEST_MODEL` / `HISTORYSTAYS_DSH_TEST_PROVIDER` for local overrides. Tests must keep reasoning off and reject Astra/Pro/reasoner routes. Do not load the test driver plugin into a user's ordinary running application; the runner owns isolated processes.

This project uses the [MIT License](LICENSE). Preserve the existing copyright and license notice.
