/** Local, isolated hands-on fixtures. Never registered in the shipped plugin. */
import type { Context } from '@deepseek-ai/cordis';
import { join, resolve, dirname } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import '@deepseek-ai/dsh-llm';
import '@deepseek-ai/dsh-session-title';
import '@deepseek-ai/dsh-session-persistence';
import { appendDshTurn, dshFixture } from './dshFixture.js';
import { HistoryStaysDsh } from '../src/dsh/service.js';
import { SessionId } from '@deepseek-ai/dsh-session';
import { Session } from '@deepseek-ai/dsh-session-store';

export const name = 'historystays-demo';
export const inject = ['sessions', 'sessionData', 'sessionQuery', 'sessionPersistence', 'llm'];
type Pair = [string, string];
const design: Pair[] = [
  ['先确定阅读器的核心使用场景。', '用户在通勤途中离线阅读，回到电脑后从上次停下的段落继续。'],
  ['正文和标注怎么关联？', '用章节 ID、段落 ID 和文本选区记录位置。重新排版不会改变标注的锚点。'],
  ['离线笔记先存在哪里？', '使用本地 IndexedDB。每次修改写入持久队列，联网后再同步。'],
  ['阅读进度冲突时怎么办？', '保留两端最近的位置。自动选最新一次阅读记录，同时允许回到另一个位置。'],
  ['深色主题要做哪些调整？', '使用低对比度背景和暖灰正文，代码块保留语法高亮。'],
  ['下一次迭代要交付什么？', '先完成离线阅读和跨设备恢复，再接入标注搜索。'],
];
const tests: Pair[] = [
  ['断网场景怎么验收？', '在飞行模式下添加三条标注，重启后它们仍然可见。'],
  ['怎样验证重复同步？', '重放同一批事件两次，断言服务端和本地都只有一份。'],
  ['哪些端需要做回归？', '覆盖 Windows、Android 和 iOS，分别测试离线启动与联网恢复。'],
  ['如何判断可以发布？', '连续三轮通过离线、重连、冲突恢复测试，且没有未处理的同步错误。'],
];
const protocol: Pair[] = [
  ['同步接口需要哪些字段？', '每条变化带文档 ID、客户端事件 ID、内容和基础版本号。'],
  ['如何防止重试生成重复笔记？', '同一个客户端事件 ID 只提交一次。重复请求直接返回第一次写入的结果。'],
  ['设备同时改了同一条笔记怎么办？', '版本冲突时保留两份笔记，请用户选择或手动合并。'],
];
export async function apply(ctx: Context, config: { statePath: string }) {
  const dir = dirname(config.statePath);
  if (!process.env.DSH_HOME || resolve(process.env.DSH_HOME) !== resolve(dir, 'home')) throw new Error('Demo requires an isolated DSH_HOME');
  ctx.on('llm/stream', async function* () { throw new Error('HistoryStays demo is offline. Use your regular Harness to chat.'); });
  async function save(title: string, pairs: Pair[], workspace: string, unfinished = false) {
    const cwd = join(dir, workspace);
    await mkdir(cwd, { recursive: true });
    const session = dshFixture('demo-' + randomUUID(), [], cwd);
    pairs.forEach(([q, a], i) => appendDshTurn(session, q, i + 1, a));
    if (unfinished) {
      session.append('turn/start', { turn: pairs.length + 1 });
      session.append('turn/end', { turn: pairs.length + 1, reason: { kind: 'completed' } });
    }
    session.append('session/title', { title, messageSeqs: [], source: { kind: 'user' } });
    const handle = await ctx.sessionPersistence.create(session.header);
    try { await handle.append(session.snapshotEvents()); await handle.flush(); }
    finally { await handle.close(); }
    return session.id;
  }
  const long: Pair[] = Array.from({ length: 84 }, (_, i) =>
    ['回归记录 ' + (i + 1) + ' · 设备 ' + (i % 4 + 1), '重连检查通过，已确认本地修改仍可读取。']);
  long[70] = ['如何测试多行摘取？', [
    '这行只属于初稿。', '保留这两行文字 🎧', 'const anchor = "段落 42";', '以下所有调试记录都应排除。',
    ...Array.from({ length: 220 }, (_, i) => '记录 ' + (i + 1) + ' · 已离线保存，等待下一次连接。'),
    '防止截断测试 ' + '长字符串'.repeat(200),
  ].join('\r\n')];
  await save('长对话 · 设备回归记录', long, 'reader-checks', true);
  await save('界面草稿 · 空白会话', [], 'reader');
  const release = await save('发布前的验收清单', tests, 'reader-checks');
  const root = await save('离线阅读器 · 产品决策', design, 'reader');
  const service = new HistoryStaysDsh(ctx);
  // Use the production fork path, then append fixture answers to the new
  // child only. No credentials, no model calls and no pre-drawn edges.
  async function branch(parent: string, at: number, title: string, pairs: Pair[]) {
    const before = await service.read(parent);
    const { targetId } = await service.fork(parent, at, before.revision, title);
    const writer = await ctx.sessionData.open(SessionId(targetId), { mode: 'write' });
    try {
      const session = Session.fromData(writer, { mode: 'restore' });
      pairs.forEach(([q, a], i) => appendDshTurn(session, q, at + 2 + i, a));
      await writer.flush();
    } finally { await writer.close(); }
    return targetId;
  }
  const notes = await branch(root, 1, '批注与笔记', [
    ['两处标注重叠怎么展示？', '正文只画一条下划线，点按后在侧栏按时间列出笔记。'],
    ['笔记如何导出？', '按章节导出 Markdown，附上原文、页内位置和笔记内容。'],
  ]);
  const sync = await save('多端同步 · 接口约定', protocol, 'reader-sync');
  const local = await branch(root, 2, '离线存储方案', [
    ['首次打开要预取什么？', '缓存当前章节和接下来两章，插图跟随章节一起保存。'],
    ['本地空间不足怎么办？', '优先移除已读章节。未同步的笔记和用户固定的书籍始终保留。'],
  ]);
  await branch(notes, 2, '阅读侧栏交互', [
    ['怎样回到标注位置？', '点击侧栏笔记，正文滚动到原始段落并短暂高亮。'],
  ]);
  const handoff = await Promise.all([local, sync, release].map(id => service.read(id)));
  const pieces = [[0, 0], [0, 3], [1, 1], [2, 3]].map(([i, chronology]) => ({
    sourceId: handoff[i].source.session.id, revision: handoff[i].revision,
    blockId: handoff[i].blocks[chronology].id, chronology,
  }));
  await service.compose(pieces, local, '离线阅读器 · 交付计划');
  console.log('HISTORYSTAYS: Demo ready. Open HistoryStays in the sidebar. No model requests are allowed.');
}
