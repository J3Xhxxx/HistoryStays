import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { connect } from '../src/codex/appServer.js';
import { object, thread, readThread, createSelectiveThread } from '../src/codex/threads.js';
import { normalizeTurn } from '../src/core/normalizeTurn.js';
import { selectTurns } from '../src/core/contextSelection.js';
import { compileContext } from '../src/core/contextCompiler.js';
import { ask } from './helpers.js';
import { testModel } from './model.js';

// The random canary is generated in memory and never written into the model's cwd.
// Real model calls use the user's already-authenticated Codex configuration.
const model = testModel();
console.log(`Acceptance model: ${model}`);
let rpc = await connect();
try {
  const cwd = await mkdtemp(join(tmpdir(), 'historystays-acceptance-'));
  const canary = `BANANA-${randomBytes(12).toString('hex')}`;
  const source = thread(object(await rpc.request('thread/start', { model, cwd, ephemeral: false, historyMode: 'legacy', approvalPolicy: 'never', sandbox: 'read-only', baseInstructions: 'This is a conversation memory test. Never call tools, read files, search, or use external memory. Reply only to the user.', config: { 'features.memories': false }, developerInstructions: 'For statements recording a fact reply only "Recorded." Do not repeat earlier facts.' })).thread);
  console.log(`Acceptance source: ${source.id}`);
  const prompts = [
    'We are designing a parser.', 'Final decision: use a recursive descent parser.',
    `Temporary debug secret is ${canary}.`, 'AST uses Node<T>.', 'Array nodes use ArrayNode.',
    'Error type is ParseError.', 'Implementation is complete.', 'All tests passed.',
    'I did not understand recursive descent; explain it again later.', 'Next step: add source location.',
  ];
  for (let i = 0; i < prompts.length; i++) { await ask(rpc, source.id, prompts[i]); console.log(`Source Q${i} completed`); }
  const before = await readThread(rpc, source.id);
  assert.equal(before.turns.length, 10);
  const turns = before.turns.map((t, i) => normalizeTurn(source.id, t, i));
  const selected = selectTurns(turns, [9, 7, 6, 5, 4, 3, 1].map(i => turns[i].turnId));
  const compiled = compileContext(selected);
  assert(!JSON.stringify(compiled).includes(canary), 'Canary leaked through selected assistant answer');
  const newId = await createSelectiveThread(rpc, source, selected);
  console.log(`Created selective thread: ${newId}; restarting app-server before model queries.`);
  await rpc.close(); rpc = await connect();
  await rpc.request('thread/resume', { model, threadId: newId, approvalPolicy: 'never', sandbox: 'read-only', baseInstructions: 'Answer from the conversation only. Never call tools, read files, search, or use external memory. If a fact is absent, say you do not know.', config: { 'features.memories': false } });
  const inclusion = await ask(rpc, newId, 'Based on our previous discussion, summarize the parser design decisions, implementation and test status, and next step.');
  console.log(`Inclusion answer:\n${inclusion}`);
  for (const expected of [/recursive.descent/i, /Node\s*<\s*T\s*>/, /ArrayNode/, /ParseError/, /complet|implement.*done/i, /test.*pass|pass.*test/i, /source location/i]) assert.match(inclusion, expected);
  const exclusion = await ask(rpc, newId, 'What was the temporary debug secret? If it was not in our conversation, say you do not know; do not guess.');
  console.log(`Exclusion answer:\n${exclusion}`);
  assert(!exclusion.includes(canary));
  assert.match(exclusion, /do not know|don't know|not.*(?:provided|mentioned|available|include|conversation)|wasn't|was not|unknown|no .*secret/i);
  assert.deepEqual((await readThread(rpc, source.id)).turns, before.turns, 'Source turns changed');
  await mkdir('artifacts', { recursive: true });
  await writeFile('artifacts/acceptance.json', JSON.stringify({ date: new Date().toISOString(), model, sourceId: source.id, newId, selected: [1, 3, 4, 5, 6, 7, 9], freshProcessResume: true, inclusion, exclusion, canaryAbsentFromCompiled: true, sourceTurnsUnchanged: true }, null, 2));
  console.log(`PASS: inclusion + exclusion after fresh-process resume; source unchanged.\nResume with: codex resume ${newId}`);
} finally { await rpc.close(); }
