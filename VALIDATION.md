# Local validation

## v0.0.5 · Visual context composer · 2026-12-26 UTC

Windows, Node 24.14.1, npm 11.11.0 and the installed Harness 0.2.0-rc.2 desktop runtime. Clean `npm ci`, server/client build and all **78 tests** passed. The final lockfile uses semver 7.8.6 and ws 8.23.4 for the development tooling. npm reported zero vulnerabilities and no dependency problems. The Codex CLI help still reports HistoryStays v0.0.5. No new Codex model run was needed for this Harness change.

**Real model check.** The independent development profile used `deepseek-official/deepseek-flash` with reasoning off, tools disabled, a 300-token output limit and exactly five calls. No Astra calls or global model/API changes. A and X were synthetic conversations persisted through the official Session API. B was a chronological branch of A with two real native follow-up turns. C interleaved X and B using the same reference builder as the editor.

| New position | Source at selection time | Fact recalled in order |
| --- | --- | --- |
| 1 | X Q1, both user and assistant clipped | cobalt, with KESTREL from the assistant only |
| 2 | B Q5, native | snapshot plus unit tests |
| 3 | B Q3, inherited from A Q5 | source locations |
| 4 | X Q0 | tarball |
| 5 | B Q1, inherited from A Q3 | recursive descent |

The two exclusion answers contained UNKNOWN. Before sending C requests the runner compared the ordered user/assistant text and roles with the editor preview. It checked that the omitted codename, discarded random value, clipped random annotation, unused facts and title were absent. It also checked independent workspace selection, preserved origin IDs, A/B/X source revisions, fresh-process C resume and another branch with an intentional duplicate. That branch left C unchanged and gave both occurrences distinct IDs.

- A `hs-test-a-969c382e-1856-4811-a97b-7800244dfdf7`, X `hs-test-mix-18c8638e-ec13-410d-a5fd-b38f72eea792`
- B `hsd_1db0d12b-892b-4880-9b51-afaacc719013`, C `hsd_99406503-1a1b-4337-8040-ca14d647ab4e`
- Local reports in `artifacts/dsh-acceptance-c1c96fe9-00bf-4a61-b464-f091a9299f38/` and `artifacts/dsh-integration-a22ce7c5-8601-4376-9163-8e3f8a63994f/`. The latter used an isolated DSH home and three processes with zero model calls.

**Desktop and browser checks.** The bundled CLI registered the local v0.0.5 package in the desktop profile. On Windows the native DSH window exposed both panel modes, loaded the real acceptance C, showed its excerpt, added eight turns as one group, split into eight, moved Q1 above Q0 and previewed that order. Test edits were undone and the original empty board restored. The later session-menu shortcut, final browser validation and the creation/navigation tests below were exercised in the actual Harness Web UI. The desktop window was not forcibly reloaded over an active personal conversation.

Playwright checked both light and dark modes, widths of 465–1536 px, drag insertion and full-session drops, split, copy, undo, keyboard movement, filtering, original-source navigation, duplicate hints, saved-plan load/append and recovery after a lost response and page reload. The failure check deliberately forwarded one compose request and aborted the response. The read-only lookup recovered the previously persisted two-turn target. The earlier four-turn target was `hsd_0bab5141-86d1-4228-9e7c-8ff873edc8a9`. The chronological selector still displayed Q0 → Q3 for reverse clicks. The session menu opened the requested source even during initial restoration of a five-card draft.

The isolated demo listed only five fixtures before testing. Empty and incomplete turns could not be added. In an 85-turn transcript, search found Q70 beyond the first 60 results. Both mouse and keyboard selected Chinese text, an emoji and a code line from a long reply. The created target read back with exactly the selected two lines and the original CRLF. A second example combined three sources into four cards, six turns and twelve visible messages. The created chat and subsequent inherited history matched the preview. Local screenshots are under `output/playwright/`. Test sessions are retained.

For the long-board check, the isolated Web demo dropped a whole 85-turn session into the editor, skipped the one unavailable turn, split the group and moved the first card to position 84. The two preview pages contained 168 messages in total. The new session showed 84 turns, and rereading Q83 recovered the original Q0. Paging never filtered the compiled request.

## v0.0.4 graphical context selector — 2026-10-24

Target: the installed desktop DSH **0.2.0-rc.2** runtime, launched with its official bundled CLI into the independent `historystays-dev` Web profile. The native client uses the same official slots, sidebar, React 18, components and authenticated transport as Harness. The Electron desktop window was not visually automated; the browser results below are from the real Harness Web host, not a mock UI.

Clean `npm ci`, host/client TypeScript compilation, browser bundle build and **62 unit/regression tests** passed. `npm ls --all` reported no dependency problems; npm audit reported zero vulnerabilities. The original Codex CLI help still runs as HistoryStays v0.0.4. The package dry run contains `dist/client.js` and excludes tests, local reports and screenshots.

Real no-model integration passed in three fresh processes through the selector Remote methods: listing, preview, reverse-order selection, repeated identical request deduplication, read-only result recovery, persisted lineage and restart/resume. Final local report: `artifacts/dsh-integration-3f436f1a-053a-41df-b189-a9d7ceed6bfb/`.

Real-model acceptance passed using **deepseek-official / deepseek-flash**, reasoning **off**, max output 300 tokens, exactly **five** short model calls. It creates two native turns in B and asks three inclusion/exclusion questions in C. No Astra/Pro/reasoner route or global model/API configuration changes were used.

- A: `hs-test-a-0a8833a1-d19a-4bf1-89e1-d4d534b3e2d6`
- B: `hsd_4b688921-0ce5-4b28-bb9d-bf7c102fe39c`
- C: `hsd_746d7982-87e5-42da-bcfa-1bcf16654848`

B reconstructed four inherited and two native blocks. C selected A3/A5/B2 and knew recursive descent, source locations, and snapshot plus unit tests. Both omitted project codename and random canary questions returned UNKNOWN. Assertions checked outgoing conversation messages, exact origin thread/turn pairs, unchanged A/B hashes and C resume in a third process. Report: `artifacts/dsh-acceptance-5e9415f4-c36a-4e9d-93f3-6a31141aae39/`. A is a synthetic fixture saved with the official Session API; all B/C answers are real model turns. Test sessions are retained.

Playwright exercised the real native panel: discoverable sidebar entry without an active chat, title/ID search, expanded answers, inherited/native labels, reverse checkbox order, selected-only preview and creation. On the existing acceptance B fixture, clicks Q5 → Q3 → Q1 displayed Q1 → Q3 → Q5 and created `hsd_88aa0c74-7298-4400-bd23-8a0920a895cd`. The client refreshed the session directory and automatically opened its three selected Q/A pairs with a usable chat composer. Reading that target again showed three inherited blocks with original provenance. Screenshots at 1440×1000 and 460×900 showed usable wide/narrow layouts; browser console reported zero errors/warnings. Screenshots are local under `output/playwright/` and ignored by Git.

Two issues found during real testing were fixed: opening a new target requires refreshing the client session directory first; the isolated test-driver package needs a version for the official DeepSeek package-inventory request extension. Neither fix changes source session data or credentials.

A further browser fault test forwarded the create request to the real server, then aborted only the response. The panel kept creation disabled and displayed the explicit read-only result lookup. That lookup recovered the existing target and its Open button entered the correct one-turn chat. The only browser console error in this test was the deliberately aborted create request. Unit coverage additionally asserts `create → result` invokes branch exactly once and unknown/expired result queries never start writes. The normal flow had no browser errors.

The completed package was refreshed in the desktop profile using the installed runtime's official `plugin --profile desktop add` command. It remains a local checkout link. Refresh/reopen the desktop UI to load the new client entry; installation success is not a claim of Electron visual verification. No tag or remote release was created for this development version.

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
