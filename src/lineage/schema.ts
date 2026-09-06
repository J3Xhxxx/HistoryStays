import type { ContextMessage } from '../core/normalizeTurn.js';
import { blockId, digest } from '../core/contextBlock.js';

export interface StoredBlock {
  id: string;
  originThreadId: string;
  originTurnId: string;
  originIndex: number;
  selectedFromChronology: number;
  messages: ContextMessage[];
  contentHash: string;
  injectedItemIds: string[];
}
export interface LineageRecord {
  schemaVersion: 1;
  targetThreadId: string;
  sourceThreadId: string;
  createdAt: string;
  compilerVersion: string;
  selectedBlocks: StoredBlock[];
  recordHash: string;
}
export function sealRecord(record: Omit<LineageRecord, 'recordHash'>): LineageRecord {
  return { ...record, recordHash: digest(record) };
}

function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
const text = (x: unknown): x is string => typeof x === 'string' && x.length > 0;
const integer = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;
/** Reject unknown versions, malformed snapshots, duplicate identity and tampering. */
export function parseRecord(value: unknown, expectedThreadId: string): LineageRecord {
  expect(value && typeof value === 'object' && !Array.isArray(value), 'Expected lineage object');
  const r = value as LineageRecord;
  expect(r.schemaVersion === 1, 'Unsupported lineage schema version');
  expect(text(r.targetThreadId) && r.targetThreadId === expectedThreadId, 'Target thread mismatch');
  expect(text(r.sourceThreadId) && r.sourceThreadId !== r.targetThreadId, 'Invalid source thread');
  expect(text(r.createdAt) && Number.isFinite(Date.parse(r.createdAt)), 'Invalid createdAt');
  expect(text(r.compilerVersion), 'Missing compiler version');
  expect(Array.isArray(r.selectedBlocks) && r.selectedBlocks.length > 0, 'Missing selected blocks');
  let previous = -1;
  const identities = new Set<string>(); const itemIds = new Set<string>();
  for (const b of r.selectedBlocks) {
    expect(b && typeof b === 'object', 'Invalid block');
    expect(text(b.originThreadId) && text(b.originTurnId) && b.id === blockId(b.originThreadId, b.originTurnId), 'Invalid origin identity');
    expect(b.originThreadId !== r.targetThreadId, 'Target cannot be its own origin');
    expect(!identities.has(b.id), 'Duplicate origin'); identities.add(b.id);
    expect(integer(b.originIndex) && integer(b.selectedFromChronology) && b.selectedFromChronology > previous, 'Invalid selection chronology');
    previous = b.selectedFromChronology;
    expect(Array.isArray(b.messages) && b.messages.length >= 2, 'Missing messages');
    for (const m of b.messages) expect(m && (m.role === 'user' || m.role === 'assistant') && text(m.text) && m.text.trim(), 'Invalid message');
    expect(b.messages[0].role === 'user' && b.messages.some(m => m.role === 'assistant'), 'Missing user or assistant');
    expect(b.contentHash === digest(b.messages), 'Message checksum mismatch');
    expect(Array.isArray(b.injectedItemIds) && b.injectedItemIds.length === b.messages.length, 'Invalid injection identity mapping');
    for (const id of b.injectedItemIds) {
      expect(text(id) && id.startsWith('msg_') && !itemIds.has(id), 'Invalid or duplicate injected item ID'); itemIds.add(id);
    }
  }
  const { recordHash, ...body } = r;
  expect(text(recordHash) && recordHash === digest(body), 'Record checksum mismatch');
  return structuredClone(r);
}
