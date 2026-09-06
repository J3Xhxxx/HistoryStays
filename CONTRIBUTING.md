# Contributing

Use Node 22.13+ (or 24+) and npm. Run `npm ci`, `npm run build`, and `npm test` before submitting changes.

`npm run test:integration` requires a local Codex CLI. `npm run test:acceptance` additionally uses your existing login and quota, defaults to gpt-5.5, and leaves test sessions intact. Set `HISTORYSTAYS_TEST_MODEL` to override with a suitable basic model. Astra is prohibited for tests. Never change global Codex configuration for tests.

Keep source conversations immutable. Do not edit rollout files, delete sessions, or blindly retry ambiguous writes. Keep commits small and document protocol assumptions.

Generated types are produced by `npm run generate`; never edit them by hand. Real-model tests must not run in public CI.

No license has been selected by the owner. A LICENSE file will be added after that decision; this repository currently grants no open-source license.
