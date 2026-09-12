import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconstructHistory } from '../src/core/virtualHistory.js';
import { selectBlocks, compileBlocks, blockId } from '../src/core/contextBlock.js';
import { turn, source, lineage } from './fixtures/lineage.js';

test('plain threads stay native; B virtual history prepends inherited A blocks', () => {
  assert.equal(reconstructHistory(source('A', [turn('A0')]), null)[0].provenance, 'native');
  const raw = source('B', [turn('B1'), turn('B2')]); const before = structuredClone(raw);
  const blocks = reconstructHistory(raw, lineage());
  assert.deepEqual(blocks.map(b => [b.originThreadId, b.originTurnId, b.provenance]), [
    ['A', 'A1', 'inherited'], ['A', 'A3', 'inherited'], ['A', 'A5', 'inherited'], ['B', 'B1', 'native'], ['B', 'B2', 'native'],
  ]);
  assert.deepEqual(blocks.map(b => b.chronology), [0, 1, 2, 3, 4]);
  const selected = selectBlocks(blocks, [blockId('B', 'B2'), blockId('A', 'A5'), blockId('A', 'A3')]);
  assert.deepEqual(compileBlocks(selected).filter(i => i.role === 'user').map(i => i.content[0]), ['A3', 'A5', 'B2'].map(text => ({ type: 'input_text', text })));
  assert.deepEqual(raw, before);
});
test('future exposed injection is deduplicated by exact recorded message identity', () => {
  const record = lineage();
  const exposed = record.selectedBlocks.map(b => {
    const raw = turn(`exposed-${b.originTurnId}`, b.messages[0].text);
    raw.items.forEach((item, i) => { item.id = b.injectedItemIds[i]; }); return raw;
  });
  const blocks = reconstructHistory(source('B', [...exposed, turn('B1')]), record);
  assert.equal(blocks.length, 4); assert.equal(blocks[3].originTurnId, 'B1'); assert.equal(blocks[3].originIndex, 0);
});
test('rewritten or partial injection projection fails closed; identical native turns with distinct IDs survive without lineage', () => {
  assert.throws(() => reconstructHistory(source('B', [turn('new-id', 'A1')]), lineage()), /Ambiguous/);
  const partial = turn('partial', 'A1'); partial.items[0].id = 'msg_1u'; partial.items[1].id = 'msg_1a';
  assert.throws(() => reconstructHistory(source('B', [partial]), lineage()), /Partial/);
  assert.equal(reconstructHistory(source('X', [turn('1', 'same'), turn('2', 'same')]), null).length, 2);
});
test('duplicate native IDs deduplicate only when identical; conflicts error', () => {
  assert.equal(reconstructHistory(source('B', [turn('B1'), turn('B1')]), lineage()).length, 4);
  assert.throws(() => reconstructHistory(source('B', [turn('B1'), turn('B1', 'changed')]), lineage()), /Conflicting/);
});
test('rewritten injection grouped or split across UI turns also fails closed', () => {
  const grouped = turn('group'); grouped.items = [turn('u1', 'A1'), turn('u3', 'A3')].flatMap(t => t.items);
  assert.throws(() => reconstructHistory(source('B', [grouped]), lineage()), /Ambiguous/);
  const original = turn('rewrite', 'A1');
  const userOnly = { ...original, id: 'first', items: [original.items[0]] };
  const assistantOnly = { ...original, id: 'second', items: [original.items[1]] };
  assert.throws(() => reconstructHistory(source('B', [userOnly, assistantOnly]), lineage()), /Ambiguous/);
});
test('duplicate native turns with inconsistent completion or loading state fail closed', () => {
  const completed = turn('B1');
  assert.throws(() => reconstructHistory(source('B', [completed, { ...completed, status: 'inProgress' }]), lineage()), /Conflicting/);
  assert.throws(() => reconstructHistory(source('B', [completed, { ...completed, itemsView: 'summary' }]), lineage()), /Conflicting/);
});
