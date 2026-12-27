# HistoryStays · Codex CLI

[返回项目首页](../README.md) · [Codex 验收记录](../VALIDATION.md)

从一个已有的 Codex thread 选择任意已完成问答，按原时间顺序创建新 thread。源会话保持不变。想跨会话拖动、摘取部分原文，请使用 [DeepSeek Harness 编排器](https://github.com/J3Xhxxx/HistoryStays/tree/codex/context-composer)。

## 运行

需要 Node.js 22.13+、npm 和已登录的 Codex CLI。已验证的协议来自 `codex-cli 0.146.1`，其中 `thread/inject_items` 是实验性接口。若本机安装了不同版本，请先验证兼容性。无需提供 API Key 给 HistoryStays。

```sh
git clone https://github.com/J3Xhxxx/HistoryStays.git
cd HistoryStays
npm ci
npm run build
npm start
```

已有源码时，从项目根目录的 `npm ci` 开始即可。也可用 `npm link` 将构建产物注册为 `historystays`。

1. 选择本机未归档的会话。按空格勾选问答，回车查看选择结果。
2. 按 Q 编号和原始来源核对内容。即使先选 Q9，再选 Q3、Q1，结果依然是 Q1 → Q3 → Q9。
3. 确认创建后，复制 CLI 打印的 `codex resume <new-thread-id>` 继续。它沿用来源工作目录和当前 Codex 配置。按 Ctrl+C 可以取消交互。

| 操作 | 命令 |
| --- | --- |
| 只读列出本地会话 | `npm start -- list` |
| 查看每块的问答和完整来源 | `npm start -- read <thread-id>` |
| 查看参数 | `node dist/src/cli.js --help` |
| 沿用当前 Codex 配置继续对话 | `codex resume <new-thread-id>` |
| 显式选择已验证的模型 | `codex resume <new-thread-id> -m gpt-5.5` |

如果 PowerShell 找不到可执行程序，可将 `CODEX_BIN` 设为原生可执行文件的绝对路径。不要传递命令行参数或 `.cmd` 包装器。设置 `$env:DEBUG = 'historystays:*'` 可查看请求方法和编号。

## 为什么 Codex 界面里可能没有旧问答

在已验证的 CLI 版本里，注入的历史可以进入模型请求，但不会自动显示成 Codex 原生界面的历史轮次。HistoryStays 将随新 thread 保存的来源快照和后来新增的问答合成一份可选列表。

例如第一次从 A 选 A1、A3、A5 创建 B，在 B 继续得到 B1、B2。再次读取 B 可见三条 `inherited` 和两条 `native`。选择 A3、A5、B2 创建 C 时，前两条仍指向 A。本次选择来源是 B，原始来源没有被覆盖。

旧版 v0.0.1 创建的会话没有来源快照。若缺失快照，HistoryStays 只能显示宿主返回的原生问答，不会推断哪些内容曾被注入。

## 数据与安全

工具启动 `codex app-server --stdio`，通过 `thread/list`（`useStateDbOnly: true`）、`thread/read` 和 `thread/turns/list` 分页读取。只针对新 thread 调用 `thread/start` 和 `thread/inject_items`。不直接读写 rollout JSONL，不向来源追加消息，也不归档、回滚或删除来源。

| 原始内容 | 处理方式 |
| --- | --- |
| `userMessage` 的文本 | 保留，多个文本块按顺序用换行连接 |
| `agentMessage` 的 `final_answer`，或旧版缺失 phase 的回答 | 保留所有非空可见回答及其相对顺序 |
| `commentary`、推理、工具调用与输出、计划、文件差异、压缩事件 | 忽略 |
| 图片、音频、结构化引用 | 不复制，原文中的字面引用仍然保留 |
| 未完成、未加载完整、缺少用户或助手文本的轮次 | 禁用，创建前再次校验 |

选择范围只控制复制的历史。当前模型的指令、记忆、文件访问、工具和上下文窗口仍由 Codex 管理。

## 来源快照与恢复

默认目录是 `~/.historystays/lineage/`，可用 `HISTORYSTAYS_HOME` 更改根目录。每个新 thread 一份 JSON，文件名取自目标 ID 的 SHA-256。快照在本机以明文存储所选消息、来源、顺序、校验和和注入消息 ID。需要再次分支时请保留这份数据。

注入成功后，HistoryStays 才写入临时文件、同步到磁盘，并用同目录硬链接原子发布，拒绝覆盖已有记录。文件系统不支持硬链接时会报错。如果 CLI 报告创建或注入状态不明，先检查它给出的目标 ID，不要重复注入。

如果 **注入已经成功，但来源快照保存失败**，请保留错误提示中的目标 ID 和恢复文件路径。修复目录权限或磁盘空间后，再导入可信快照。

- 在 [可视化开发分支](https://github.com/J3Xhxxx/HistoryStays/tree/codex/context-composer) 提供的新版 CLI 中运行 `npm start -- recover "<recovery-file>"`。它只恢复元数据，不启动 Codex，不消耗模型配额。相同记录可重复导入，冲突或损坏的已有记录不会被覆盖。
- 默认分支 v0.0.2 尚无 `recover` 子命令。可在已构建的项目根目录执行下面的导入命令，替换末尾的占位路径。它同样只写入来源快照，已有文件时会停止。

```sh
node --input-type=module -e 'import {readFile} from "node:fs/promises"; import {LineageStore} from "./dist/src/lineage/store.js"; const r=JSON.parse(await readFile(process.argv[1],"utf8")); await new LineageStore().write(r);' "<recovery-file>"
```

如果进程在注入成功和元数据发布之间退出，或两种保存位置都不可用，可能没有恢复文件。已有记录损坏时应从可信备份恢复，保留原记录以供检查。

## 实现和验证

```text
Codex 原生问答 + 本地来源快照
  → buildVirtualHistory → ContextBlock[]
  → 选择 → 按来源排序 → 校验 → 编译角色消息
  → thread/start → thread/inject_items
  → 写入新来源快照 → codex resume
```

来源数据使用 schema v1。每个 block 的长期身份由原始 thread 和 turn 的 ID 决定，显示的 Q 编号只表示当前列表位置。若宿主将来把已注入消息也投影到界面中，只有消息 ID 和正文都与记录匹配时才去重。部分投影、冲突 ID 或身份无法区分的重复内容会停止创建。

传输、编译和存储分别见 [Codex 适配器](../src/codex/threads.ts)、[分支创建](../src/core/createBranch.ts) 和 [来源存储](../src/lineage/store.ts)。协议类型由 `npm run generate` 调用本机 `codex app-server generate-ts --experimental` 生成。底层注入参数是 JSON，编译器使用生成的 `ResponseItem` 消息类型约束输出。

| 命令 | 验证范围 |
| --- | --- |
| `npm test` | 离线测试，覆盖归一化、选择、顺序、存储和错误处理 |
| `npm run test:integration` | 本机 app-server、读取、创建、注入和跨进程恢复，不调用模型 |
| `npm run test:acceptance` | 真实模型检查保留事实和只在被排除轮次中出现的随机值 |
| `npm run test:acceptance:lineage` | 多代分支、混合选择、来源身份和源会话不变 |

真实验收使用已登录环境和模型配额，默认 `gpt-5.5`，可由 `HISTORYSTAYS_TEST_MODEL` 覆盖为基础测试模型。测试拒绝 Astra，不修改全局模型配置。验收会话保留在本地。多代测试使用独立的临时元数据目录，可从 `artifacts/lineage-acceptance.json` 读取 `metadataRoot` 并设置为 `HISTORYSTAYS_HOME`，再用 `read` 检查。
