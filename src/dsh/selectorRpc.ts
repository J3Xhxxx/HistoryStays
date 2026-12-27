import type { Context } from '@deepseek-ai/cordis';
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import '@deepseek-ai/dsh-client-connection';
import { SessionId } from '@deepseek-ai/dsh-session';
import { HistoryStaysDsh } from './service.js';
import { HistoryStaysSelector, SelectorError } from './selector.js';
import type { SelectorCreated, SelectorFailure, SelectorPreview, SelectorSession, TimelineEntry } from './selectorTypes.js';
import { timeline } from './timeline.js';

export type SelectorRpcResult<T> = { ok: true; value: T } | { ok: false; error: SelectorFailure };

declare module '@deepseek-ai/cordis' {
  interface Context { historyStaysSelector: HistoryStaysSelectorRpc }
}

/** Native Remote endpoints use Harness authentication and its Web/Electron carrier. */
export class HistoryStaysSelectorRpc extends TypertRemoteService {
  static inject = ['sessions', 'sessionData', 'sessionQuery', 'sessionPersistence', 'connection'];
  private readonly selector: HistoryStaysSelector;

  constructor(ctx: Context) {
    super(ctx, 'historyStaysSelector', { namespace: 'historystays' });
    this.selector = new HistoryStaysSelector(new HistoryStaysDsh(ctx), {
      readTitles: async ids => {
        const observations = await ctx.sessionQuery.readTitleSnapshots(ids.map(SessionId));
        return new Map(observations.flatMap(row => row.status === 'fulfilled' && row.value.title
          ? [[row.sessionId, row.value.title.title] as const] : []));
      },
    });
    ctx.effect(() => () => this.selector.dispose());
  }

  // DSH 0.4 supplies the caller on the invocation. In-process drivers have
  // no peer and must not share their receipts with any remote client.
  private owner() {
    const peer = this.ctx.invocation?.peer;
    return peer ? 'peer:' + peer.id : 'local';
  }

  // The official SRC-mode gateway reflects these exact parameter names. Keep
  // request as a plain identifier and signal last; do not minify this module.
  @Remote
  async list(request: unknown, signal: AbortSignal): Promise<SelectorRpcResult<SelectorSession[]>> {
    return this.respond(signal, async () => {
      this.request(request, []);
      return this.selector.list();
    });
  }

  @Remote
  async timeline(request: unknown, signal: AbortSignal): Promise<SelectorRpcResult<TimelineEntry[]>> {
    return this.respond(signal, async () => {
      this.request(request, []);
      const rows = await this.ctx.sessionQuery.listSessions(signal);
      return timeline(this.ctx, await this.selector.list(rows), rows.map(row => row.header), signal);
    });
  }

  @Remote
  async fork(request: unknown, signal: AbortSignal): Promise<SelectorRpcResult<SelectorCreated>> {
    return this.respond(signal, async () => {
      this.request(request, ['previewId', 'requestId', 'blockId', 'title']);
      return this.selector.fork(this.owner(), request);
    });
  }

  @Remote
  async preview(request: unknown, signal: AbortSignal): Promise<SelectorRpcResult<SelectorPreview>> {
    return this.respond(signal, async () => {
      const input = this.request(request, ['sourceId']);
      return this.selector.preview(this.owner(), input.sourceId);
    });
  }

  @Remote
  async create(request: unknown, signal: AbortSignal): Promise<SelectorRpcResult<SelectorCreated>> {
    return this.respond(signal, async () => {
      this.request(request, ['previewId', 'selectedIds', 'requestId']);
      return this.selector.create(this.owner(), request);
    });
  }

  @Remote
  async compose(request: unknown, signal: AbortSignal): Promise<SelectorRpcResult<SelectorCreated>> {
    return this.respond(signal, async () => {
      this.request(request, ['requestId', 'workspacePreviewId', 'title', 'items']);
      return this.selector.compose(this.owner(), request);
    });
  }

  @Remote
  async result(request: unknown, signal: AbortSignal): Promise<SelectorRpcResult<SelectorCreated>> {
    return this.respond(signal, async () => {
      this.request(request, ['previewId', 'requestId']);
      return this.selector.result(this.owner(), request);
    });
  }

  private request(value: unknown, keys: string[]): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) {
      throw new SelectorError('INVALID_INPUT', 'Invalid HistoryStays request. Reload the selector and try again.');
    }
    return value as Record<string, unknown>;
  }

  private async respond<T>(signal: AbortSignal, operation: () => Promise<T>): Promise<SelectorRpcResult<T>> {
    if (this.ctx.invocation && this.ctx.invocation.peer.principal.kind !== 'owner') {
      return { ok: false, error: { code: 'UNAUTHORIZED', message: '只有当前 Harness 的所有者可以访问会话历史。' } };
    }
    if (signal.aborted) return { ok: false, error: { code: 'CANCELLED', message: 'The request was cancelled before it started.' } };
    try {
      // Do not reinterpret an admitted write as a failure if cancellation arrives
      // while it is being persisted. Its one-shot controller retains the outcome.
      return { ok: true, value: await operation() };
    } catch (error) {
      if (error instanceof SelectorError) return { ok: false, error: {
        code: error.code, message: error.message, ...(error.targetId ? { targetId: error.targetId } : {}),
      } };
      return { ok: false, error: { code: 'READ_FAILED',
        message: error instanceof Error ? error.message : 'Could not read the session. Refresh the selector and try again.' } };
    }
  }
}

export default HistoryStaysSelectorRpc;
