import { randomUUID } from 'node:crypto';
import type { Context } from '@deepseek-ai/cordis';
import { SessionId } from '@deepseek-ai/dsh-session';
import '@deepseek-ai/dsh-session-query';
import '@deepseek-ai/dsh-session-persistence';
import { digest, selectBlocks } from '../core/contextBlock.js';
import { reconstructDsh } from './history.js';
import { compileDsh } from './compiler.js';

export class DshBranchWriteError extends Error {
  constructor(readonly targetId: string, cause: unknown) {
    super(`Harness persistence did not confirm success for ${targetId}. The new session may exist. Do not retry automatically; inspect this ID first. Source history was not changed.`, { cause });
  }
}
/** Calls official read/persistence services; no filesystem access to Harness storage. */
export class HistoryStaysDsh {
  constructor(private readonly ctx: Context) {}
  list() { return this.ctx.sessionQuery.listSessions(); }
  async read(id: string) {
    const source = await this.ctx.sessionQuery.readSession(SessionId(id));
    return { source, blocks: reconstructDsh(source), revision: digest(source) };
  }
  async branch(id: string, indices: number[], expectedRevision: string) {
    const { source, blocks, revision } = await this.read(id);
    if (revision !== expectedRevision) throw new Error('Source changed since preview. Read it again before selecting.');
    if (!indices.length || indices.some(i => !Number.isSafeInteger(i) || !blocks[i])) throw new Error('Select existing Q indices from the preview');
    const targetId = `hsd_${randomUUID()}`;
    const { seed, lineage } = compileDsh(selectBlocks(blocks, indices.map(i => blocks[i].id)), targetId);
    // A selective copy is NOT a native prefix fork. Do not claim isSeeded/parentSession.
    // prepare validates without entering or mutating the source or live registries.
    const target = this.ctx.sessions.prepare(SessionId(targetId), { seed, meta: {
      cwd: source.session.cwd || process.cwd(),
      ...(source.session.agentPreset ? { agentPreset: source.session.agentPreset } : {}),
    } });
    try {
      const handle = await this.ctx.sessionPersistence.create(target.header);
      try {
        await handle.append(target.snapshotEvents());
        await handle.flush(); // In 0.2, append alone is NOT a durability guarantee.
      } finally { await handle.close(); }
    } catch (cause) { throw new DshBranchWriteError(targetId, cause); }
    return { targetId, lineage };
  }
}

export function parseIndices(input: string): number[] {
  if (!/^[Qq]?\d+(?:-[Qq]?\d+)?(?:,[Qq]?\d+(?:-[Qq]?\d+)?)*$/.test(input)) throw new Error('Use Q1,Q3-Q7,Q9 (comma separated, no spaces)');
  const result = new Set<number>();
  for (const part of input.split(',')) {
    const [start, end = start] = part.replace(/[Qq]/g, '').split('-').map(Number);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || end - start > 10000) throw new Error('Invalid selection range');
    for (let i = start; i <= end; i++) result.add(i);
  }
  return [...result].sort((a, b) => a - b);
}
