import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import { digest } from '../core/contextBlock.js';
import { DshBranchWriteError, type HistoryStaysDsh, type RevisionBoundItem } from './service.js';
import { identifier, parseCompositionRequest } from './compositionRequest.js';
import { forkTitle } from './fork.js';
import type { ForkInput, SelectorBlock, SelectorCreateInput, SelectorResultInput, SelectorCreated, SelectorErrorCode,
  SelectorPreview, SelectorSession } from './selectorTypes.js';

type Service = Pick<HistoryStaysDsh, 'list' | 'read' | 'branch' | 'compose' | 'fork'>;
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
  blocks: Map<string, { chronology: number; available: boolean }>;
  execution?: { requestId: string; selection: string; pending: boolean; promise: Promise<SelectorCreated> };
}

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
  async list(sessions?: Awaited<ReturnType<Service['list']>>): Promise<SelectorSession[]> {
    this.assertActive();
    sessions ??= await this.service.list();
    let titles: ReadonlyMap<string, string> = new Map();
    if (this.options.readTitles) {
      try { titles = await this.options.readTitles(sessions.map(s => s.header.id)); }
      catch { /* A missing title must not hide an otherwise readable session. */ }
    }
    this.assertActive();
    return sessions.map(({ header }) => ({ id: header.id, createdAt: header.createdAt,
      ...(/^hs-test-(?:a|b|control|mix)-/.test(header.id)
        || (/^hs[df]_/.test(header.id) && basename(header.cwd ?? '').startsWith('historystays-dsh-test-')) ? { testFixture: true } : {}),
      title: titles.get(header.id)?.trim().slice(0, 180) || `Session ${header.id.slice(0, 16)}` }));
  }
  async preview(owner: string, sourceId: unknown): Promise<SelectorPreview> {
    this.assertActive();
    if (!identifier(owner) || !identifier(sourceId)) throw new SelectorError('INVALID_INPUT', 'Select a valid source session.');
    const { source, blocks, revision, turns } = await this.service.read(sourceId);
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
      blocks: new Map(blocks.map(b => [b.id, { chronology: b.chronology, available: !b.issues.length }])) });
    const visible: SelectorBlock[] = blocks.map(b => ({ id: b.id, chronology: b.chronology, time: turns[b.chronology].time,
      originThreadId: b.originThreadId, originTurnId: b.originTurnId, originIndex: b.originIndex,
      provenance: b.provenance, userText: b.userText, assistantText: b.assistantText,
      fingerprint: digest([b.originThreadId, b.originTurnId, b.originIndex, b.messages, b.originRanges]),
      ...(b.excerpted ? { excerpted: true } : {}), ...(b.via ? { via: { ...b.via } } : {}),
      messages: b.messages.map(m => ({ role: m.role, text: m.text })), issues: [...b.issues] }));
    return { sourceId, previewId, expiresAt, blocks: visible, workspace: source.session.cwd || process.cwd(),
      ...(source.session.agentPreset ? { agentPreset: source.session.agentPreset } : {}) };
  }
  private entry(owner: string, previewId: string) {
    const entry = this.previews.get(previewId);
    if (!entry || entry.owner !== owner || entry.expiresAt <= this.now()) {
      throw new SelectorError('PREVIEW_UNAVAILABLE', '预览已过期或不可用，请重新核对来源。');
    }
    return entry;
  }
  private execute(entries: PreviewEntry[], requestId: string, selection: string, create: () => Promise<SelectorCreated>) {
    const prior = entries.find(e => e.execution)?.execution;
    if (prior) {
      if (prior.requestId === requestId && prior.selection === selection && entries.every(e => e.execution === prior)) return prior.promise;
      throw new SelectorError('PREVIEW_USED', '这份预览已用于创建，请先检查上次结果。');
    }
    const promise = Promise.resolve().then(async () => {
      try { return await create(); }
      catch (error) {
        if (error instanceof DshBranchWriteError) throw new SelectorError('WRITE_UNCONFIRMED', error.message, error.targetId);
        if (error instanceof Error && error.message.startsWith('Source changed since preview')) {
          throw new SelectorError('STALE_SOURCE', '预览后有来源发生变化，请重新核对来源后再创建。');
        }
        throw new SelectorError('CREATE_FAILED', error instanceof Error ? error.message : '无法创建新会话。');
      } finally { execution.pending = false; }
    });
    // Reserve every source before yielding. An overlapping request cannot duplicate this write.
    const execution = { requestId, selection, pending: true, promise };
    for (const entry of entries) entry.execution = execution;
    return promise;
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
      const entry = this.entry(owner, body.previewId);
      const selection = digest(['chronological', [...body.selectedIds].sort()]);
      const chosen = body.selectedIds.map(id => entry.blocks.get(id));
      if (chosen.some(b => !b)) throw new SelectorError('INVALID_INPUT', 'Selection contains a turn outside this preview.');
      if (chosen.some(b => !b!.available)) throw new SelectorError('UNAVAILABLE_BLOCKS', 'Incomplete or unavailable turns cannot be selected.');
      const selectedChronology = chosen.map(b => b!.chronology).sort((a, b) => a - b);
      return this.execute([entry], body.requestId, selection, async () => {
        const result = await this.service.branch(entry.sourceId, selectedChronology, entry.revision);
        return { targetId: result.targetId, sourceId: entry.sourceId, selectedChronology: [...selectedChronology] };
      });
    } catch (error) { return Promise.reject(error); }
  }
  fork(owner: string, input: unknown): Promise<SelectorCreated> {
    try {
      this.assertActive();
      const body = input as Partial<ForkInput> | null;
      if (!identifier(owner) || !body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).length !== 4 || !identifier(body.previewId) || !identifier(body.requestId)
        || !identifier(body.blockId) || typeof body.title !== 'string' || body.title.length > 240) {
        throw new SelectorError('INVALID_INPUT', '请选择已完成的问答，并填写分支名称。');
      }
      let title: string;
      try { title = forkTitle(body.title); }
      catch (error) { throw new SelectorError('INVALID_INPUT', (error as Error).message); }
      this.prune();
      const entry = this.entry(owner, body.previewId);
      const cut = entry.blocks.get(body.blockId);
      if (!cut?.available) throw new SelectorError('UNAVAILABLE_BLOCKS', '只能从当前预览中已完成的问答分支。');
      return this.execute([entry], body.requestId, digest(['fork', body.blockId, title]), async () => {
        const result = await this.service.fork(entry.sourceId, cut.chronology, entry.revision, title);
        return { targetId: result.targetId, sourceId: entry.sourceId,
          selectedChronology: Array.from({ length: cut.chronology + 1 }, (_, index) => index) };
      });
    } catch (error) { return Promise.reject(error); }
  }
  compose(owner: string, input: unknown): Promise<SelectorCreated> {
    try {
      this.assertActive();
      if (!identifier(owner)) throw new SelectorError('INVALID_INPUT', '无效的会话连接。');
      let request;
      try { request = parseCompositionRequest(input); }
      catch (error) { throw new SelectorError('INVALID_INPUT', (error as Error).message); }
      this.prune();
      const workspace = this.entry(owner, request.workspacePreviewId);
      const sources = new Map<string, PreviewEntry>();
      const items: RevisionBoundItem[] = request.items.map(({ previewId, blockId, ranges }) => {
        const entry = this.entry(owner, previewId);
        if (sources.has(entry.sourceId) && sources.get(entry.sourceId) !== entry) {
          throw new SelectorError('STALE_SOURCE', '同一会话包含多份预览，请重新核对来源。');
        }
        sources.set(entry.sourceId, entry);
        const block = entry.blocks.get(blockId);
        if (!block) throw new SelectorError('INVALID_INPUT', '积木不属于所选会话。');
        if (!block.available) throw new SelectorError('UNAVAILABLE_BLOCKS', '未完成的问答不能加入上下文。');
        return { sourceId: entry.sourceId, revision: entry.revision, blockId, chronology: block.chronology, ranges };
      });
      return this.execute([...sources.values()], request.requestId, digest(['ordered', request]), async () => {
        const result = await this.service.compose(items, workspace.sourceId, request.title);
        return { targetId: result.targetId, sourceId: workspace.sourceId, selectedChronology: items.map(i => i.chronology),
          orderedSourceIds: items.map(i => i.sourceId) };
      });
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
