import { MAX_COMPOSITION_ITEMS, MAX_COMPOSITION_SOURCES, type ComposeInput, type OrderedBlockRef } from './selectorTypes.js';

export const identifier = (value: unknown): value is string => typeof value === 'string'
  && value.length > 0 && value.length <= 512 && value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
const keys = (value: unknown, expected: string[]) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key));

/** Normalize the entire authorized order synchronously, before the first asynchronous read. */
export function parseCompositionRequest(value: unknown): ComposeInput {
  const request = value as ComposeInput;
  if (!keys(request, ['requestId', 'workspacePreviewId', 'items', 'title']) || !identifier(request.requestId)
    || !identifier(request.workspacePreviewId) || !Array.isArray(request.items) || !request.items.length
    || request.items.length > MAX_COMPOSITION_ITEMS || typeof request.title !== 'string' || request.title.length > 240) {
    throw new Error('请检查会话名称、工作区和积木数量。');
  }
  const sources = new Set<string>();
  let rangeCount = 0;
  const items = request.items.map((item): OrderedBlockRef => {
    if (!keys(item, item?.ranges === undefined ? ['previewId', 'blockId'] : ['previewId', 'blockId', 'ranges'])
      || !identifier(item.previewId) || !identifier(item.blockId)) throw new Error('积木引用无效。');
    const ref: OrderedBlockRef = { previewId: item.previewId, blockId: item.blockId };
    sources.add(item.previewId);
    if (item.ranges !== undefined) {
      if (!Array.isArray(item.ranges) || !item.ranges.length || (rangeCount += item.ranges.length) > MAX_COMPOSITION_ITEMS * 4) {
        throw new Error('摘取范围数量无效。');
      }
      ref.ranges = item.ranges.map(r => {
        if (!keys(r, ['messageIndex', 'start', 'end']) || ![r.messageIndex, r.start, r.end].every(Number.isSafeInteger)
          || r.messageIndex < 0 || r.start < 0 || r.end <= r.start) throw new Error('摘取范围无效。');
        return { messageIndex: r.messageIndex, start: r.start, end: r.end };
      });
    }
    return ref;
  });
  if (sources.size > MAX_COMPOSITION_SOURCES || !sources.has(request.workspacePreviewId)) {
    throw new Error('请从已加入的会话中选择工作区，最多支持 ' + MAX_COMPOSITION_SOURCES + ' 个来源。');
  }
  return { requestId: request.requestId, workspacePreviewId: request.workspacePreviewId, title: request.title.trim(), items };
}
