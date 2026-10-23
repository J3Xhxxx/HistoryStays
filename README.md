# HistoryStays

Context version control for AI coding agents.

> Your conversation is history. Your context is a view.

History stays. Context changes.

当前开发版本：**v0.0.4 — DeepSeek Harness 可视化上下文选择**。保留 Codex adapter；本轮优先在 Harness 中使用和验证。稳定技术验证版本保存在 Git tag `v0.0.1`。

```text
Full conversation
Q0 Q1 Q2 Q3 Q4 Q5 Q6 Q7 Q8 Q9

Selected context
   Q1    Q3 Q4 Q5 Q6 Q7    Q9
```

从本机 conversation 中选择历史 turns，把其中的用户文本和可见回答编译为一个新 session 的 model-visible history。完整 source history 保持不变。目前支持 DeepSeek Harness 和 Codex，二者使用各自的官方接口，不支持跨 provider 搬运会话。

## 先试用 DeepSeek Harness

需要 Node 22.13+、npm 和已配置 API 的 **dsh 0.2.0-rc.2**。不需要 Codex，也不需要 Astra。

```powershell
npm ci
npm run dsh:web
```

脚本优先使用 Windows 桌面安装自带的同版本 runtime，在独立的 `historystays-dev` profile 临时加载插件并启动 Harness 自带的 Web 界面，打印本机地址。可通过 `HISTORYSTAYS_DSH_PROFILE` 指定其他非 desktop profile。`0.2` 的 desktop profile 专供 Electron 使用，不能由 CLI 启动；测试不修改模型或 API 配置。桌面插件安装方式见 [Harness 使用说明](docs/DEEPSEEK.md)。

在 Harness 左侧栏点击 **HistoryStays**。侧栏收起时显示分支图标，展开侧栏可看到名称；不需要先打开聊天。

1. 搜索并选择源会话。
2. 勾选要保留的问答；展开完整内容，查看 `inherited` / `native` 和原始来源。
3. 用“仅看已选”检查内容，底部始终按历史顺序显示选择结果。
4. 点击“创建并打开新会话”，在新会话中继续工作；它也可以再次作为源，形成 A → B → C。

图形面板通过 Harness 的官方认证连接操作，无需单独的操作会话，也不会把选择操作记入源对话。预览有效期为 30 分钟；源内容变化后必须重新读取。同一次创建请求的重复提交不会重复注入。

保留斜杠命令作为备用入口；使用它时仍需在**单独新建的操作会话**中输入：

```text
/historystays help
/historystays list
/historystays read <源-session-id>
/historystays branch <源-session-id> Q1,Q3-Q7,Q9
```

Harness 会记录斜杠命令的执行，因此不要在源会话中运行这些命令；插件拒绝将接收命令的会话作为源。图形面板不经过该命令记录路径。

```powershell
npm test                         # 离线单元测试，包含两种 adapter
npm run test:dsh:integration       # 真实 Harness，跨三个进程；无模型调用
npm run test:dsh:acceptance        # 真实 DeepSeek Flash；约 5 次短调用
```

Harness 验收默认 `deepseek-flash`、reasoning `off`；使用 `HISTORYSTAYS_DSH_TEST_MODEL` / `HISTORYSTAYS_DSH_TEST_PROVIDER` 覆盖。拒绝 Astra、reasoner 和 Pro 路线，所有真实请求都经过模型白名单检查。与 Codex 的 `HISTORYSTAYS_TEST_MODEL=gpt-5.5` 独立，均不修改全局模型设置。

```text
Harness native event history + log-only HistoryStays lineage
  → ContextBlock[] (inherited + native)
  → native HistoryStays panel → authenticated Typert RPC
  → server-issued preview → selection → chronological validation
  → Harness Context Compiler
  → new persistent session (selected text + lineage event)
  → refresh session directory → open / continue / branch again
```

`src/client` 使用 Harness 的原生布局、组件和宿主 React 18，在全局主面板展示选择器。`src/dsh` 使用官方 `sessionQuery`、`Session` 和 `sessionPersistence`。Lineage 是新 session 中的 `ignorable` 非模型事件，包含版本、校验和、origin 和 message-ID mapping；无需单独侧车文件。Harness 原生 seed 会出现在会话历史中，因此通过 ID 和内容校验复用一次，避免重复。以下章节保留 Codex adapter 的详细行为；Harness 的具体归一化、存储与限制见 [说明](docs/DEEPSEEK.md)。

## 为什么需要 selective context

历史记录包含实验、重试、已经放弃的方向。继续工作时，我们有时只需要其中一部分讨论。
选择 Q1、Q3–Q7、Q9，新模型历史就是这些 turns，按原始顺序排列；不会把整段 source transcript、摘要或“忽略其他内容”的指令发给模型。

**Selection controls inclusion, not ordering.**

## Codex adapter 能力

- 启动独立的本机 `codex app-server --stdio`，完成 initialize / initialized。
- 分页列出所有 provider、各 source kind 的本地非 archived threads。
- 读取 legacy 和 paginated history，取得完整 items 后归一化。
- CLI checkbox 任意选择可用的 completed turns，Space 勾选，Enter 继续。
- Context Compiler 校验并按原始 chronology 编译用户/assistant 消息。
- `thread/start` 创建新 legacy thread，`thread/inject_items` 注入并持久化原始消息。
- 标准 `codex resume <id>` 继续对话；真实模型 inclusion/exclusion 验收已通过。
- **Context Lineage**：B 可以再次成为 source，重建 inherited A blocks + native B turns，任意混选后创建 C，保留原始 provenance。

## 当前不做

没有会话图谱、摘要、token 优化、工具执行重放、跨会话 merge、数据库、Git/worktree 绑定、账号或云同步。可视化选择器嵌入 Harness，不单独部署 Web 应用。未来想法统一放在 [ROADMAP.md](ROADMAP.md)。

## Codex adapter requirements

- Node.js **22.13+**（或 24+）、npm。
- 已安装、已登录的 Codex CLI；使用其现有认证，不需要把凭据交给本项目。
- 已验证版本：**codex-cli 0.146.1**，Windows PowerShell，Node 24.14.1。
- Codex 必须提供实验性 `thread/inject_items`。升级后先重新生成协议并运行测试。
- npm 安装的 Windows Codex shim 自动解析到其 Node 入口；原生二进制可通过 `CODEX_BIN` 指定绝对路径。该变量不接受带参数的 shell 命令或 `.cmd` shim。

HistoryStays 使用用户现有 Codex 环境，产品不绑定某个模型，也不需要 Astra。真实 acceptance 默认使用已验证的 `gpt-5.5`，可通过 `HISTORYSTAYS_TEST_MODEL` 覆盖为适合测试的基础模型；测试拒绝 Astra。开发 Agent 的模型与产品运行模型、测试模型彼此独立。当前 CLI 仍为已验证的 0.146.1；不为测试改动全局模型配置或升级 CLI。

## Codex CLI installation

```powershell
cd HistoryStays
npm ci
npm run build
```

本地运行无需全局安装。可选 `npm link` 注册 `historystays` 命令。

## Codex CLI usage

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

v0.0.2 的 `read` 和 checkbox 都使用 Virtual History。每个 block 显示 virtual Q 编号、origin thread 短 ID / 原始 Q 编号、`inherited` 或 `native`。`read` 额外显示完整 origin thread/turn ID。勾选摘要中的 Q 编号代表当前 Virtual History 的位置，不会改变 origin。

例如 A → B 时选 A1、A3、A5，随后在 B 新增 B1、B2，B 的 Virtual History 为 A1、A3、A5、B1、B2；再选 A3、A5、B2 就创建只注入这三个 blocks 的 C。

## Codex architecture

```text
Codex native history + HistoryStays lineage metadata
  → buildVirtualHistory
  → ContextBlock[] (inherited first, then native)
  → checkbox selection
  → Context Compiler (filter → chronological sort → validation → messages)
  → thread/start → thread/inject_items (new persistent thread)
  → atomic LineageRecord publication
  → codex resume → new native turns → repeat
```

`src/core` 提供 ContextTurn / ContextBlock、compiler、virtual history 和 branch workflow；CLI 消息选择不接触 Codex item variants。`src/codex` 负责传输和官方协议边界；`src/lineage` 负责版本化 JSON snapshots。`generated` 为本机官方生成的协议，未手工修改。
由于 `ThreadInjectItemsParams.items` 的官方类型是 `JsonValue[]`，Compiler 同时用官方 `ResponseItem` 的 message variant 校验输出，避免猜测 schema。

重新生成：`npm run generate`，等价于 `codex app-server generate-ts --experimental --out generated`。
[官方 app-server 文档](https://learn.chatgpt.com/docs/app-server)说明注入项持久化并进入后续模型请求；本项目以本机生成协议和实际运行结果为准。

## Codex normalization rules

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

## Codex safety / source immutability

Source 只用于 `thread/read` / `thread/turns/list`；不对它 resume、inject、rollback、archive、删除或写入。
`thread/list` 使用 `useStateDbOnly: true` 避免触发 scan-and-repair。项目没有 JSONL parser，更没有直接修改 rollout/session 文件的代码。
Compiler 在创建新 thread 前完成验证；注入仅发送到刚创建且与 source 不同的 ID。

如果注入失败，显示新 thread ID，说明可能为空或部分成功；不自动重试写入，也不删除它。超时意味着结果可能未知。所有错误默认给出简洁提示；debug 模式可显示调用栈，但不打印完整 RPC 消息。

## Codex Context Lineage storage

默认路径通过 Node `os.homedir()` 得到：`~/.historystays/lineage/`，Windows 对应当前用户 home，不硬编码用户名。可设置 `HISTORYSTAYS_HOME` 改变应用数据根目录。每个 target 一份 JSON，文件名为 target ID 的 SHA-256，原始 ID 绝不直接用作路径。

Schema v1 包含：`targetThreadId`、`sourceThreadId`（本次 selection source）、`createdAt`、`compilerVersion`、有序 `selectedBlocks`、`recordHash`。每个 block 包含稳定 origin identity、`originThreadId`、`originTurnId`、`originIndex`、`selectedFromChronology`、原始 user/assistant `messages`、content checksum，以及本次注入的 message IDs。

这是选中内容的自包含快照，不是指向可能消失的 A 的脆弱引用。A/A3 经 B → C 仍然是 origin A/A3，C record 的 source 则为 B。无需递归访问祖先，也不把 lineage/provenance 文本注入模型。消息和 provenance 存在本地明文文件中；POSIX 文件权限为 0600、目录 0700，Windows 使用当前用户目录的 ACL。请保护和备份整个数据目录。

写入发生在注入确认成功之后：同目录独占 temp file → flush/fsync → atomic hard-link publication（不覆盖已有文件）→ 清理本操作的 temp file。该方式在本机 NTFS 上已验证；不支持 hard link 的文件系统会明确失败，不会退化成可能覆盖旧记录的写入。schema、ID、chronology、消息及整体 checksums 都在读取时校验。校验失败立即停止，不触碰 Codex history。

如果 Codex 注入成功但 metadata 写入失败，CLI 会明确区分这两个结果，并尝试把恢复快照写到系统临时目录，打印路径。不要重新创建/注入。修复数据目录权限/空间后，可从项目根目录运行以下**只导入 metadata** 的命令（将占位符替换为错误报告的恢复文件）：

```sh
npm start -- recover "<recovery-file>"
# 已 npm link 时，也可使用：
historystays recover "<recovery-file>"
```

它会验证快照并恢复到当前 `HISTORYSTAYS_HOME`（未设置时使用默认目录）。命令不启动 Codex、不消耗模型配额，也不重新注入消息。同一快照重复或并发恢复可安全执行；已存在的完全相同记录会返回成功，不同或损坏的记录一律拒绝覆盖。仅使用可信的 HistoryStays 恢复快照：该命令不通过 Codex 验证历史注入是否发生。对于损坏的既有记录，请停止 branching，从可信备份恢复，不要删除文件来绕过校验。恢复快照仍在内存且两个存储位置都失败时，会清楚报告无法自动恢复。进程若在注入与 metadata 发布之间崩溃，也可能留下没有 lineage 的 target；不能将其当成已经完成的分支操作。

## Codex identity / deduplication contract

- Block ID = SHA-256(origin thread ID + origin turn ID)，同一个 origin 跨代不变。chronology 每次重建为 inherited 顺序 + native 顺序，互不混淆。
- 本机 0.146.1 不把 injected items 显示为 UI turns。HistoryStays 给每条注入消息设置唯一 `msg_...` ID 并持久化 mapping。
- 如果后续 API 暴露这些消息，只有 ID **及消息内容** 都匹配才能去掉 native 投影；完整 inherited snapshots 仍保留一次。
- 如果 API 改写 IDs、只暴露部分注入内容，或 native 消息恰好重复了一段 inherited 对话，无法可靠区分时 **fail closed**。不会按文本静默删除真正的 native turn；同一对话的不同 native turn IDs 在无 lineage 时仍保留。
- 检查覆盖分组、跨 UI turns 拆分、重复 native ID 和冲突内容；未来不兼容的 API 投影需要适配后再继续，不假装支持未知 identity 规则。

## Codex tests / acceptance

```powershell
npm run build
npm test
npm run test:integration
npm run test:acceptance
npm run test:acceptance:lineage
```

- Unit：归一化、过滤、排序、编译、真实 Inquirer keyboard checkbox、RPC 乱序/错误/超时/退出/坏协议、分页、注入失败安全边界。
- Integration：真实 app-server 启动、列出已有 threads、只读已有 history；创建专用 fixture threads、注入、关闭进程并在新进程 resume。**不调用模型**，所以不声称证明模型看到的内容。
- Acceptance：调用真实模型创建 10 个 source turns，读取并选择 Q1、Q3–Q7、Q9，新建并注入；关闭进程后 resume，执行 inclusion/exclusion 两个问题。默认 `gpt-5.5`；通过 `HISTORYSTAYS_TEST_MODEL` 可指定测试模型。会使用现有 Codex 配额并保留测试 threads，不删除 sessions。
- Lineage acceptance：真实模型创建 A 的 6 个 turns，A → B 选择 A1/A3/A4/A5；在 B resume 后生成 2 个真实 native turns；跨进程读取 B 的 4 inherited + 2 native blocks，再混选 A3/A5/B2 创建 C。检查 C 的三项 facts、排除的 ORBIT/canary、持久化 provenance、A/B turns 不变。metadata 放在独立临时目录，位置保存在 gitignored `artifacts/lineage-acceptance.json` 中；测试后使用 CLI 查看时需设置该报告里的 `metadataRoot` 为 `HISTORYSTAYS_HOME`。

Exclusion 使用每次随机生成的 `BANANA-<96-bit random>` canary，而非固定答案。它只写入被排除的 Q2；注入前检查所有选中消息没有泄漏该 canary。验收在独立空临时 cwd 中运行，禁用 memories、禁止工具，并在模型尝试工具调用时使测试失败。然后检查完整 inclusion、模型明确表示不知道 secret，以及 source turns 完全不变。报告写入 gitignored `artifacts/acceptance.json`，不记录 canary 值。

本机运行记录见 [VALIDATION.md](VALIDATION.md)。模型行为验收不是对每次随机生成的数学保证；编译器结构测试同时保证 excluded turns 不会发给注入接口。

手工验收：先运行 acceptance，使用其输出的新 ID 执行 `codex resume <id> -m gpt-5.5`，再询问 parser 设计和 temporary debug secret。应知道上述 7 项事实，不知道 secret。

## Codex current limitations

- **注入的是 model-visible history，不伪造 Codex UI turn events。** v0.0.2 利用自有 lineage 补全 HistoryStays 的 Virtual History，Codex TUI 本身仍不一定显示 inherited messages。v0.0.1 创建的旧 thread 没有 lineage，不能自动恢复当时的选择；没有 metadata 的 thread 仅能显示 native turns。丢失 metadata 也有同样限制，因此应备份它。
- Source 当前在运行时只允许选择已经完成的 turns；读取是一个 snapshot，后续新增 turns 不会自动加入。
- Archived threads 不在默认列表；只读 state DB 列表也不会修复缺失索引。
- 纯文本 conversation-level 复制，非 lossless session cloning。选中回答若重复了未选 turn 的事实，仍会保留这些字面内容；不做语义去重或依赖分析。
- Selective history 不隔离当前配置、系统指令、用户 memories 或模型以后自行读取的文件。排除的含义是“不注入这些 turns”，不是数据擦除或安全隔离。
- 实验性 API 可能改变；不自动 downgrade，也不回退到直接读写 JSONL。
- 目前不做 token estimation 或自动 compaction；超出模型窗口的大选集可能无法继续使用。

## Roadmap

v0.0.1 验证 selective history，v0.0.2 增加 Context Lineage 及 metadata 恢复，v0.0.3 接入 DeepSeek Harness 原生命令，v0.0.4 增加原生可视化选择面板。所有后续能力见 [ROADMAP.md](ROADMAP.md)。本项目采用 [MIT License](LICENSE)。
