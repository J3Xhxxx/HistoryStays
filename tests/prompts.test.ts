import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '@inquirer/testing';
import { checkbox } from '@inquirer/prompts';
import { turnCheckboxConfig } from '../src/prompts.js';
import type { ContextTurn } from '../src/core/normalizeTurn.js';
import { selectTurns } from '../src/core/contextSelection.js';
import { compileContext } from '../src/core/contextCompiler.js';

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
