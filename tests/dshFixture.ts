import { Session, SessionId, SESSION_FORMAT_VERSION } from '@deepseek-ai/dsh-session';
import { createAssistantMessage, createSystemMessage, createUserMessage } from '@deepseek-ai/dsh-llm';

/** Synthetic visible history, accepted by the real Harness validator; zero model calls. */
export function dshFixture(id: string, facts = ['Intro', 'Parser is recursive descent', 'Discarded secret', 'Next milestone is source locations'], cwd?: string) {
  const session = Session.create(SessionId(id), undefined, { version: SESSION_FORMAT_VERSION, id: SessionId(id),
    createdAt: Date.now(), isSeeded: false, ...(cwd ? { cwd } : {}) });
  facts.forEach((text, index) => appendDshTurn(session, text, index + 1));
  return session;
}

export function appendDshTurn(session: Session, text: string, turn: number, answer = 'Noted.') {
    session.append('turn/start', { turn });
    session.append('step/start', { turn, step: 1 });
    if (turn === 1) session.append('system/message', { turn, step: 1, message: createSystemMessage('') }, { surfaceOp: 'append' });
    session.append('user/message', createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text }] }), { surfaceOp: 'append' });
    session.append('assistant/message', { turn, step: 1, stream: [], message: createAssistantMessage({
      source: { provider: 'deepseek', model: 'fixture' }, content: [{ type: 'text', text: answer }],
    }) }, { surfaceOp: 'append' });
    session.append('step/end', { turn, step: 1 });
    session.append('turn/end', { turn, reason: { kind: 'completed' } });
}
