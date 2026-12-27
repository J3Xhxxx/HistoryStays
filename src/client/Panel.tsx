import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { IconBranchOutlineRegular, SegmentedControl } from '@deepseek-ai/dsh-client-ui-primitives';
import type { SelectorApi } from './api.js';
import { ChronologicalPanel } from './ChronologicalPanel.js';
import { Composer } from './Composer.js';
import { Timeline } from './Timeline.js';
import type { SourceNavigation } from './navigation.js';
import css from './composer.css';
import timelineCss from './timeline.css';

type Mode = 'timeline' | 'compose' | 'chronological';
const lastMode = 'historystays:last-mode';
function initialMode(): Mode {
  try {
    const value = sessionStorage.getItem(lastMode);
    if (value === 'compose' || value === 'chronological') return value;
  } catch { /* Storage is optional. */ }
  return 'timeline';
}
export function Panel({ api, navigation }: { api: SelectorApi; navigation: SourceNavigation }) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [classicOpened, setClassicOpened] = useState(mode === 'chronological');
  const [composerOpened, setComposerOpened] = useState(mode === 'compose');
  const [timelineBusy, setTimelineBusy] = useState(false);
  const [composerBusy, setComposerBusy] = useState(false);
  const [classicBusy, setClassicBusy] = useState(false);
  const busy = timelineBusy || composerBusy || classicBusy;
  const request = useSyncExternalStore(navigation.subscribe, navigation.snapshot);
  useEffect(() => {
    if (request && !busy) setMode(request.mode);
  }, [request, busy]);
  useEffect(() => {
    if (mode === 'chronological') setClassicOpened(true);
    if (mode === 'compose') setComposerOpened(true);
    try { sessionStorage.setItem(lastMode, mode); } catch { /* Keep local state. */ }
  }, [mode]);
  return <section className="hs-shell" aria-label="HistoryStays">
    <style>{css + timelineCss}</style>
    <header className="hc-bar">
      <h1><span className="ht-brand"><IconBranchOutlineRegular size={20} /></span>HistoryStays</h1>
      <SegmentedControl<Mode> id="hs-mode" label="上下文模式" value={mode} disabled={busy}
        options={[{ value: 'timeline', label: '会话时间线' }, { value: 'compose', label: '自由编排' }, { value: 'chronological', label: '按原顺序' }]}
        onChange={setMode} />
    </header>
    <div className="hc-mode" role="tabpanel" id="hs-mode-timeline-panel" aria-labelledby="hs-mode-timeline" hidden={mode !== 'timeline'}>
      <Timeline api={api} onBusy={setTimelineBusy} navigation={navigation} active={mode === 'timeline'} request={mode === 'timeline' && request?.mode === 'timeline' ? request : undefined} />
    </div>
    <div className="hc-mode" role="tabpanel" id="hs-mode-compose-panel" aria-labelledby="hs-mode-compose" hidden={mode !== 'compose'}>
      {(mode === 'compose' || composerOpened) && <Composer api={api} onBusy={setComposerBusy} navigation={navigation}
        request={mode === 'compose' && request?.mode === 'compose' ? request : undefined} />}
    </div>
    {classicOpened && <div className="hc-mode" role="tabpanel" id="hs-mode-chronological-panel" aria-labelledby="hs-mode-chronological" hidden={mode !== 'chronological'}>
      <ChronologicalPanel api={api} onBusy={setClassicBusy} />
    </div>}
  </section>;
}
