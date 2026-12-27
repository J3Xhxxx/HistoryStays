import { randomUUID } from 'node:crypto';
import type { Context } from '@deepseek-ai/cordis';
import { buildSessionHeader, checkSessionLog, SessionId, type SessionHeader, type SessionEvent } from '@deepseek-ai/dsh-session';
import { ArraySessionData } from '@deepseek-ai/dsh-session-data';
import '@deepseek-ai/dsh-session-query';
import '@deepseek-ai/dsh-session-persistence';
import { digest, selectBlocks } from '../core/contextBlock.js';
import { reconstructDsh } from './history.js';
import { compileComposition, compileDsh } from './compiler.js';
import type { DshBlock, DshLineage } from './composition.js';
import type { MessageRange } from '../core/excerpts.js';

export interface RevisionBoundItem {
  sourceId: string;
  revision: string;
  blockId: string;
  chronology: number;
  ranges?: MessageRange[];
}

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
    if (source.session.id !== id) throw new Error('Harness returned an unexpected source session');
    return { source, blocks: reconstructDsh(source), revision: digest(source) };
  }
  async branch(id: string, indices: number[], expectedRevision: string) {
    const { source, blocks, revision } = await this.read(id);
    if (revision !== expectedRevision) throw new Error('Source changed since preview. Read it again before selecting.');
    if (!indices.length || indices.some(i => !Number.isSafeInteger(i) || !blocks[i])) throw new Error('Select existing Q indices from the preview');
    const targetId = `hsd_${randomUUID()}`;
    return this.persist(source.session, compileDsh(selectBlocks(blocks, indices.map(i => blocks[i].id)), targetId));
  }
  async compose(items: readonly RevisionBoundItem[], workspaceSourceId: string, title: string) {
    const plan = structuredClone(items);
    const sources = new Map<string, { header: SessionHeader; revision: string; blocks: DshBlock[] }>();
    // Read each distinct source once. Never materialize or resume it as a live agent.
    for (const { sourceId, revision } of plan) {
      if (!sources.has(sourceId)) {
        const view = await this.read(sourceId);
        sources.set(sourceId, { header: view.source.session, revision: view.revision, blocks: view.blocks });
      }
      if (sources.get(sourceId)!.revision !== revision) throw new Error('Source changed since preview: ' + sourceId);
    }
    const workspace = sources.get(workspaceSourceId);
    if (!workspace) throw new Error('请从已选来源中指定工作区。');
    const selection = plan.map(({ sourceId, blockId, chronology, ranges }) => {
      const block = sources.get(sourceId)!.blocks[chronology];
      if (!block || block.id !== blockId || block.sourceThreadId !== sourceId || block.chronology !== chronology) {
        throw new Error('Source changed since preview: ' + sourceId);
      }
      return { block, ranges };
    });
    return this.persist(workspace.header, compileComposition(selection, 'hsd_' + randomUUID(), workspaceSourceId, title));
  }
  private async persist(header: SessionHeader, compiled: { seed: SessionEvent[]; lineage: DshLineage }) {
    const { seed, lineage } = compiled;
    const targetId = lineage.targetThreadId;
    // A selective copy is NOT a native prefix fork. Do not claim isSeeded/parentSession.
    // Replay on detached data before acquiring a writer. The store supplies the
    // end-of-seed marker and its registered message projections.
    const id = SessionId(targetId);
    const target = buildSessionHeader(id, {
      cwd: header.cwd || process.cwd(),
      ...(header.agentPreset ? { agentPreset: header.agentPreset } : {}),
    });
    const data = new ArraySessionData(checkSessionLog(id, target, seed, undefined, 'snapshot'), this.ctx.sessionData);
    this.ctx.sessions.prepare(data, { mode: 'create' });
    const events = await data.readEvents();
    try {
      const handle = await this.ctx.sessionPersistence.create(target);
      try {
        await handle.append(events);
        await handle.flush();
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
