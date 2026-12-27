import { test } from 'node:test';
import assert from 'node:assert/strict';
import { type Session, SessionId } from '@deepseek-ai/dsh-session';
import { foldSessionTitle } from '@deepseek-ai/dsh-session-title';
import { digest, selectBlocks } from '../src/core/contextBlock.js';
import { extractMessages, fullRanges } from '../src/core/excerpts.js';
import { compileComposition, compileDsh } from '../src/dsh/compiler.js';
import { parseDshLineage, type CompositionRecord } from '../src/dsh/composition.js';
import { LINEAGE_EVENT, reconstructDsh, type DshMessage } from '../src/dsh/history.js';
import { dshFixture, appendDshTurn, fixtureSession } from './dshFixture.js';

const snapshot = (session: Session) => ({ session: session.header, events: session.snapshotEvents() });
const read = (session: Session) => reconstructDsh(snapshot(session));
const text = (session: Session) => session.deriveMessages().map(m => m.content[0]);
const user = (session: Session) => session.deriveMessages().filter(m => m.role === 'user').map(m => m.content[0]);
const line = (text: string) => ({ type: 'text', text });
const range = (messageIndex: number, start: number, end: number) => ({ messageIndex, start, end });
function reseal(r: CompositionRecord) {
  const { recordHash: _, ...body } = r;
  return { ...body, recordHash: digest(body) };
}

test('ordered compiler preserves mixed-source order, role boundaries, workspace and optional title', () => {
  const a = dshFixture('a', ['A0', 'skip', 'A2']);
  const b = dshFixture('b', ['B0', 'B1']);
  const before = [digest(snapshot(a)), digest(snapshot(b))];
  const aa = read(a); const bb = read(b);
  const { seed, lineage } = compileComposition([aa[2], bb[0], aa[0]].map(block => ({ block })), 'hsd_c', 'b', '设计 · 抽取');
  const c = fixtureSession(SessionId('hsd_c'), seed);
  assert.deepEqual(text(c), ['A2', 'Noted.', 'B0', 'Noted.', 'A0', 'Noted.'].map(line));
  assert.equal(foldSessionTitle(c.snapshotEvents())?.title, '设计 · 抽取');
  assert.equal(lineage.workspaceSourceId, 'b');
  assert.deepEqual(lineage.selectedBlocks.map(s => [s.position, s.selectedFromThreadId, s.selectedFromChronology]),
    [[0, 'a', 2], [1, 'b', 0], [2, 'a', 0]]);
  assert.deepEqual(read(c).map(b => [b.originThreadId, b.originIndex, b.chronology]), [['a', 2, 0], ['b', 0, 1], ['a', 0, 2]]);
  assert(!JSON.stringify(seed).includes('skip'));
  assert(!JSON.stringify(lineage).includes('Noted.'), 'v2 must not duplicate message bodies in metadata');
  assert.deepEqual([digest(snapshot(a)), digest(snapshot(b))], before);
});

test('repeated turns have unique occurrence IDs and can be selected independently across generations', () => {
  const [block] = read(dshFixture('a', ['kept 🎧 原文 end']));
  const a = compileComposition([{ block }, { block, ranges: [range(0, 5, 10), range(1, 0, 5)] }, { block }], 'hsd_b', 'a');
  const b = fixtureSession(SessionId('hsd_b'), a.seed);
  appendDshTurn(b, 'new native', 4);
  const blocks = read(b);
  assert.deepEqual(blocks.map(b => b.userText), ['kept 🎧 原文 end', '🎧 原文', 'kept 🎧 原文 end', 'new native']);
  assert.equal(new Set(blocks.map(b => b.id)).size, 4);
  assert.deepEqual(blocks.slice(0, 3).map(b => b.originTurnId), Array(3).fill(block.originTurnId));
  const classic = compileDsh(selectBlocks(blocks, [blocks[3].id, blocks[2].id, blocks[0].id]), 'hsd_classic');
  assert.deepEqual(user(fixtureSession(SessionId('hsd_classic'), classic.seed)), ['kept 🎧 原文 end', 'kept 🎧 原文 end', 'new native'].map(line));
  const c = compileComposition([{ block: blocks[3] }, { block: blocks[1], ranges: [range(0, 3, 5), range(1, 0, 4)] }], 'hsd_c', 'hsd_b');
  const inherited = read(fixtureSession(SessionId('hsd_c'), c.seed));
  assert.deepEqual(inherited.map(b => b.userText), ['new native', '原文']);
  assert.equal(inherited[1].originThreadId, 'a');
  assert.equal(inherited[1].assistantText, 'Note');
  assert.equal(inherited[1].excerpted, true);
  assert.deepEqual(inherited[1].via, { sourceId: 'hsd_b', chronology: 1 });
  assert.deepEqual(inherited[1].originRanges?.map(r => [r.messageIndex, r.start, r.end]), [[0, 8, 10], [1, 0, 4]]);
});

test('extracting visible fragments keeps the route and discards unselected message text, including multiple replies', () => {
  const [block] = read(dshFixture('a', ['零\n用户原文\n不要复制']));
  const original = block.messages[1] as DshMessage;
  block.messages.push({ ...original, text: '前文 演示回答 ✨ 其余' } as DshMessage);
  const ranges = [range(0, 2, 6), range(2, 3, 9)];
  const output = compileComposition([{ block, ranges }], 'hsd_b', 'a');
  const b = fixtureSession(SessionId('hsd_b'), output.seed);
  assert.deepEqual(text(b), ['用户原文', '演示回答 ✨'].map(line));
  assert(!/不要复制|其余|Noted\./.test(JSON.stringify(output)));
  assert.equal(read(b)[0].originRanges?.[1].messageIndex, 2);
  const projected = compileComposition([{ block: read(b)[0] }], 'hsd_c', 'hsd_b');
  assert.deepEqual(projected.lineage.selectedBlocks[0].originRanges, output.lineage.selectedBlocks[0].originRanges);
});

test('range validation rejects untrusted text, invalid UTF-16 boundaries, blank and reordered messages', () => {
  const [block] = read(dshFixture('source', ['a😊 b']));
  const [u, a] = fullRanges(block.messages);
  for (const ranges of [[], [a], [u], [a, u], [u, u, a], [range(0, 0, 2), a], [range(0, 2, 5), a],
    [range(0, 3, 4), a], [range(0, -1, 2), a], [range(0, 0.5, 1), a], [range(0, 1, 100), a],
    [u, range(2, 1, 2)], [{ ...u, text: 'replacement' }, a]]) {
    assert.throws(() => extractMessages(block.messages, ranges));
  }
  assert.equal(extractMessages(block.messages, [range(0, 1, 3), a])[0].text, '😊');
  assert.throws(() => compileComposition([{ block }], 'source', 'source'), /origin/);
  assert.throws(() => compileComposition([{ block }], 'new', 'other'), /workspace/);
  assert.throws(() => compileComposition([{ block: { ...block, issues: ['in progress'] } }], 'new', 'source'), /progress/);
  assert.throws(() => compileComposition([{ block }], 'new', 'source', 'a\nb'), /单行/);
});

test('mixed-source lineage refuses damaged ordering, ranges, mappings and unknown schemas', () => {
  const [block] = read(dshFixture('a'));
  const { lineage, seed } = compileComposition([{ block }, { block }], 'hsd_b', 'a');
  for (const mutate of [
    (r: CompositionRecord) => { r.selectedBlocks.reverse(); },
    (r: CompositionRecord) => { r.selectedBlocks[0].originRanges[0].end = 1000; },
    (r: CompositionRecord) => { r.selectedBlocks[0].selectedFromThreadId = 'hsd_b'; },
    (r: CompositionRecord) => { r.selectedBlocks[1].injectedItemIds[0] = r.selectedBlocks[0].injectedItemIds[0]; },
    (r: CompositionRecord) => { r.workspaceSourceId = 'other'; },
    (r: CompositionRecord) => { r.selectedBlocks[1].originTurnId = ''; },
  ]) {
    const modified = structuredClone(lineage); mutate(modified);
    assert.throws(() => parseDshLineage(reseal(modified), 'hsd_b'), /Invalid/);
  }
  assert.throws(() => parseDshLineage({ ...lineage, recordHash: 'bad' }, 'hsd_b'), /checksum/);
  assert.throws(() => parseDshLineage({ ...lineage, schemaVersion: 3 }, 'hsd_b'), /version/);
  const tampered = structuredClone(lineage);
  tampered.selectedBlocks[0].originRanges[0].end = tampered.selectedBlocks[0].originRanges[0].originalLength = 1;
  if (seed[0].type === LINEAGE_EVENT) seed[0].data = reseal(tampered);
  assert.throws(() => read(fixtureSession(SessionId('hsd_b'), seed)), /mismatch/);
});
