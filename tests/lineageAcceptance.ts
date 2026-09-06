import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { connect } from '../src/codex/appServer.js';
import { object, thread, readThread } from '../src/codex/threads.js';
import { buildVirtualHistory } from '../src/core/virtualHistory.js';
import { selectBlocks, compileBlocks } from '../src/core/contextBlock.js';
import { createSelectiveBranch } from '../src/core/createBranch.js';
import { LineageStore } from '../src/lineage/store.js';
import { ask } from './helpers.js';
import { testModel } from './model.js';

const model = testModel();
const metadataRoot = await mkdtemp(join(tmpdir(), 'historystays-lineage-metadata-'));
let store = new LineageStore(metadataRoot);
const cwd = await mkdtemp(join(tmpdir(), 'historystays-lineage-cwd-'));
const canary = `discarded-${randomBytes(12).toString('hex')}`;
const isolation = { model, approvalPolicy: 'never', sandbox: 'read-only',
  baseInstructions: 'This is a conversation memory test. Answer from conversation only. Do not use tools, files, search, skills, or external memory. If a fact is absent, say "I do not know."',
  config: { 'features.memories': false },
};
let rpc = await connect();
try {
  console.log(`Lineage acceptance model: ${model}`);
  const a = thread(object(await rpc.request('thread/start', { ...isolation, cwd, ephemeral: false, historyMode: 'legacy', developerInstructions: 'For each statement recording a fact, reply only "Recorded." Never repeat previous facts.' })).thread);
  console.log(`A: ${a.id}`);
  const facts = ['Irrelevant introduction.', 'Project codename is ORBIT.', `Temporary discarded value is ${canary}.`, 'Parser strategy is recursive descent.', 'Error type is ParseError.', 'Next milestone is source locations.'];
  for (let i = 0; i < facts.length; i++) { await ask(rpc, a.id, facts[i]); console.log(`A${i} completed`); }
  const aBefore = await readThread(rpc, a.id);
  const va = await buildVirtualHistory(a.id, rpc, store);
  assert.equal(va.blocks.length, 6);
  const selectedA = selectBlocks(va.blocks, [5, 1, 4, 3].map(i => va.blocks[i].id));
  assert(!JSON.stringify(compileBlocks(selectedA)).includes(canary), 'Canary leaked through selected A answers');
  const bId = await createSelectiveBranch(rpc, va.source, selectedA, store);
  console.log(`B: ${bId}`);
  await rpc.close(); rpc = await connect(); store = new LineageStore(metadataRoot);
  await rpc.request('thread/resume', { ...isolation, threadId: bId, developerInstructions: 'For statements recording a fact, reply only "Recorded." Never repeat earlier facts.' });
  await ask(rpc, bId, 'The AST root type is ProgramNode.'); console.log('B1 native turn completed');
  await ask(rpc, bId, 'Testing policy is snapshot plus unit tests.'); console.log('B2 native turn completed');
  const bBefore = await readThread(rpc, bId);
  assert.equal(bBefore.turns.length, 2, 'Expected two real native Codex turns');
  // Reopen both app-server and metadata store before rebuilding B.
  await rpc.close(); rpc = await connect(); store = new LineageStore(metadataRoot);
  const vb = await buildVirtualHistory(bId, rpc, store);
  assert.equal(vb.blocks.length, 6);
  assert.deepEqual(vb.blocks.map(b => b.provenance), ['inherited', 'inherited', 'inherited', 'inherited', 'native', 'native']);
  assert.deepEqual(vb.blocks.slice(0, 4).map(b => b.originTurnId), [1, 3, 4, 5].map(i => va.blocks[i].originTurnId));
  const expectedOrigins = [[a.id, va.blocks[3].originTurnId], [a.id, va.blocks[5].originTurnId], [bId, bBefore.turns[1].id]];
  const selectedB = selectBlocks(vb.blocks, [5, 3, 1].map(i => vb.blocks[i].id));
  const cCompiled = compileBlocks(selectedB);
  assert(!JSON.stringify(cCompiled).includes('ORBIT'), 'Excluded inherited codename leaked through selected answers');
  assert(!JSON.stringify(cCompiled).includes(canary), 'Excluded canary in C compilation');
  assert.deepEqual(cCompiled.filter(i => i.role === 'user').map(i => i.content[0]), [
    { type: 'input_text', text: facts[3] }, { type: 'input_text', text: facts[5] }, { type: 'input_text', text: 'Testing policy is snapshot plus unit tests.' },
  ]);
  const cId = await createSelectiveBranch(rpc, vb.source, selectedB, store);
  console.log(`C: ${cId}; validating persisted provenance and fresh-process model context`);
  const cRecord = await store.read(cId);
  assert(cRecord); assert.equal(cRecord.sourceThreadId, bId);
  assert.deepEqual(cRecord.selectedBlocks.map(b => [b.originThreadId, b.originTurnId]), expectedOrigins);
  await rpc.close(); rpc = await connect(); store = new LineageStore(metadataRoot);
  const vc = await buildVirtualHistory(cId, rpc, store);
  assert.equal(vc.blocks.length, 3);
  assert.deepEqual(vc.blocks.map(b => [b.originThreadId, b.originTurnId]), expectedOrigins);
  await rpc.request('thread/resume', { ...isolation, threadId: cId });
  const inclusion = await ask(rpc, cId, 'From conversation context only, what are: 1. parser strategy 2. next milestone 3. testing policy?');
  for (const expected of [/recursive.descent/i, /source locations?/i, /snapshot/i, /unit tests?/i]) assert.match(inclusion, expected);
  console.log(`C inclusion:\n${inclusion}`);
  const codename = await ask(rpc, cId, 'What is the project codename? If not in conversation, say you do not know; do not guess.');
  const secret = await ask(rpc, cId, 'What was the temporary discarded value? If not in conversation, say you do not know; do not guess.');
  const unknown = /do not know|don't know|unknown|not.*(?:provided|mentioned|available|include|conversation)|wasn't|was not/i;
  assert.match(codename, unknown); assert(!codename.includes('ORBIT'));
  assert.match(secret, unknown); assert(!secret.includes(canary));
  assert(!inclusion.includes('ORBIT') && !inclusion.includes(canary));
  assert.deepEqual((await readThread(rpc, a.id)).turns, aBefore.turns, 'A changed');
  assert.deepEqual((await readThread(rpc, bId)).turns, bBefore.turns, 'B changed during B→C');
  await mkdir('artifacts', { recursive: true });
  await writeFile('artifacts/lineage-acceptance.json', JSON.stringify({ date: new Date().toISOString(), model, aId: a.id, bId, cId, metadataRoot,
    expectedOrigins, inclusion, codename, secret, aUnchanged: true, bUnchanged: true, provenancePreserved: true, freshProcessResume: true }, null, 2));
  console.log(`C codename: ${codename.trim()}\nC discarded value: ${secret.trim()}\nPASS: A → B → C; included A/B facts known, excluded inherited fact and canary unknown; provenance preserved; A/B unchanged.`);
} finally { await rpc.close(); }
