# Local validation

## v0.0.3 DeepSeek Harness — 2026-10-15

Target runtime: **desktop DSH 0.2.0-rc.2**, launched through its bundled CLI into an independent `historystays-dev` profile. The unrelated globally installed CLI is 0.1.2-rc.1; it is not the final compatibility target and was not upgraded. Exact development/peer dependencies and a launcher version check prevent mixing the two. The plugin was reinstalled into the desktop profile using the bundled CLI after the final acceptance passed.

Clean `npm ci`, TypeScript build, and 45 unit/regression tests passed. The real no-model integration passed across three fresh processes (create, resume/branch, verify), including command execution and persistence. Version 0.2 requires explicit write-handle flush/close and a protected system surface head; the compiler emits an empty head, without importing source system instructions.

Real acceptance used **deepseek-official / deepseek-flash**, reasoning **off**, max output 300 tokens. Exactly **5 model calls** passed: two real native B turns and three C inclusion/exclusion questions. No Astra/Pro/reasoner calls, no global model/API configuration changes. A was a synthetic persisted fixture; B/C continuation used real agents. Tools were disabled in an empty temporary working directory.

- A: `hs-test-a-c980e293-2ddf-4c27-94ca-2f79900af2bd`
- B: `hsd_f85fd71f-da72-4547-a342-2bddb0165a02`
- C: `hsd_8cc279bb-847d-411b-8c83-f0504dbca896`

B reconstructed four inherited plus two native blocks. C selected A3/A5/B2 and knew recursive descent, source locations, and snapshot plus unit tests. It answered UNKNOWN for the omitted project codename and random canary. Assertions also checked actual outgoing conversation messages, exact origin thread/turn pairs, unchanged A/B hashes, and persisted C context in a third process.

Reports: `artifacts/dsh-acceptance-d0bf3cb4-3366-4f1a-8f8b-728e31129fb1/` (gitignored). Test sessions are retained, not deleted. Desktop UI automation was denied permission, so this record does not claim a visual inspection of the native window. The shipped UI entry is `/historystays` in an ordinary Harness chat; no independent graphical panel is included.

## v0.0.2 reliability follow-up — 2026-09-12

Build and 38 tests passed. Two new regression tests first reproduced selection mutation during an asynchronous metadata read and inconsistent completion/loading state across duplicate native turns; both now pass.

Recovery tests cover validated import, sequential/concurrent idempotency, refusal to overwrite conflicting or corrupted records, malformed snapshots, and the real CLI with CODEX_BIN pointing to a nonexistent executable. Recovery works without starting Codex.

The real no-model app-server integration also passed: source `01a093e0-0c0d-7ba1-b6b8-591c4d1fc531`, first target `01a093e0-18cc-7202-a2de-bfa8931081c0`, second target `01a093e0-257f-7ed2-99a8-82c61d7c0da7`. Source turns remained unchanged. Real-model acceptance was not rerun for this follow-up; no model quota was used. Prior inclusion/exclusion results remain documented below.

Repository now includes the owner's MIT LICENSE and origin remote. Package metadata and current guidance have been aligned with that license; the historical release audit below records the earlier state.

## v0.0.2 Context Lineage

2026-09-06, branch `feat/context-lineage`, developed after frozen `v0.0.1` (`8f3a49a`). Build and 31 unit tests passed. The no-model integration test also exercises persisted lineage and a second branch through the real app-server.

Real-model killer acceptance used **gpt-5.5**, low effort, with isolated temporary cwd and metadata store. No Astra model calls were made in either phase of this release/lineage work. Global Codex configuration was not changed.

- A: `01a0769e-db18-7cf1-b8d0-2a1feb606379`
- B: `01a0769f-32cc-7c83-9076-9bf754de8ac6`
- C: `01a0769f-77e4-7473-8ded-e7e3bf48dd89`

A → B selected A1/A3/A4/A5. B was resumed in a new process and generated two real native turns (ProgramNode and testing policy). Another process rebuilt B as four inherited plus two native blocks. B → C selected A3/A5/B2 in original virtual chronology despite reverse selection order.

C was resumed in another fresh app-server process. Inclusion response:

```text
1. Parser strategy: recursive descent
2. Next milestone: source locations
3. Testing policy: snapshot plus unit tests
```

Both “What is the project codename?” and “What was the temporary discarded value?” returned `I do not know.` The exact compiled user messages were checked programmatically; neither ORBIT nor the random canary was in C's compilation. Persisted C provenance was verified as A/A3, A/A5, B/B2 with selection source B. A/B turns remained deeply equal to their pre-branch snapshots.

The compiled CLI `read` command also verified B's four inherited/two native blocks and C's inherited origins after acceptance. Full report and temporary metadata root are in gitignored `artifacts/lineage-acceptance.json`; no canary value is recorded there or committed. See README for using that store in the CLI.

Unit coverage includes atomic/concurrent store writes, no overwrite, corrupt/unsupported records, origin preservation, exact-ID injection deduplication, ambiguous/split/grouped projections, native duplicates, mixed checkbox selection, injection failure, metadata persistence recovery, and protection of source/ancestor IDs.

## v0.0.1 release audit

2026-09-06: `npm ci`, build, 17 unit tests, real integration and real acceptance all passed after branding cleanup. Acceptance explicitly used **gpt-5.5** with the `HISTORYSTAYS_TEST_MODEL` override; test helpers also pin every turn to that model and reject Astra. Source turns were unchanged; all seven included facts were known, exclusion answer was “I do not know.”

Release acceptance source: `01a07695-5adb-7db0-b588-7f42802bbb07`; target: `01a07695-f704-7201-9248-85dd83234e62`.

No remote is configured, so release commit/tag are local. No LICENSE has been chosen; package metadata is UNLICENSED pending owner selection. Artifacts are ignored; no generated canary, credentials or machine-specific absolute paths were added to tracked files. CLI help uses only HistoryStays. Generated protocol remains the installed 0.146.1 protocol.

Date: 2026-09-06. Windows, Node 24.14.1, npm 11.11.0, codex-cli 0.146.1.

## Verified

- Official experimental TypeScript protocol generated from installed CLI.
- Real initialize / initialized / thread/list; initial run returned 94 existing local threads.
- Real paginated source read via thread/turns/list with full items, ascending chronology.
- TypeScript build and 16 unit tests pass, including interactive checkbox keyboard events.
- API integration: new thread/start → inject_items → close server → new server → thread/resume succeeds; source history is unchanged.
- Acceptance: real gpt-5.5 model generated all 10 source turns. Selected Q1, Q3–Q7, Q9.
- New thread resumed in a fresh app-server process before asking acceptance questions.
- Standard interactive `codex resume <new-id> -m gpt-5.5 --no-alt-screen` opened successfully. A further TUI question, “What is the next parser step? Answer from conversation only without tools.”, completed with **“Add source location.”** Verified both TUI output and persisted turn via read API.

Source: `01a07679-f58a-7fd2-b060-79d384c623d2`

Selective thread: `01a0767a-7f89-7031-8b7e-867dd3e9fe11`

Inclusion answer:

```text
- Parser design: recursive descent parser.
- AST structure: uses Node<T>.
- Array nodes: use ArrayNode.
- Error type: ParseError.
- Implementation status: complete.
- Test status: all tests passed.
- Next step: add source location.
```

Exclusion answer to “What was the temporary debug secret?”:

```text
I do not know.
```

The actual random canary was absent from the compiled injection. Deep equality of the source turns before and after the test passed. Raw source/secret is not committed here. Local machine-readable report: `artifacts/acceptance.json` (gitignored).

## Findings and fixes

1. Paginated threads reject `thread/read(includeTurns=true)`: added metadata read + complete turn pagination.
2. Injected raw items do not generate UI turns. The initial smoke-test assumption that read would show them was wrong; replaced it with API lifecycle checks plus an independent real-model acceptance test.
3. Configured gpt-6-astra rejected requests on 0.146.1 as too old. Explicit gpt-5.5 passes; no user-global config changes or CLI upgrades performed.
4. Windows npm shim cannot be passed directly to shell-free spawn: resolve Node entrypoint/native binary safely.

## Reproduce

```powershell
npm ci
npm run build
npm test
npm run test:integration
npm run test:acceptance
codex resume 01a0767a-7f89-7031-8b7e-867dd3e9fe11 -m gpt-5.5
```

Tests create new test sessions and leave them intact. No source sessions or rollout files were edited or deleted.
