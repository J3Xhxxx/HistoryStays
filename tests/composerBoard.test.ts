import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRequest, cardsFor, dropIndex, editHistory, indexView, pageStart, resolveBoard, sourceIds, sourceLetter, sourceOffset, startHistory, totalPieces, type History } from '../src/client/board.js';
import { newRecipe, readDraft, readRecipe, listRecipes, removeRecipe, saveRecipe } from '../src/client/recipes.js';
import { digest } from '../src/core/contextBlock.js';
import type { SelectorBlock } from '../src/dsh/selectorTypes.js';

function view(sourceId: string) {
  const blocks = Array.from({ length: 4 }, (_, chronology): SelectorBlock => ({
    id: digest([sourceId, chronology]), chronology, originThreadId: sourceId,
    originTurnId: 'id' + chronology, originIndex: chronology, provenance: 'native',
    fingerprint: digest([sourceId, chronology, 'version']), userText: 'question ' + sourceId + chronology,
    assistantText: 'private answer ' + chronology, issues: chronology === 2 ? ['incomplete'] : [],
    messages: [{ role: 'user', text: 'question ' + sourceId + chronology }, { role: 'assistant', text: 'private answer ' + chronology }],
  }));
  return indexView({ sourceId, blocks, expiresAt: 123, previewId: 'server-preview-' + sourceId, workspace: '/fixture-' + sourceId });
}
const a = view('A'); const b = view('B');
const views = new Map([['A', a], ['B', b]]);
const make = () => editHistory(startHistory(), { type: 'insert', cards: cardsFor('A', a.blocks, true) });
const request = (h: History) => buildRequest(h.board, views, '标题', 'request');

test('whole-session groups move as one, split in source order and omit only unavailable turns', () => {
  let h = make();
  assert.equal(h.board.cards.length, 1);
  assert.equal(totalPieces(h.board), 3);
  h = editHistory(h, { type: 'insert', cards: cardsFor('B', b.blocks, true), at: 0 });
  assert.equal(h.board.workspaceId, 'A');
  assert.deepEqual(sourceIds(h.board), ['A', 'B'], 'Moving B above A does not change the source letters');
  assert.deepEqual(sourceIds(readRecipe(JSON.stringify(newRecipe('Order', h.board))).board), ['A', 'B']);
  assert.equal(sourceLetter(26), 'AA');
  const bKey = h.board.cards[0].key;
  h = editHistory(h, { type: 'move', key: bKey, to: dropIndex(0, 2) });
  assert.deepEqual(request(h).items.map(i => i.previewId), ['A', 'A', 'A', 'B', 'B', 'B'].map(s => 'server-preview-' + s));
  h = editHistory(h, { type: 'split', key: bKey });
  assert.equal(h.board.cards.length, 4);
  h = editHistory(h, { type: 'move', key: h.board.cards[3].key, to: 1 });
  assert.deepEqual(request(h).items.map(i => i.blockId), [a.blocks[0], a.blocks[1], a.blocks[3], b.blocks[3], b.blocks[0], b.blocks[1]].map(v => v.id));
  assert.equal(dropIndex(2, 1), 1);
  assert.equal(dropIndex(0, 3), 2);
  assert.equal(dropIndex(1, 2), 1);
  assert.equal(dropIndex(-1, 1), 1);
});

test('copy, excerpt, undo, redo and workspace changes preserve independent occurrences', () => {
  let h = editHistory(startHistory(), { type: 'insert', cards: cardsFor('A', [a.blocks[0]], false) });
  h = editHistory(h, { type: 'duplicate', key: h.board.cards[0].key });
  assert.notEqual(h.board.cards[0].key, h.board.cards[1].key);
  const repeated = resolveBoard(h.board, views);
  assert.equal(repeated.repeats, 1);
  assert.equal(repeated.turns[1].repeatOf, 1);
  h = editHistory(h, { type: 'trim', key: h.board.cards[1].key,
    ranges: [{ messageIndex: 0, start: 9, end: 11 }, { messageIndex: 1, start: 8, end: 14 }] });
  const result = resolveBoard(h.board, views);
  assert.equal(result.repeats, 0);
  assert.deepEqual(result.messages.map(m => m.text), ['question A0', 'private answer 0', 'A0', 'answer']);
  assert(!JSON.stringify(request(h)).includes('private'));
  h = editHistory(h, { type: 'insert', cards: cardsFor('B', [b.blocks[0]], false) });
  h = editHistory(h, { type: 'workspace', sourceId: 'B' });
  assert.equal(request(h).workspacePreviewId, 'server-preview-B');
  const cleared = editHistory(h, { type: 'clear' });
  assert.equal(totalPieces(cleared.board), 0);
  const restored = editHistory(cleared, { type: 'undo' });
  assert.deepEqual(request(restored), request(h));
  assert.deepEqual(editHistory(restored, { type: 'redo' }).board, cleared.board);
  h = editHistory(restored, { type: 'remove', key: h.board.cards[2].key });
  assert.equal(h.board.workspaceId, 'A');
  assert.equal(h.future.length, 0);
});

test('unavailable and silently changed sources block preview and creation instead of skipping pieces', () => {
  const h = make();
  const changed = view('A'); changed.blocks[1].fingerprint = digest('edited');
  const stale = new Map([['A', changed]]);
  assert.match(resolveBoard(h.board, stale).problem!, /变化/);
  assert.throws(() => buildRequest(h.board, stale, '', 'r'), /变化/);
  assert.throws(() => buildRequest(h.board, new Map(), '', 'r'), /来源/);
  assert.throws(() => buildRequest(startHistory().board, views, '', 'r'), /加入/);
  assert.equal(sourceOffset('a\r\nb\r\n尾', 4), 6);
  assert.equal(sourceOffset('🎧\n尾', 3), 3);
});

test('moving across pages keeps every message, including hidden earlier and later cards', () => {
  const blocks = Array.from({ length: 84 }, (_, i) => ({ ...a.blocks[0], id: digest(['A', i]), chronology: i,
    originIndex: i, originTurnId: 'turn-' + i, fingerprint: digest(['turn', i]) }));
  const longView = indexView({ ...a, blocks });
  const data = new Map([['A', longView]]);
  let h = editHistory(startHistory(), { type: 'insert', cards: cardsFor('A', blocks, false) });
  h = editHistory(h, { type: 'move', key: h.board.cards[0].key, to: 83 });
  const content = resolveBoard(h.board, data);
  assert.equal(pageStart(83, h.board.cards.length), 50);
  assert.equal(content.messages.length, 168);
  assert.equal(content.turns.at(-1)?.piece.chronology, 0);
  assert.deepEqual(buildRequest(h.board, data, '', 'move-84').items.map(i => i.blockId),
    [...blocks.slice(1), blocks[0]].map(b => b.id));
  assert.equal(pageStart(83, 50), 0, 'Shrinking a list must not strand the editor on an empty page');
});

test('saved plans retain reference order only, reject malformed metadata, and remove only one named plan', () => {
  const h = make(); const recipe = newRecipe('My plan', h.board);
  const json = JSON.stringify(recipe);
  assert(!/private answer|question A|server-preview-|fixture-A/.test(json));
  assert.deepEqual(readRecipe(json), recipe);
  const corrupted = structuredClone(recipe);
  corrupted.board.cards[0].pieces[0].fingerprint = '';
  assert.throws(() => readRecipe(JSON.stringify(corrupted)));
  assert.throws(() => readRecipe(JSON.stringify({ ...recipe, version: 2 })));
  assert.throws(() => readDraft(JSON.stringify({ version: 1, title: '', board: { ...h.board, workspaceId: 'other' } })));
  const state = new Map<string, string>([['other-app', 'private']]);
  const storage = { get length() { return state.size; }, key: (i: number) => [...state.keys()][i],
    getItem: (k: string) => state.get(k) ?? null, setItem: (k: string, v: string) => state.set(k, v),
    removeItem: (k: string) => state.delete(k) } as unknown as Storage;
  saveRecipe(storage, recipe);
  assert.throws(() => saveRecipe(storage, recipe));
  const another = newRecipe('version 2', h.board);
  saveRecipe(storage, another);
  assert.equal(listRecipes(storage).recipes.length, 2);
  removeRecipe(storage, recipe);
  assert.deepEqual(listRecipes(storage).recipes, [another]);
  assert.equal(state.get('other-app'), 'private');
  assert.throws(() => removeRecipe(storage, recipe));
});
