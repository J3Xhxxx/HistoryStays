import React from 'react';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-client-ui-layout/client';
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client';
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client';
import type {} from '@deepseek-ai/dsh-client-connection/client';
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client';
import type {} from '@deepseek-ai/dsh-api-session-controller/client';
import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client';
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import type { SessionId } from '@deepseek-ai/dsh-session/types';
import { IconBranchOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { Panel } from './Panel.js';
import { selectorApi } from './api.js';

export const name = 'historystays-client';
export const inject = ['slots', 'uiWorkspace', 'connection', 'sessions'];
function SidebarIcon({ size }: PropsRuntime<'sidebar.panellist'>) { return <IconBranchOutlineRegular size={size} />; }

export function apply(ctx: Context) {
  const connection = ctx.get('connection') as ConnectionHandle;
  const api = selectorApi((...args) => connection.rpc.call(...args), async id => {
    // Persistence publishes a new session before the client directory knows it.
    // Refresh first so openSession can retain a real reference without reinjecting.
    await ctx.sessions.refresh();
    ctx.uiWorkspace.openSession(id as SessionId);
  });
  ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'historystays', inject: () => ({ api }) }, Panel));
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: 'historystays', label: 'HistoryStays', order: 30 }, SidebarIcon));
}
