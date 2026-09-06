# HistoryStays

Context version control for AI coding agents.

> Your conversation is history. Your context is a view.

History stays. Context changes.

```text
Full conversation
Q0 Q1 Q2 Q3 Q4 Q5 Q6 Q7 Q8 Q9

Selected context
   Q1    Q3 Q4 Q5 Q6 Q7    Q9
```

从本机 Codex conversation 中选择历史 turns，把其中的用户文本和最终回答编译为一个新 thread 的 model-visible history。完整 source history 保持不变。

## 为什么需要 selective context

历史记录包含实验、重试、已经放弃的方向。继续工作时，我们有时只需要其中一部分讨论。
选择 Q1、Q3–Q7、Q9，新模型历史就是这些 turns，按原始顺序排列；不会把整段 source transcript、摘要或“忽略其他内容”的指令发给模型。

**Selection controls inclusion, not ordering.**

## 当前能力

- 启动独立的本机 `codex app-server --stdio`，完成 initialize / initialized。
- 分页列出所有 provider、各 source kind 的本地非 archived threads。
- 读取 legacy 和 paginated history，取得完整 items 后归一化。
- CLI checkbox 任意选择可用的 completed turns，Space 勾选，Enter 继续。
- Context Compiler 校验并按原始 chronology 编译用户/assistant 消息。
- `thread/start` 创建新 legacy thread，`thread/inject_items` 注入并持久化原始消息。
- 标准 `codex resume <id>` 继续对话；真实模型 inclusion/exclusion 验收已通过。

## 当前不做

没有 Web UI、图形化 fork、摘要、token 优化、工具执行重放、跨会话 merge、数据库、Git/worktree 绑定、账号或云同步。未来想法统一放在 [ROADMAP.md](ROADMAP.md)。

## Requirements

- Node.js **22.13+**（或 24+）、npm。
- 已安装、已登录的 Codex CLI；使用其现有认证，不需要把凭据交给本项目。
- 已验证版本：**codex-cli 0.146.1**，Windows PowerShell，Node 24.14.1。
- Codex 必须提供实验性 `thread/inject_items`。升级后先重新生成协议并运行测试。
- npm 安装的 Windows Codex shim 自动解析到其 Node 入口；原生二进制可通过 `CODEX_BIN` 指定绝对路径。该变量不接受带参数的 shell 命令或 `.cmd` shim。

HistoryStays 使用用户现有 Codex 环境，产品不绑定某个模型，也不需要 Astra。真实 acceptance 默认使用已验证的 `gpt-5.5`，可通过 `HISTORYSTAYS_TEST_MODEL` 覆盖为适合测试的基础模型；测试拒绝 Astra。开发 Agent 的模型与产品运行模型、测试模型彼此独立。当前 CLI 仍为已验证的 0.146.1；不为测试改动全局模型配置或升级 CLI。

## Installation

```powershell
cd HistoryStays
npm ci
npm run build
```

本地运行无需全局安装。可选 `npm link` 注册 `historystays` 命令。

## Usage

```powershell
# 交互：session → checkbox → selected ranges → 创建确认
npm start

# 只读操作
npm start -- list
npm start -- read <thread-id>

# 直接运行编译结果
node dist/src/cli.js
node dist/src/cli.js --help

# 输出的 resume 命令
codex resume <new-thread-id>
# 本机已验证的模型选择
codex resume <new-thread-id> -m gpt-5.5

# 可选诊断：只打印方法名/请求 ID，不记录 conversation payload
$env:DEBUG = 'historystays:*'
npm start
```

勾选顺序不影响最终排序。不可用的 turns 会禁用并显示原因；零选择不能继续。Ctrl+C 取消交互并关闭本项目启动的 app-server。
若 Codex 询问工作目录，选择 session directory 可保留 source 的 cwd。工具不会复制 source 的模型配置、system/developer instructions 或 repository 状态；新 thread 使用当前 Codex 配置。

## Architecture

```text
Codex app-server JSON-RPC (newline-delimited stdio)
  → readThread (legacy read / paginated turns list, full items, ascending)
  → normalizeTurn → ContextTurn[]
  → checkbox inclusion
  → Context Compiler (filter → chronological sort → validation → messages)
  → thread/start (new ID, persistent legacy history)
  → thread/inject_items (raw Responses items)
  → codex resume
```

`src/core` 提供独立的 normalized representation；CLI 消息选择不接触 Codex item variants。`src/codex` 负责传输和官方协议边界。`generated` 为本机官方生成的协议，未手工修改。
由于 `ThreadInjectItemsParams.items` 的官方类型是 `JsonValue[]`，Compiler 同时用官方 `ResponseItem` 的 message variant 校验输出，避免猜测 schema。

重新生成：`npm run generate`，等价于 `codex app-server generate-ts --experimental --out generated`。
[官方 app-server 文档](https://learn.chatgpt.com/docs/app-server)说明注入项持久化并进入后续模型请求；本项目以本机生成协议和实际运行结果为准。

## Normalization rules

| Codex item | v0.0.1 策略 |
| --- | --- |
| `userMessage.content[type=text]` | 保留原始文本；同一 message 的多个文本片段用换行连接 |
| `agentMessage`, phase=`final_answer` | 保留；多个 answer items 全部保留，维持 item 顺序 |
| `agentMessage`, phase=null/缺失 | 兼容旧模型，视为可见 answer 保留 |
| `agentMessage`, phase=`commentary` | 忽略 |
| reasoning、tool calls/output、plan、hooks、diff、retry、compaction 等 | 忽略，不重放 |
| 用户图片、音频、skill/mention 结构化项 | 忽略；文本中的字面引用仍是原始文本 |
| 空白文本 | 忽略 |

只有 completed 且完整加载的 turns 可选择。缺少可用 user 或 assistant 文本时禁用并解释原因；Compiler 再次校验。若同一 turn 有多个 user/assistant items，维持其相对顺序。归一化不会摘要或改写消息正文。

## Safety / source immutability

Source 只用于 `thread/read` / `thread/turns/list`；不对它 resume、inject、rollback、archive、删除或写入。
`thread/list` 使用 `useStateDbOnly: true` 避免触发 scan-and-repair。项目没有 JSONL parser，更没有直接修改 rollout/session 文件的代码。
Compiler 在创建新 thread 前完成验证；注入仅发送到刚创建且与 source 不同的 ID。

如果注入失败，显示新 thread ID，说明可能为空或部分成功；不自动重试写入，也不删除它。超时意味着结果可能未知。所有错误默认给出简洁提示；debug 模式可显示调用栈，但不打印完整 RPC 消息。

## Tests / acceptance

```powershell
npm run build
npm test
npm run test:integration
npm run test:acceptance
```

- Unit：归一化、过滤、排序、编译、真实 Inquirer keyboard checkbox、RPC 乱序/错误/超时/退出/坏协议、分页、注入失败安全边界。
- Integration：真实 app-server 启动、列出已有 threads、只读已有 history；创建专用 fixture threads、注入、关闭进程并在新进程 resume。**不调用模型**，所以不声称证明模型看到的内容。
- Acceptance：调用真实模型创建 10 个 source turns，读取并选择 Q1、Q3–Q7、Q9，新建并注入；关闭进程后 resume，执行 inclusion/exclusion 两个问题。默认 `gpt-5.5`；通过 `HISTORYSTAYS_TEST_MODEL` 可指定测试模型。会使用现有 Codex 配额并保留测试 threads，不删除 sessions。

Exclusion 使用每次随机生成的 `BANANA-<96-bit random>` canary，而非固定答案。它只写入被排除的 Q2；注入前检查所有选中消息没有泄漏该 canary。验收在独立空临时 cwd 中运行，禁用 memories、禁止工具，并在模型尝试工具调用时使测试失败。然后检查完整 inclusion、模型明确表示不知道 secret，以及 source turns 完全不变。报告写入 gitignored `artifacts/acceptance.json`，不记录 canary 值。

本机运行记录见 [VALIDATION.md](VALIDATION.md)。模型行为验收不是对每次随机生成的数学保证；编译器结构测试同时保证 excluded turns 不会发给注入接口。

手工验收：先运行 acceptance，使用其输出的新 ID 执行 `codex resume <id> -m gpt-5.5`，再询问 parser 设计和 temporary debug secret。应知道上述 7 项事实，不知道 secret。

## Current limitations

- **注入的是 model-visible history，不创建对应的 UI turn events。** 本机 API 的 read/resume transcript 可能不显示注入的原始 messages，但真实模型在跨进程 resume 后能使用它们。后续新对话正常显示。再次从这种 thread 选择 turns 时，只能选择官方 turns API 返回的部分；v0.0.1 不修补展示历史。
- Source 当前在运行时只允许选择已经完成的 turns；读取是一个 snapshot，后续新增 turns 不会自动加入。
- Archived threads 不在默认列表；只读 state DB 列表也不会修复缺失索引。
- 纯文本 conversation-level 复制，非 lossless session cloning。选中回答若重复了未选 turn 的事实，仍会保留这些字面内容；不做语义去重或依赖分析。
- Selective history 不隔离当前配置、系统指令、用户 memories 或模型以后自行读取的文件。排除的含义是“不注入这些 turns”，不是数据擦除或安全隔离。
- 实验性 API 可能改变；不自动 downgrade，也不回退到直接读写 JSONL。
- 目前不做 token estimation 或自动 compaction；超出模型窗口的大选集可能无法继续使用。

## Roadmap

v0.0.1 只验证 immutable history + user-controlled context view。所有后续能力见 [ROADMAP.md](ROADMAP.md)。
