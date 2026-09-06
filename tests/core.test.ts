import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Turn } from '../generated/v2/Turn';
import { normalizeTurn } from '../src/core/normalizeTurn.js';
import { selectTurns, formatSelection } from '../src/core/contextSelection.js';
import { compileContext } from '../src/core/contextCompiler.js';

export function fixture(index: number): Turn {
  return { id: `turn-${index}`, items: [
    { type: 'userMessage', id: `u${index}`, clientId: null, content: [{ type: 'text', text: `Q${index}`, text_elements: [] }] },
    { type: 'agentMessage', id: `a${index}`, text: `A${index}`, phase: 'final_answer', memoryCitation: null },
  ], status: 'completed', itemsView: 'full', error: null, startedAt: null, completedAt: null, durationMs: null };
}
test('normalize visible text; omit reasoning, tools, commentary and images; preserve multiple final/legacy messages', () => {
  const raw = fixture(1);
  raw.items.push({ type: 'reasoning', id: 'r', summary: ['SECRET'], content: ['SECRET'] },
    { type: 'agentMessage', id: 'c', text: 'intermediate', phase: 'commentary', memoryCitation: null },
    { type: 'agentMessage', id: 'b', text: 'legacy answer', phase: null, memoryCitation: null },
    { type: 'imageView', id: 'i', path: '/image.png' });
  const turn = normalizeTurn('source', raw, 1);
  assert.equal(turn.userText, 'Q1'); assert.equal(turn.assistantText, 'A1\n\nlegacy answer');
  assert.equal(turn.messages.length, 3); assert.deepEqual(turn.issues, []); assert.equal(turn.selected, false);
});
test('selection controls inclusion, never click ordering; source objects remain unchanged', () => {
  const turns = Array.from({ length: 10 }, (_, i) => normalizeTurn('s', fixture(i), i));
  const selected = selectTurns(turns, ['turn-9', 'turn-3', 'turn-1']);
  assert.deepEqual(compileContext(selected).map(i => i.content[0]), ['Q1', 'A1', 'Q3', 'A3', 'Q9', 'A9'].map((text, i) => ({ type: i % 2 ? 'output_text' : 'input_text', text })));
  assert(turns.every(t => !t.selected)); assert.equal(formatSelection([9, 7, 1, 3, 4, 5, 6]), 'Q1, Q3-Q7, Q9');
});
test('compiler rejects empty, incomplete, missing messages, duplicates, cross-session and unknown selection', () => {
  const t = { ...normalizeTurn('s', fixture(0), 0), selected: true };
  assert.throws(() => compileContext([]), /at least one/);
  for (const role of ['userMessage', 'agentMessage']) {
    const raw = fixture(0); raw.items = raw.items.filter(i => i.type !== role);
    assert.throws(() => compileContext([{ ...normalizeTurn('s', raw, 0), selected: true }]), /Q0/);
  }
  assert.throws(() => compileContext([t, t]), /duplicate/);
  assert.throws(() => compileContext([t, { ...t, sourceThreadId: 'other', index: 1 }]), /Cross-session/);
  assert.throws(() => selectTurns([t], ['unknown']), /Unknown/);
  assert.throws(() => normalizeTurn('s', {} as Turn, 0), /Malformed/);
});
test('in-progress, partial and whitespace-only turns cannot compile', () => {
  for (const raw of [{ ...fixture(0), status: 'inProgress' }, { ...fixture(0), itemsView: 'summary' }] as Turn[]) {
    const t = normalizeTurn('s', raw, 0);
    assert(t.issues.length > 0); assert.throws(() => compileContext([{ ...t, selected: true }]), /Q0/);
  }
  const raw = fixture(0);
  if (raw.items[0].type === 'userMessage') raw.items[0].content = [{ type: 'text', text: '  \n', text_elements: [] }];
  assert(normalizeTurn('s', raw, 0).issues.includes('No usable user text'));
});
test('compiler sorts shuffled input and ignores unselected tool and command output', () => {
  const raw = fixture(1);
  raw.items.push({ type: 'commandExecution', id: 'cmd', pluginId: null, scriptPath: null, command: 'secret command', cwd: '/tmp', processId: null, source: 'agent', status: 'completed', commandActions: [], aggregatedOutput: 'secret output', exitCode: 0, durationMs: 1 });
  const turns = [9, 1, 3].map(i => ({ ...normalizeTurn('s', i === 1 ? raw : fixture(i), i), selected: true }));
  const items = compileContext(turns);
  assert.equal(items[0].content[0].type, 'input_text');
  assert(!JSON.stringify(items).includes('secret'));
  assert.deepEqual(items.filter(i => i.role === 'user').map(i => i.content[0]), [1, 3, 9].map(i => ({ type: 'input_text', text: `Q${i}` })));
});
