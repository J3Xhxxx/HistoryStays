import { SessionLogOffset, type SessionEvent, type SessionHeader } from '@deepseek-ai/dsh-session';
import type { Context } from '@deepseek-ai/cordis';
import { FORK_EVENT, parseFork } from './fork.js';
import { LINEAGE_EVENT } from './history.js';
import { parseDshLineage } from './composition.js';
import type { SelectorSession, TimelineEntry, TimelineLink } from './selectorTypes.js';

type Ancestry = Pick<TimelineEntry, 'links' | 'status'>;
function linksForSeed(header: SessionHeader, event?: SessionEvent): TimelineLink[] {
  if (event?.type !== LINEAGE_EVENT || !event.ignorable || event.seq !== 0) throw new Error('Missing composition record');
  const record = parseDshLineage(event.data, header.id);
  if (record.schemaVersion === 1) return [{ sourceId: record.sourceThreadId, kind: 'selection',
    indices: record.selectedBlocks.map(b => b.selectedFromChronology) }];
  const sources = new Map<string, TimelineLink>();
  for (const block of record.selectedBlocks) {
    const sourceId = block.selectedFromThreadId;
    const link = sources.get(sourceId) ?? { sourceId, kind: 'composition', indices: [] as number[] };
    link.indices.push(block.selectedFromChronology);
    sources.set(sourceId, link);
  }
  return [...sources.values()];
}

/** Read only the marker, never send a directory of conversation text to the
 * browser. Standard DSH forks can omit the parent; don't guess from text. */
export async function ancestry(ctx: Context, header: SessionHeader, signal: AbortSignal): Promise<Ancestry> {
  if (!/^hs[df]_/.test(header.id)) {
    if (header.parentSession && header.parentSession !== header.id) {
      return { links: [{ sourceId: header.parentSession, kind: header.origin ?? 'fork', indices: [] }] };
    }
    return { links: [], ...(header.isSeeded ? { status: 'unknown-parent' as const } : {}) };
  }
  const observed = await ctx.sessionQuery.observeSession(header.id, { projectionMode: 'none', signal });
  try {
    if (observed.header.id !== header.id) throw new Error('Unexpected session');
    const cut = observed.inheritedEventCount;
    if (header.id.startsWith('hsd_')) {
      const [record] = await observed.data.readEvents(SessionLogOffset(0), SessionLogOffset(1));
      return { links: linksForSeed(header, record) };
    }
    const [marker, event] = await observed.data.readEvents(cut, SessionLogOffset(cut + 2));
    if (!header.isSeeded || !cut || marker?.type !== 'session/end-seed' || !marker.data.inherited
      || event?.type !== FORK_EVENT || !event.ignorable || event.seq !== cut + 1) throw new Error('Missing fork record');
    const fork = parseFork(event.data, header.id, cut);
    return { links: [{ sourceId: fork.sourceId, kind: 'fork', indices: [fork.sourceIndex] }] };
  } finally { observed[Symbol.dispose](); }
}

export async function timeline(ctx: Context, sessions: SelectorSession[], headers: SessionHeader[], signal: AbortSignal) {
  const result: TimelineEntry[] = [];
  let next = 0;
  // Bound concurrent cold reads. An unavailable snapshot should not hide siblings.
  async function worker() {
    while (next < sessions.length) {
      signal.throwIfAborted();
      const i = next++;
      try { result[i] = { ...sessions[i], ...await ancestry(ctx, headers[i], signal) }; }
      catch {
        signal.throwIfAborted();
        result[i] = { ...sessions[i], links: [], status: 'unavailable' };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, sessions.length) }, worker));
  return result;
}
