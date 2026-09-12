import { readFile } from 'node:fs/promises';
import { parseRecord } from './schema.js';
import { LineageStore } from './store.js';

/** Metadata-only recovery: never starts Codex or replays an injection. */
export async function recoverLineage(path: string, store = new LineageStore()): Promise<{ targetThreadId: string; path: string; status: 'restored' | 'already-present' }> {
  let value: unknown;
  try { value = JSON.parse(await readFile(path, 'utf8')); }
  catch (error) {
    // JSON.parse errors can contain excerpts of private history; do not echo them.
    throw new Error(`Cannot read recovery snapshot ${path}. Check that it is readable JSON.`, { cause: error });
  }
  const target = value && typeof value === 'object' && 'targetThreadId' in value ? value.targetThreadId : undefined;
  if (typeof target !== 'string' || !target) throw new Error('Recovery snapshot is missing targetThreadId.');
  const record = parseRecord(value, target);
  const result = { targetThreadId: target, path: store.pathFor(target) };
  const checkExisting = async () => {
    const existing = await store.read(target);
    if (!existing) return false;
    if (existing.recordHash !== record.recordHash) throw new Error(`Different lineage already exists for ${target}; recovery will not overwrite it. Restore from a trusted backup after inspection.`);
    return true;
  };
  if (await checkExisting()) return { ...result, status: 'already-present' };
  try { await store.write(record); }
  catch (error) {
    // Concurrent recovery may already have published this exact validated record.
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || !await checkExisting()) throw error;
    return { ...result, status: 'already-present' };
  }
  return { ...result, status: 'restored' };
}
