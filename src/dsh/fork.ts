import { randomUUID } from 'node:crypto';
import type { Context } from '@deepseek-ai/cordis';
import { SessionId, SessionLogOffset, SessionSeq, type SessionEvent } from '@deepseek-ai/dsh-session';
import { buildForkCreation } from '@deepseek-ai/dsh-session-data';
import { normalizeSessionTitle } from '@deepseek-ai/dsh-session-title';
import { digest } from '../core/contextBlock.js';
import type { DshBlock } from './composition.js';
import type { DshSnapshot, DshTurn } from './history.js';
import { identifier } from './compositionRequest.js';

export const FORK_EVENT = 'plugin:historystays/fork';
type Origin = Pick<DshBlock, 'originThreadId' | 'originTurnId' | 'originIndex'>;
export interface ForkRecord {
  schemaVersion: 1;
  targetId: string;
  sourceId: string;
  sourceIndex: number;
  endSeq: number;
  origins: Origin[];
  prefixHash: string;
  recordHash: string;
}
declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap { 'plugin:historystays/fork': ForkRecord }
}

export class DshBranchWriteError extends Error {
  constructor(readonly targetId: string, cause: unknown) {
    super(`Harness persistence did not confirm success for ${targetId}. The new session may exist. Do not retry automatically; inspect this ID first. Source history was not changed.`, { cause });
  }
}

export function parseFork(record: ForkRecord, targetId: string, cut: number): ForkRecord {
  if (!record || record.schemaVersion !== 1 || record.targetId !== targetId
    || !identifier(record.sourceId) || record.sourceId === targetId || record.endSeq !== cut - 1
    || !Number.isSafeInteger(record.sourceIndex) || record.sourceIndex < 0
    || !Array.isArray(record.origins) || record.origins.length !== record.sourceIndex + 1
    || !record.origins.every(o => o && identifier(o.originThreadId) && o.originThreadId !== targetId
      && identifier(o.originTurnId) && Number.isSafeInteger(o.originIndex) && o.originIndex >= 0)
    || typeof record.prefixHash !== 'string' || !/^[a-f0-9]{64}$/.test(record.prefixHash)) {
    throw new Error('Invalid HistoryStays fork provenance');
  }
  const { recordHash, ...body } = record;
  if (digest(body) !== recordHash) throw new Error('Invalid HistoryStays fork checksum');
  return record;
}

// Forked logs may include markers belonging to several ancestors. Only the
// record immediately AFTER this Session's inherited cut belongs to this child.
export function readFork(snapshot: DshSnapshot) {
  const cut = snapshot.inheritedEventCount ?? 0;
  const marker = snapshot.events[cut];
  const record = snapshot.events[cut + 1];
  const own = snapshot.events.filter(e => e.type === FORK_EVENT && e.seq >= cut);
  if (!own.length && !snapshot.session.id.startsWith('hsf_')) return;
  if (!snapshot.session.isSeeded || !cut || own.length !== 1 || marker?.type !== 'session/end-seed'
    || !marker.data.inherited || record?.type !== FORK_EVENT || !record.ignorable) {
    throw new Error('Missing or misplaced HistoryStays fork record');
  }
  return parseFork(record.data, snapshot.session.id, cut);
}

export function prefixHash(turns: readonly DshTurn[]) {
  return digest(turns.map(t => [t.turnId, t.endSeq, t.messageIds, t.messages]));
}

export function forkTitle(value: string): string {
  const title = normalizeSessionTitle(value, 240);
  if (!title || title !== value.trim()) throw new Error('请填写单行分支名称，最多 240 个 UTF-8 字节。');
  return title;
}

export function revisionOf(source: DshSnapshot) {
  return digest([source.session, source.inheritedEventCount ?? 0, source.events]);
}

/** A native prefix fork keeps every DSH event through the selected turn/end.
 * The host builds its own tagged seed boundary. Provenance and title are
 * child-only continuation events committed with the fork in a single create. */
export async function forkAtTurn(ctx: Context, sourceId: string, index: number, expectedRevision: string,
  title: string, inspect: (snapshot: DshSnapshot) => { turns: DshTurn[]; blocks: DshBlock[] }) {
  const normalized = forkTitle(title);
  const observed = await ctx.sessionQuery.observeSession(SessionId(sourceId), { projectionMode: 'none' });
  try {
    const events = await observed.data.readEvents(SessionLogOffset(0), SessionLogOffset(observed.cursor + 1));
    const source = { session: observed.header, inheritedEventCount: observed.inheritedEventCount, events };
    if (source.session.id !== sourceId || revisionOf(source) !== expectedRevision) throw new Error('Source changed since preview');
    const { turns, blocks } = inspect(source);
    const at = turns[index]?.endSeq;
    if (!Number.isSafeInteger(index) || index < 0 || at === undefined || blocks[index]?.issues.length
      || events[at]?.type !== 'turn/end' || (observed.persistedEventCount !== undefined && at >= observed.persistedEventCount)) {
      throw new Error('只能从已经完成并保存的问答创建分支。');
    }
    const targetId = SessionId('hsf_' + randomUUID());
    const plan = buildForkCreation(observed.data, targetId, {
      at: SessionSeq(at), meta: source.session.agentPreset ? { agentPreset: source.session.agentPreset } : {},
    });
    const seed: SessionEvent[] = [...plan.options.seed!];
    const body = {
      schemaVersion: 1 as const, targetId, sourceId, sourceIndex: index, endSeq: at,
      origins: blocks.slice(0, index + 1).map(({ originThreadId, originTurnId, originIndex }) =>
        ({ originThreadId, originTurnId, originIndex })),
      prefixHash: prefixHash(turns.slice(0, index + 1)),
    };
    const time = plan.header.createdAt;
    seed.push({ type: FORK_EVENT, seq: SessionSeq(seed.length), time, ignorable: true,
      data: { ...body, recordHash: digest(body) } });
    seed.push({ type: 'session/title', seq: SessionSeq(seed.length), time,
      data: { title: normalized, messageSeqs: [], source: { kind: 'user' } } });
    try {
      const child = await ctx.sessionData.create(plan.header, { ...plan.options, seed });
      try { await child.flush(); } finally { await child.close(); }
    } catch (cause) { throw new DshBranchWriteError(targetId, cause); }
    return { targetId };
  } finally { observed[Symbol.dispose](); }
}
