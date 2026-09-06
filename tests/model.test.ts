import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testModel } from './model.js';

test('test model defaults independently of Codex config and rejects Astra overrides', () => {
  assert.equal(testModel('gpt-5.5'), 'gpt-5.5');
  assert.equal(testModel('gpt-5.4-mini'), 'gpt-5.4-mini');
  assert.throws(() => testModel('gpt-6-astra'), /prohibited/);
  assert.throws(() => testModel('GPT-6-ASTRA-latest'), /prohibited/);
  assert.throws(() => testModel(''), /test model/);
});
