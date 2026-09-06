import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '@inquirer/testing';
import { checkbox } from '@inquirer/prompts';
import { turnCheckboxConfig } from '../src/prompts.js';
import type { ContextTurn } from '../src/core/normalizeTurn.js';
import { selectTurns } from '../src/core/contextSelection.js';
import { compileContext } from '../src/core/contextCompiler.js';
import { blockCheckboxConfig } from '../src/prompts.js';
import { reconstructHistory } from '../src/core/virtualHistory.js';
import { compileBlocks, selectBlocks } from '../src/core/contextBlock.js';
import { source, turn, lineage } from './fixtures/lineage.js';

test('actual checkbox rejects empty selection, supports keyboard toggling, compiles chronology', async () => {
  const turns: ContextTurn[] = [0, 1, 2].map(index => ({ sourceThreadId: 's', turnId: `t${index}`, index, userText: `Q${index}`, assistantText: `A${index}`, selected: false, issues: [], messages: [{ role: 'user', text: `Q${index}` }, { role: 'assistant', text: `A${index}` }] }));
  const ui = await render(checkbox, turnCheckboxConfig(turns));
  ui.events.keypress('enter'); await ui.nextRender();
  assert.match(ui.getScreen(), /Select at least one/);
  ui.events.keypress('down'); ui.events.keypress('down'); ui.events.keypress('space');
  ui.events.keypress('up'); ui.events.keypress('up'); ui.events.keypress('space');
  ui.events.keypress('enter');
  const result = compileContext(selectTurns(turns, await ui.answer));
  assert.deepEqual(result.map(i => i.content[0]), [{ type: 'input_text', text: 'Q0' }, { type: 'output_text', text: 'A0' }, { type: 'input_text', text: 'Q2' }, { type: 'output_text', text: 'A2' }]);
});
test('lineage checkbox displays provenance and selects an arbitrary inherited/native mixture', async () => {
  const blocks = reconstructHistory(source('B', [turn('B1'), turn('B2')]), lineage());
  const ui = await render(checkbox, blockCheckboxConfig(blocks));
  assert.match(ui.getScreen(), /inherited/); assert.match(ui.getScreen(), /native/);
  // A1 off, A3 on, A5 on, B1 off, B2 on.
  ui.events.keypress('down'); ui.events.keypress('space');
  ui.events.keypress('down'); ui.events.keypress('space');
  ui.events.keypress('down'); ui.events.keypress('down'); ui.events.keypress('space');
  ui.events.keypress('enter');
  const result = compileBlocks(selectBlocks(blocks, await ui.answer));
  assert.deepEqual(result.filter(i => i.role === 'user').map(i => i.content[0]), ['A3', 'A5', 'B2'].map(text => ({ type: 'input_text', text })));
});
