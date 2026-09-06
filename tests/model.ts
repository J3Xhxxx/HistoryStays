/** Independent of the development agent and the user's global Codex model. */
export function testModel(value = process.env.HISTORYSTAYS_TEST_MODEL): string {
  const model = value ?? 'gpt-5.5';
  if (!model.trim() || /astra/i.test(model)) throw new Error('HISTORYSTAYS_TEST_MODEL must be a basic test model; Astra is prohibited. Default: gpt-5.5.');
  return model;
}
