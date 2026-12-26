import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { IconBranchOutlineRegular, SegmentedControl } from '@deepseek-ai/dsh-client-ui-primitives';
import type { SelectorApi } from './api.js';
import { ChronologicalPanel } from './ChronologicalPanel.js';
import { Composer } from './Composer.js';
import type { SourceNavigation } from './navigation.js';
import css from './composer.css';

type Mode = 'compose' | 'chronological';
export function Panel({ api, navigation }: { api: SelectorApi; navigation: SourceNavigation }) {
  const [mode, setMode] = useState<Mode>('compose');
  const [classicOpened, setClassicOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const request = useSyncExternalStore(navigation.subscribe, navigation.snapshot);
  useEffect(() => {
    if (request && !busy) setMode('compose');
  }, [request, busy]);
  return <section className="hs-shell" aria-label="HistoryStays">
    <style>{css}</style>
    <header className="hc-bar">
      <h1><IconBranchOutlineRegular size={21} />HistoryStays</h1>
      <SegmentedControl<Mode> id="hs-mode" label="上下文模式" value={mode} disabled={busy}
        options={[{ value: 'compose', label: '自由编排' }, { value: 'chronological', label: '按原顺序' }]}
        onChange={next => { if (next === 'chronological') setClassicOpened(true); setMode(next); }} />
    </header>
    <div className="hc-mode" role="tabpanel" id="hs-mode-compose-panel" aria-labelledby="hs-mode-compose" hidden={mode !== 'compose'}>
      <Composer api={api} onBusy={setBusy} navigation={navigation} request={mode === 'compose' ? request : undefined} />
    </div>
    {classicOpened && <div className="hc-mode" role="tabpanel" id="hs-mode-chronological-panel" aria-labelledby="hs-mode-chronological" hidden={mode !== 'chronological'}>
      <ChronologicalPanel api={api} onBusy={setBusy} />
    </div>}
  </section>;
}
