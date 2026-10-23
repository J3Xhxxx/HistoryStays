import { randomUUID } from 'node:crypto';
import { DshBranchWriteError, type HistoryStaysDsh } from './service.js';
import type { SelectorBlock, SelectorCreateInput, SelectorResultInput, SelectorCreated, SelectorErrorCode,
  SelectorPreview, SelectorSession } from './selectorTypes.js';

type Service = Pick<HistoryStaysDsh, 'list' | 'read' | 'branch'>;
export interface SelectorOptions {
  now?: () => number;
  ttlMs?: number;
  maxPreviews?: number;
  /** Adapter may use the official readTitleSnapshots service. Titles are optional metadata. */
  readTitles?: (ids: string[]) => Promise<ReadonlyMap<string, string>>;
}
export class SelectorError extends Error {
  constructor(readonly code: SelectorErrorCode, message: string, readonly targetId?: string) {
    super(message);
    this.name = 'SelectorError';
  }
}
interface PreviewEntry {
  owner: string;
  sourceId: string;
  revision: string;
  expiresAt: number;
  blocks: { id: string; chronology: number; available: boolean }[];
  execution?: { requestId: string; selection: string; pending: boolean; promise: Promise<SelectorCreated> };
}
const identifier = (value: unknown): value is string => typeof value === 'string'
  && value.length > 0 && value.length <= 512 && value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);

/** Read-only previews and one-shot branch writes. No prompt text is retained in the preview cache. */
export class HistoryStaysSelector {
  private readonly previews = new Map<string, PreviewEntry>();
  private readonly now: () => number;
  private readonly ttlMs: number;
  private readonly maxPreviews: number;
  private disposed = false;
  constructor(private readonly service: Service, private readonly options: SelectorOptions = {}) {
    this.now = options.now ?? Date.now;
    this.ttlMs = options.ttlMs ?? 30 * 60_000;
    this.maxPreviews = options.maxPreviews ?? 100;
    if (!Number.isSafeInteger(this.ttlMs) || this.ttlMs <= 0 || !Number.isSafeInteger(this.maxPreviews) || this.maxPreviews <= 0) {
      throw new Error('Invalid selector cache limits');
    }
  }
  private assertActive() {
    if (this.disposed) throw new SelectorError('DISPOSED', 'HistoryStays was reloaded. Reopen the selector.');
  }
  private prune() {
    for (const [id, entry] of this.previews) if (entry.expiresAt <= this.now() && !entry.execution?.pending) this.previews.delete(id);
  }
  async list(): Promise<SelectorSession[]> {
    this.assertActive();
    const sessions = await this.service.list();
    let titles: ReadonlyMap<string, string> = new Map();
    if (this.options.readTitles) {
      try { titles = await this.options.readTitles(sessions.map(s => s.header.id)); }
      catch { /* A missing title must not hide an otherwise readable session. */ }
    }
    this.assertActive();
    return sessions.map(({ header }) => ({ id: header.id, createdAt: header.createdAt,
      title: titles.get(header.id)?.trim().slice(0, 180) || `Session ${header.id.slice(0, 16)}` }));
  }
  async preview(owner: string, sourceId: unknown): Promise<SelectorPreview> {
    this.assertActive();
    if (!identifier(owner) || !identifier(sourceId)) throw new SelectorError('INVALID_INPUT', 'Select a valid source session.');
    const { blocks, revision } = await this.service.read(sourceId);
    this.assertActive();
    this.prune();
    if (this.previews.size >= this.maxPreviews) {
      const evictable = [...this.previews].find(([, entry]) => !entry.execution?.pending);
      if (!evictable) throw new SelectorError('TOO_MANY_PREVIEWS', 'Other branches are still being created. Wait before loading another preview.');
      this.previews.delete(evictable[0]);
    }
    const previewId = randomUUID();
    const expiresAt = this.now() + this.ttlMs;
    // Copy only identity/state needed to authorize a later write, never caller-owned arrays.
    this.previews.set(previewId, { owner, sourceId, revision, expiresAt,
      blocks: blocks.map(b => ({ id: b.id, chronology: b.chronology, available: !b.issues.length })) });
    const visible: SelectorBlock[] = blocks.map(b => ({ id: b.id, chronology: b.chronology,
      originThreadId: b.originThreadId, originTurnId: b.originTurnId, originIndex: b.originIndex,
      provenance: b.provenance, userText: b.userText, assistantText: b.assistantText,
      messages: b.messages.map(m => ({ role: m.role, text: m.text })), issues: [...b.issues] }));
    return { sourceId, previewId, expiresAt, blocks: visible };
  }
  create(owner: string, input: unknown): Promise<SelectorCreated> {
    try {
      this.assertActive();
      const body = input as Partial<SelectorCreateInput> | null;
      if (!identifier(owner) || !body || typeof body !== 'object' || Array.isArray(body)
        || !identifier(body.previewId) || !identifier(body.requestId) || !Array.isArray(body.selectedIds)
        || !body.selectedIds.length || body.selectedIds.length > 10_000 || !body.selectedIds.every(identifier)
        || new Set(body.selectedIds).size !== body.selectedIds.length) {
        throw new SelectorError('INVALID_INPUT', 'Select at least one available turn and submit a valid creation request.');
      }
      this.prune();
      const entry = this.previews.get(body.previewId);
      if (!entry || entry.owner !== owner || entry.expiresAt <= this.now()) {
        throw new SelectorError('PREVIEW_UNAVAILABLE', 'This preview expired or belongs to another connection. Reload the source before selecting.');
      }
      const selection = JSON.stringify([...body.selectedIds].sort());
      if (entry.execution) {
        if (entry.execution.requestId === body.requestId && entry.execution.selection === selection) return entry.execution.promise;
        throw new SelectorError('PREVIEW_USED', 'A creation request already used this preview. Check its result before loading a new preview.');
      }
      const chosen = body.selectedIds.map(id => entry.blocks.find(b => b.id === id));
      if (chosen.some(b => !b)) throw new SelectorError('INVALID_INPUT', 'Selection contains a turn outside this preview.');
      if (chosen.some(b => !b!.available)) throw new SelectorError('UNAVAILABLE_BLOCKS', 'Incomplete or unavailable turns cannot be selected.');
      const selectedChronology = chosen.map(b => b!.chronology).sort((a, b) => a - b);
      // Publish the promise before calling the async service. Repeated identical requests
      // observe the same outcome, including ambiguous failures, and never inject again.
      const promise = Promise.resolve().then(async () => {
        try {
          const result = await this.service.branch(entry.sourceId, selectedChronology, entry.revision);
          return { targetId: result.targetId, sourceId: entry.sourceId, selectedChronology: [...selectedChronology] };
        } catch (error) {
          if (error instanceof DshBranchWriteError) throw new SelectorError('WRITE_UNCONFIRMED', error.message, error.targetId);
          if (error instanceof Error && error.message.startsWith('Source changed since preview')) {
            throw new SelectorError('STALE_SOURCE', 'The source changed after this preview. Reload it and select again.');
          }
          throw new SelectorError('CREATE_FAILED', error instanceof Error ? error.message : 'Could not create the new session.');
        } finally { if (entry.execution) entry.execution.pending = false; }
      });
      entry.execution = { requestId: body.requestId, selection, pending: true, promise };
      return promise;
    } catch (error) { return Promise.reject(error); }
  }
  /** Look up an admitted write only. A missing request is never started by this method. */
  result(owner: string, input: unknown): Promise<SelectorCreated> {
    try {
      this.assertActive();
      const body = input as Partial<SelectorResultInput> | null;
      if (!identifier(owner) || !body || typeof body !== 'object' || Array.isArray(body)
        || !identifier(body.previewId) || !identifier(body.requestId)) {
        throw new SelectorError('INVALID_INPUT', 'Provide the original preview and request IDs to look up its result.');
      }
      this.prune();
      const entry = this.previews.get(body.previewId);
      if (!entry || entry.owner !== owner || entry.expiresAt <= this.now()
        || !entry.execution || entry.execution.requestId !== body.requestId) {
        throw new SelectorError('RESULT_UNKNOWN', 'No retained result is available for this request. This does not mean no session was created. Check the session list before considering another creation.');
      }
      return entry.execution.promise;
    } catch (error) { return Promise.reject(error); }
  }
  dispose() { this.disposed = true; this.previews.clear(); }
}
