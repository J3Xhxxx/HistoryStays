import { randomBytes } from 'node:crypto';
import type { Rpc } from '../codex/rpc.js';
import { createThreadWithItems } from '../codex/threads.js';
import type { ThreadInjectItemsParams } from '../../generated/v2/ThreadInjectItemsParams';
import { LineageStore, saveRecoveryRecord, type LineageRepository } from '../lineage/store.js';
import { sealRecord, type LineageRecord, type StoredBlock } from '../lineage/schema.js';
import { VERSION } from '../version.js';
import { compileBlocks, digest, type ContextBlock } from './contextBlock.js';

export class LineagePersistenceError extends Error {
  constructor(readonly targetThreadId: string, readonly recoveryRecord: LineageRecord, cause: unknown, readonly recoveryPath?: string) {
    super(`Codex target thread ${targetThreadId} was created and context injection succeeded, but HistoryStays lineage metadata was not saved successfully. Do not retry creation or injection. Source thread is unchanged. ${recoveryPath ? `Recovery snapshot: ${recoveryPath}. Restore metadata storage, then run historystays recover "${recoveryPath}".` : 'Recovery snapshot could not be saved either; inherited context cannot be automatically reconstructed.'} ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = 'LineagePersistenceError';
  }
}
export async function createSelectiveBranch(rpc: Rpc, source: { id: string; cwd: string }, blocks: ContextBlock[], store: LineageRepository = new LineageStore()): Promise<string> {
  // Keep injection and provenance derived from one snapshot across all awaits.
  source = { ...source };
  blocks = structuredClone(blocks);
  if (blocks.some(b => b.sourceThreadId !== source.id)) throw new Error('Source thread mismatch');
  const compiled = compileBlocks(blocks); // validates BEFORE creating anything
  await store.read(source.id); // fail safely if source metadata is corrupted
  const ordered = blocks.filter(b => b.selected).sort((a, b) => a.chronology - b.chronology);
  const items = compiled.map(item => ({ ...item, id: `msg_${randomBytes(16).toString('hex')}` }));
  let offset = 0;
  const snapshots: StoredBlock[] = ordered.map(b => {
    const injectedItemIds = items.slice(offset, offset + b.messages.length).map(i => i.id); offset += b.messages.length;
    return { id: b.id, originThreadId: b.originThreadId, originTurnId: b.originTurnId, originIndex: b.originIndex,
      selectedFromChronology: b.chronology, messages: structuredClone(b.messages), contentHash: digest(b.messages), injectedItemIds };
  });
  const newId = await createThreadWithItems(rpc, source, items as ThreadInjectItemsParams['items'], ordered.map(b => b.originThreadId));
  const record = sealRecord({ schemaVersion: 1, targetThreadId: newId, sourceThreadId: source.id,
    createdAt: new Date().toISOString(), compilerVersion: VERSION, selectedBlocks: snapshots });
  try { await store.write(record); }
  catch (error) {
    const path = await saveRecoveryRecord(record).catch(() => undefined);
    throw new LineagePersistenceError(newId, record, error, path);
  }
  return newId;
}
