import type { ContextTurn } from './core/normalizeTurn.js';

export const safeText = (text: string): string => text.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').replace(/\s+/g, ' ');
export function turnCheckboxConfig(turns: ContextTurn[]) {
  return {
    message: 'Select turns to preserve (Space toggles, Enter continues):',
    choices: turns.map(t => ({ value: t.turnId, name: `Q${t.index} ${safeText(t.userText).slice(0, 160)}`, disabled: t.issues.length ? t.issues.join('; ') : false })),
    pageSize: 15,
    validate: (ids: readonly unknown[]) => ids.length > 0 || 'Select at least one usable turn.',
  };
}
