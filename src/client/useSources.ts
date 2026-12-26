import { useCallback, useEffect, useRef, useState } from 'react';
import type { SelectorApi } from './api.js';
import type { SelectorSession } from '../dsh/selectorTypes.js';
import { indexView, type View } from './board.js';

const detail = (error: unknown) => error instanceof Error ? error.message : '请检查 DSH 连接。';

/** A slow previous read must never change the active source or replace a newer preview. */
export function useSources(api: SelectorApi, boardSources: string[]) {
  const [sessions, setSessions] = useState<SelectorSession[]>([]);
  const [views, setViews] = useState(new Map<string, View>());
  const [sourceId, setSourceId] = useState('');
  const [listing, setListing] = useState(true);
  const [loading, setLoading] = useState(false);
  // A sidebar request can arrive on the very first render, before the restore
  // effect runs. Defer consuming it until all references in the draft are checked.
  const [verifying, setVerifying] = useState(boardSources.length > 0);
  const [readError, setReadError] = useState('');
  const [listError, setListError] = useState('');
  const listAbort = useRef<AbortController>();
  const readAbort = useRef<AbortController>();
  const verifyAbort = useRef<AbortController>();
  const active = useRef('');
  const first = useRef(boardSources);
  const held = useRef(boardSources);
  held.current = boardSources;
  function cache(previous: Map<string, View>, view: View) {
    const next = new Map(previous);
    next.delete(view.sourceId); next.set(view.sourceId, view);
    // Unselected browsing history need not retain entire transcripts indefinitely.
    const keep = new Set([...held.current, active.current, view.sourceId]);
    if (next.size > keep.size + 4) {
      for (const id of next.keys()) {
        if (!keep.has(id)) next.delete(id);
        if (next.size <= keep.size + 4) break;
      }
    }
    return next;
  }
  const refresh = useCallback(async () => {
    listAbort.current?.abort();
    const ctrl = new AbortController(); listAbort.current = ctrl;
    setListing(true); setListError('');
    try {
      const data = await api.list(ctrl.signal);
      if (!ctrl.signal.aborted) setSessions(data);
    } catch (e) { if (!ctrl.signal.aborted) setListError('无法读取会话列表。' + detail(e)); }
    finally { if (!ctrl.signal.aborted) setListing(false); }
  }, [api]);
  const choose = useCallback(async (id: string) => {
    if (verifyAbort.current) return;
    readAbort.current?.abort();
    active.current = id; setSourceId(id); setReadError('');
    if (!id) { setLoading(false); return; }
    const ctrl = new AbortController(); readAbort.current = ctrl;
    setLoading(true);
    try {
      const preview = await api.preview(id, ctrl.signal);
      if (preview.sourceId !== id) throw new Error('来源不匹配。');
      if (!ctrl.signal.aborted) setViews(previous => cache(previous, indexView(preview)));
    } catch (e) {
      if (!ctrl.signal.aborted) {
        setReadError('无法读取该会话。' + detail(e));
        setViews(previous => { const next = new Map(previous); next.delete(id); return next; });
      }
    } finally { if (!ctrl.signal.aborted) setLoading(false); }
  }, [api]);
  const readGroup = useCallback(async (id: string) => {
    const ctrl = new AbortController();
    readAbort.current?.abort(); readAbort.current = ctrl;
    const preview = await api.preview(id, ctrl.signal);
    ctrl.signal.throwIfAborted();
    if (preview.sourceId !== id) throw new Error('来源不匹配。');
    const view = indexView(preview);
    setViews(previous => cache(previous, view));
    return view;
  }, [api]);
  const verify = useCallback(async (ids: string[]) => {
    if (!ids.length) return true;
    readAbort.current?.abort(); setLoading(false);
    verifyAbort.current?.abort();
    const ctrl = new AbortController(); verifyAbort.current = ctrl;
    setVerifying(true);
    const fresh = new Map<string, View>();
    const unique = [...new Set(ids)];
    try {
      // Keep simultaneous host reads bounded when re-opening a many-source plan.
      for (let i = 0; i < unique.length; i += 4) {
        if (ctrl.signal.aborted) return false;
        const results = await Promise.allSettled(unique.slice(i, i + 4).map(id => api.preview(id, ctrl.signal)));
        if (ctrl.signal.aborted) return false;
        results.forEach((result, j) => {
          const id = unique[i + j];
          if (result.status === 'fulfilled' && result.value.sourceId === id) fresh.set(id, indexView(result.value));
        });
      }
      setViews(previous => {
        const next = new Map(previous);
        for (const id of unique) {
          const preview = fresh.get(id);
          if (preview) next.set(id, preview); else next.delete(id);
        }
        return next;
      });
      if (unique.includes(active.current)) setReadError(fresh.has(active.current) ? '' : '来源已不可用，请检查会话列表。');
      return fresh.size === unique.length;
    } finally {
      if (!ctrl.signal.aborted) { setVerifying(false); verifyAbort.current = undefined; }
    }
  }, [api]);
  useEffect(() => {
    void refresh(); void verify(first.current);
    return () => {
      listAbort.current?.abort(); readAbort.current?.abort(); verifyAbort.current?.abort(); verifyAbort.current = undefined;
    };
  }, [refresh, verify]);
  return { sessions, views, sourceId, listing, loading, verifying, readError, listError, refresh, choose, verify, readGroup };
}
