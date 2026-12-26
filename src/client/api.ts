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
const nonempty = (s: unknown): s is string => typeof s === 'string' && !!s.trim();
const hash = (s: unknown) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
function check(condition: unknown): asserts condition {
  if (!condition) throw new UiError('HistoryStays 响应不完整。请确认客户端和插件版本一致，再刷新 DSH。', 'protocol');
}
function validatedPreview(view: SelectorPreview, sourceId: string) {
  check(view?.sourceId === sourceId && nonempty(view.previewId) && Number.isSafeInteger(view.expiresAt)
    && nonempty(view.workspace) && Array.isArray(view.blocks));
  const ids = new Set<string>();
  view.blocks.forEach((block, i) => {
    check(block?.chronology === i && hash(block.id) && !ids.has(block.id) && hash(block.fingerprint)
      && nonempty(block.originThreadId) && nonempty(block.originTurnId) && Number.isSafeInteger(block.originIndex)
      && block.originIndex >= 0 && (block.provenance === 'native' || block.provenance === 'inherited')
      && Array.isArray(block.issues) && block.issues.every(nonempty) && Array.isArray(block.messages)
      && block.messages.every(m => m && (m.role === 'user' || m.role === 'assistant') && nonempty(m.text)));
    ids.add(block.id);
    const user = block.messages.filter(m => m.role === 'user').map(m => m.text).join('\n\n');
    const assistant = block.messages.filter(m => m.role === 'assistant').map(m => m.text).join('\n\n');
    check(block.userText === user && block.assistantText === assistant
      && (block.issues.length || (block.messages[0]?.role === 'user' && nonempty(user) && nonempty(assistant))));
  });
  return view;
}
function validatedResult(result: SelectorCreated) {
  check(nonempty(result?.targetId) && result.targetId.startsWith('hsd_') && nonempty(result.sourceId)
    && result.targetId !== result.sourceId && Array.isArray(result.selectedChronology) && result.selectedChronology.length
    && result.selectedChronology.every(i => Number.isSafeInteger(i) && i >= 0));
  return result;
}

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
    list: async signal => {
      const items = await invoke<SelectorSession[]>('list', {}, signal);
      check(Array.isArray(items) && items.every(s => nonempty(s?.id) && nonempty(s.title) && Number.isSafeInteger(s.createdAt)));
      return items;
    },
    preview: async (sourceId, signal) => validatedPreview(await invoke('preview', { sourceId }, signal), sourceId),
    create: async input => validatedResult(await invoke('create', input)),
    compose: async input => {
      const result = validatedResult(await invoke('compose', input));
      check(result.orderedSourceIds?.length === input.items.length && result.selectedChronology.length === input.items.length
        && result.orderedSourceIds.every(id => nonempty(id) && id !== result.targetId));
      return result;
    },
    result: async (input, signal) => validatedResult(await invoke('result', input, signal)),
    openSession,
  };
}
