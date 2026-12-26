import { blockId, digest, type ContextBlock } from '../core/contextBlock.js';
import { extractMessages, projectRanges, type MessageRange, type OriginRange } from '../core/excerpts.js';
import { parseRecord, type LineageRecord } from '../lineage/schema.js';

export interface DshBlock extends ContextBlock {
  /** A v2 output occurrence is distinct from its immutable originating turn. */
  originRanges?: OriginRange[];
  excerpted?: boolean;
  via?: { sourceId: string; chronology: number };
}
export interface CompositionItem {
  block: DshBlock;
  ranges?: readonly MessageRange[];
}
export interface ComposedBlock {
  id: string;
  position: number;
  originThreadId: string;
  originTurnId: string;
  originIndex: number;
  selectedFromThreadId: string;
  selectedFromBlockId: string;
  selectedFromChronology: number;
  originRanges: OriginRange[];
  excerpted: boolean;
  contentHash: string;
  injectedItemIds: string[];
}
export interface CompositionRecord {
  schemaVersion: 2;
  targetThreadId: string;
  /** Workspace and agent preset are independent of the order of the blocks. */
  workspaceSourceId: string;
  createdAt: string;
  compilerVersion: string;
  selectedBlocks: ComposedBlock[];
  recordHash: string;
}
export type DshLineage = LineageRecord | CompositionRecord;

export const occurrenceId = (target: string, index: number) => blockId(target, 'seed@' + index);
const integer = (value: number) => Number.isSafeInteger(value) && value >= 0;
const nonempty = (value: string) => typeof value === 'string' && !!value.trim();
const hash = (value: string) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
function requireValid(condition: unknown, detail: string): asserts condition {
  if (!condition) throw new Error('Invalid HistoryStays composition: ' + detail);
}

/** V1 remains strict and chronological. V2 position is the explicit output order, not the source Q index. */
export function parseDshLineage(value: unknown, expectedThreadId: string): DshLineage {
  if ((value as Partial<CompositionRecord> | null)?.schemaVersion !== 2) return parseRecord(value, expectedThreadId);
  const record = value as CompositionRecord;
  requireValid(nonempty(record.targetThreadId) && record.targetThreadId === expectedThreadId, 'target mismatch');
  requireValid(nonempty(record.createdAt) && Number.isFinite(Date.parse(record.createdAt))
    && nonempty(record.compilerVersion) && record.compilerVersion.startsWith('dsh/'), 'compiler or date');
  requireValid(Array.isArray(record.selectedBlocks) && record.selectedBlocks.length, 'missing blocks');
  const ids = new Set<string>();
  for (const [index, b] of record.selectedBlocks.entries()) {
    requireValid(b && b.position === index && b.id === occurrenceId(expectedThreadId, index), 'occurrence order');
    requireValid(nonempty(b.originThreadId) && b.originThreadId !== expectedThreadId && nonempty(b.originTurnId)
      && integer(b.originIndex), 'origin');
    requireValid(nonempty(b.selectedFromThreadId) && b.selectedFromThreadId !== expectedThreadId && hash(b.selectedFromBlockId)
      && integer(b.selectedFromChronology), 'selection source');
    requireValid(typeof b.excerpted === 'boolean' && hash(b.contentHash) && Array.isArray(b.originRanges)
      && b.originRanges.length >= 2 && Array.isArray(b.injectedItemIds)
      && b.injectedItemIds.length === b.originRanges.length, 'message mapping');
    let last = -1;
    for (const [i, range] of b.originRanges.entries()) {
      requireValid(range && integer(range.messageIndex) && range.messageIndex > last
        && integer(range.start) && integer(range.end) && integer(range.originalLength)
        && range.start < range.end && range.end <= range.originalLength, 'original message range');
      if (!b.excerpted) requireValid(range.messageIndex === i && range.start === 0 && range.end === range.originalLength, 'unmarked excerpt');
      last = range.messageIndex;
      const id = b.injectedItemIds[i];
      requireValid(nonempty(id) && id.startsWith('msg_') && !ids.has(id), 'injected message identity');
      ids.add(id);
    }
  }
  requireValid(record.selectedBlocks.some(b => b.selectedFromThreadId === record.workspaceSourceId), 'workspace source');
  const { recordHash, ...body } = record;
  requireValid(recordHash === digest(body), 'checksum');
  return structuredClone(record);
}

export function extractBlock({ block, ranges }: CompositionItem) {
  requireValid(block && nonempty(block.sourceThreadId) && nonempty(block.originThreadId)
    && nonempty(block.originTurnId) && integer(block.chronology) && integer(block.originIndex), 'block identity');
  const expected = block.originRanges ? occurrenceId(block.sourceThreadId, block.chronology)
    : blockId(block.originThreadId, block.originTurnId);
  requireValid(block.id === expected, 'block identity');
  if (block.issues.length) throw new Error('Q' + block.chronology + ': ' + block.issues.join(' / '));
  const messages = extractMessages(block.messages, ranges);
  const originRanges = projectRanges(block.messages, ranges, block.originRanges);
  const excerpted = !!block.excerpted || messages.length !== block.messages.length
    || originRanges.some(r => r.start !== 0 || r.end !== r.originalLength);
  return { messages, originRanges, excerpted };
}
