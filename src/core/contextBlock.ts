import { createHash } from 'node:crypto';
import type { ContextMessage, ContextTurn } from './types.js';
import { compileContext } from './contextCompiler.js';
import { validateContextSelection } from './contextValidation.js';

/** A selectable unit; origin never changes when the block is inherited again. */
export interface ContextBlock {
  id: string;
  originThreadId: string;
  originTurnId: string;
  originIndex: number;
  sourceThreadId: string;
  chronology: number;
  provenance: 'native' | 'inherited';
  userText: string;
  assistantText: string;
  messages: ContextMessage[];
  issues: string[];
  selected: boolean;
}

export const digest = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const blockId = (threadId: string, turnId: string): string => digest([threadId, turnId]);
export function nativeBlock(turn: ContextTurn, chronology = turn.index): ContextBlock {
  return {
    id: blockId(turn.sourceThreadId, turn.turnId), originThreadId: turn.sourceThreadId,
    originTurnId: turn.turnId, originIndex: turn.index, sourceThreadId: turn.sourceThreadId,
    chronology, provenance: 'native', userText: turn.userText, assistantText: turn.assistantText,
    messages: structuredClone(turn.messages), issues: [...turn.issues], selected: turn.selected,
  };
}
export function selectBlocks(blocks: ContextBlock[], ids: string[]): ContextBlock[] {
  const selected = new Set(ids);
  for (const id of selected) if (!blocks.some(b => b.id === id)) throw new Error(`Unknown context block: ${id}`);
  return blocks.map(b => ({ ...b, selected: selected.has(b.id) }));
}
export function compileBlocks(blocks: ContextBlock[]) {
  return compileContext(validatedBlocks(blocks).map(asTurn));
}
const asTurn = (b: ContextBlock): ContextTurn => ({ sourceThreadId: b.sourceThreadId, turnId: b.id,
  index: b.chronology, userText: b.userText, assistantText: b.assistantText,
  messages: b.messages, issues: b.issues, selected: b.selected });

export function validatedBlocks(blocks: ContextBlock[]): ContextBlock[] {
  for (const b of blocks.filter(b => b.selected)) {
    if (b.id !== blockId(b.originThreadId, b.originTurnId) || !b.originThreadId || !b.originTurnId || !Number.isSafeInteger(b.originIndex) || b.originIndex < 0) throw new Error('Invalid context block identity');
  }
  validateContextSelection(blocks.map(asTurn));
  return blocks.filter(b => b.selected).sort((a, b) => a.chronology - b.chronology);
}
