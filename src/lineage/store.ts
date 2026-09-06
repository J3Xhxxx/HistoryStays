import { mkdir, mkdtemp, open, readFile, link, unlink } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { digest } from '../core/contextBlock.js';
import { parseRecord, type LineageRecord } from './schema.js';

export interface LineageRepository {
  read(threadId: string): Promise<LineageRecord | null>;
  write(record: LineageRecord): Promise<void>;
}
export class LineageStore implements LineageRepository {
  readonly directory: string;
  constructor(root = process.env.HISTORYSTAYS_HOME || join(homedir(), '.historystays')) {
    this.directory = join(resolve(root), 'lineage');
  }
  pathFor(threadId: string): string {
    // Opaque IDs never become paths; this also handles Windows reserved names.
    return join(this.directory, `${digest(threadId)}.json`);
  }
  async read(threadId: string): Promise<LineageRecord | null> {
    const path = this.pathFor(threadId);
    let bytes: string;
    try { bytes = await readFile(path, 'utf8'); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw new Error(`Cannot read lineage ${path}. Restore access before branching. Codex history was not changed.`, { cause: error });
    }
    try { return parseRecord(JSON.parse(bytes), threadId); }
    catch (error) {
      throw new Error(`Corrupted or incompatible lineage ${path}: ${(error as Error).message}. Stop branching and restore this file from a trusted backup; do not delete it to bypass validation. Codex history was not changed.`, { cause: error });
    }
  }
  async write(record: LineageRecord): Promise<void> {
    const valid = parseRecord(record, record.targetThreadId);
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const target = this.pathFor(valid.targetThreadId);
    const temp = `${target}.${randomUUID()}.tmp`;
    try {
      const file = await open(temp, 'wx', 0o600);
      try {
        await file.writeFile(JSON.stringify(valid, null, 2) + '\n');
        await file.sync();
      } finally { await file.close(); }
      // Atomic no-replace publication. Unlike rename on POSIX, link cannot
      // overwrite an existing record if another writer won the race.
      await link(temp, target);
      if (process.platform !== 'win32') {
        const directory = await open(this.directory, 'r');
        try { await directory.sync(); } finally { await directory.close(); }
      }
    } finally {
      // Only our randomly named temporary file, never a record or Codex file.
      await unlink(temp).catch(() => {});
    }
  }
}

/** Preserve a recoverable snapshot when the primary metadata volume fails. */
export async function saveRecoveryRecord(record: LineageRecord): Promise<string> {
  const valid = parseRecord(record, record.targetThreadId);
  const directory = await mkdtemp(join(tmpdir(), 'historystays-recovery-'));
  const path = join(directory, 'lineage.json');
  const file = await open(path, 'wx', 0o600);
  try { await file.writeFile(JSON.stringify(valid, null, 2) + '\n'); await file.sync(); }
  finally { await file.close(); }
  return path;
}
