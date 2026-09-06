import type { ContextTurn } from './core/normalizeTurn.js';
import type { ContextBlock } from './core/contextBlock.js';

export const safeText = (text: string): string => text.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').replace(/\s+/g, ' ');
export function turnCheckboxConfig(turns: ContextTurn[]) {
  return {
    message: 'Select turns to preserve (Space toggles, Enter continues):',
    choices: turns.map(t => ({ value: t.turnId, name: `Q${t.index} ${safeText(t.userText).slice(0, 160)}`, disabled: t.issues.length ? t.issues.join('; ') : false })),
    pageSize: 15,
    validate: (ids: readonly unknown[]) => ids.length > 0 || 'Select at least one usable turn.',
  };
}

export function blockLabel(block: ContextBlock): string {
  const origin = safeText(block.originThreadId);
  const label = origin.length > 20 ? `${origin.slice(0, 8)}…${origin.slice(-8)}` : origin;
  return `Q${block.chronology} ${label}/Q${block.originIndex} ${block.provenance}`;
}
export function blockCheckboxConfig(blocks: ContextBlock[]) {
  return {
    message: 'Select context (Space toggles, Enter continues):',
    choices: blocks.map(b => ({ value: b.id, name: `${blockLabel(b)}  ${safeText(b.userText).slice(0, 130)}`, disabled: b.issues.length ? b.issues.join('; ') : false })),
    pageSize: 15,
    validate: (ids: readonly unknown[]) => ids.length > 0 || 'Select at least one usable context block.',
  };
}
