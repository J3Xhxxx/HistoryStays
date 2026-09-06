import { object } from '../src/codex/threads.js';
import type { Rpc } from '../src/codex/rpc.js';
import type { TurnStartParams } from '../generated/v2/TurnStartParams';
import { testModel } from './model.js';

export async function ask(rpc: Rpc, threadId: string, text: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let answer = '';
    const timer = setTimeout(() => finish(new Error('Acceptance turn timed out after 180 seconds')), 180_000);
    function finish(error?: Error) {
      clearTimeout(timer); rpc.off('notification', onNotification); rpc.off('disconnected', onDisconnect);
      if (error) reject(error); else resolve(answer);
    }
    function onDisconnect(error: Error) { finish(error); }
    function onNotification(method: string, params: any) {
      if (params?.threadId !== threadId) return;
      if (method === 'item/completed' && params.item?.type === 'agentMessage' && params.item.phase !== 'commentary') answer += params.item.text + '\n';
      if (method === 'item/started' && ['commandExecution', 'mcpToolCall', 'dynamicToolCall', 'collabAgentToolCall', 'webSearch', 'fileChange', 'imageGeneration'].includes(params.item?.type)) finish(new Error('Acceptance isolation violated: model attempted tool use'));
      if (method === 'turn/completed') finish(params.turn.status === 'completed' ? undefined : new Error(JSON.stringify(params.turn.error ?? params.turn.status)));
    }
    rpc.on('notification', onNotification); rpc.on('disconnected', onDisconnect);
    const params: TurnStartParams = { threadId, model: testModel(), input: [{ type: 'text', text, text_elements: [] }], effort: 'low' };
    rpc.request('turn/start', params).then(object).catch(finish);
  });
}
