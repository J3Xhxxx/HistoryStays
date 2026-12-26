import type { ComposeInput, SelectorCreateInput, SelectorResultInput, SelectorCreated, SelectorPreview, SelectorSession } from '../dsh/selectorTypes.js';

export class UiError extends Error {
  constructor(message: string, readonly code = 'transport', readonly targetId?: string) { super(message); }
}
export interface SelectorApi {
  list(signal?: AbortSignal): Promise<SelectorSession[]>;
  preview(sourceId: string, signal?: AbortSignal): Promise<SelectorPreview>;
  create(input: SelectorCreateInput): Promise<SelectorCreated>;
  compose(input: ComposeInput): Promise<SelectorCreated>;
  result(input: SelectorResultInput, signal?: AbortSignal): Promise<SelectorCreated>;
  openSession(id: string): Promise<void>;
}
type Call = (channel: string, endpoint: string, payload: unknown, signal?: AbortSignal) => Promise<unknown>;

/** The host's authenticated transport supplies both HTTP and desktop IPC. Never retry writes. */
export function selectorApi(call: Call, openSession: (id: string) => Promise<void>): SelectorApi {
  const invoke = async <T>(method: string, request: unknown, signal?: AbortSignal): Promise<T> => {
    const result = await call('/api', `historystays/${method}`, { args: { request } }, signal) as {
      ok?: boolean; value?: { ok?: boolean; value?: T; error?: { message?: string; code?: string; targetId?: string } };
      error?: { message?: string };
    };
    if (!result || result.ok !== true) throw new UiError(result?.error?.message || '无法连接 HistoryStays，请确认插件已加载。');
    const reply = result.value;
    if (!reply || reply.ok !== true) throw new UiError(reply?.error?.message || 'HistoryStays 返回了无效响应。', reply?.error?.code, reply?.error?.targetId);
    return reply.value as T;
  };
  return {
    list: signal => invoke('list', {}, signal),
    preview: (sourceId, signal) => invoke('preview', { sourceId }, signal),
    create: input => invoke('create', input),
    compose: input => invoke('compose', input),
    result: (input, signal) => invoke('result', input, signal),
    openSession,
  };
}
