# v0.0.1 local validation

## Release audit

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

