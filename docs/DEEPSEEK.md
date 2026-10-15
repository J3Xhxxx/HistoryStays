# DeepSeek Harness — v0.0.3

HistoryStays 是普通 Cordis 插件，通过 Harness 的 human-command registry 提供 `/historystays`。使用本机 0.2.0-rc.2 官方类型，没有直接读写 session 文件，也不需要启动 Codex。

## 启动与安装

源码 checkout：`npm ci` 后运行 `npm run dsh:web`。这是临时 overlay，关闭进程后该 overlay 不会成为 profile 的持久配置。Windows 优先使用桌面安装自带的官方 CLI 启动方式；其他平台使用 PATH 中的 dsh。脚本先检查版本，拒绝误用旧 CLI。非标准桌面安装可设置 `HISTORYSTAYS_DSH_DESKTOP_EXE`；独立 CLI 可设置 `DSH_BIN` 为其 `lib/bin.js` 或原生可执行文件，不能包含 shell 参数。

默认从官方 web 模板创建独立 `historystays-dev` profile，沿用 Harness 的用户级 provider/credentials 服务。也可在 PowerShell 显式选择非 desktop profile：

```powershell
$env:HISTORYSTAYS_DSH_PROFILE = 'historystays-dev'
npm run dsh:web
```

长期加载到现有 GUI 使用的 profile（先 `npm run build`，将路径替换为实际 checkout）：

```powershell
dsh plugin --profile desktop add /absolute/path/to/HistoryStays
```

先确认这条 `dsh` 来自桌面版配套 CLI、`dsh --version` 为 `0.2.0-rc.2`。全局 npm CLI 可能是另一个版本。本机已使用桌面版配套 CLI 完成安装；原有全局 0.1 CLI 未升级。`0.2` 明确禁止通过 CLI boot desktop profile，独立调试应使用 `historystays-dev`。

这是官方 bundle 安装方式，包内 `cordis.patch.yml` 注册插件。安装后重新打开该 profile 的界面或刷新插件状态。仅启动独立调试窗口不会自动给其他已打开的窗口安装插件。本项目仍为本地开发包，未发布到 npm。peerDependencies 严格对应已验证版本；遇到不兼容提示，应适配并测试对应协议，不能只放宽 semver 范围。

## 交互

入口就是 DSH 桌面版的聊天输入框：新建一个操作会话，输入并发送 `/historystays help`。命令结果会显示在聊天区域。目前没有名为 HistoryStays 的侧栏按钮、独立页面或 checkbox 图形面板；插件管理页仅用于检查插件是否加载。

1. 在 Harness 新建一个操作会话。不要把它当作待筛选的 source。
2. `/historystays list` 列出 session IDs。
3. `/historystays read <id>` 查看 Q 编号、来源、用户文本预览和不可用原因。
4. `/historystays branch <id> Q1,Q3-Q7,Q9` 创建选择性分支。编号从 Q0 开始，逗号之间不加空格。Q9,Q1 与 Q1,Q9 等价。
5. 在 Harness 历史列表找到返回的 `hsd_...` ID，打开继续对话；必要时刷新列表。
6. 回到操作会话，read 新 ID，选择 inherited/native 混合内容，再创建下一代。

预览有效期 30 分钟。source 在预览后改变时拒绝写入，要求重新读取。分支命令本身就是明确创建操作，不另加确认轮次。写入结果不明确时报告目标 ID，不自动重试或删除任何会话。

**命令记录边界**：Harness 的 registry 在执行任何斜杠命令前后记录 `command/run` / `command/done`。这些不进入模型历史，但会改变接收命令的日志。HistoryStays 因此要求单独的操作会话；误在源会话执行命令时，Harness 已经记录命令，插件不能撤销。插件自身不向 source append、resume、archive 或 rollback。

## 归一化与 lineage

| Harness 数据 | 策略 |
| --- | --- |
| completed turn 中 `user/message`，source.kind=user、surfaceOp=append | 保留文本块和相对顺序 |
| `assistant/message`，surfaceOp=append | 保留所有非空可见 text 块，包括一个 turn 的多条回答；保留 provider/model 来源 |
| reasoning、chunks、tool calls/results、插件注入的 user context、model-only replacements、请求配置、系统提示 | 不编译 |
| 图片、附件与非文本块 | 忽略；不复制文件资源 |
| aborted/error/interrupted/incomplete turn、缺少 user 或 assistant | 不允许选择 |

编译器为新 session 生成有效的 completed turn/step boundaries、文本消息和明确的 `surfaceOp: append`。按 0.2 协议创建空的 system head（不投影为模型消息，resume 时由当前系统提示替换），assistant settlement 的 `stream: []` 表示未重放原始流。通过官方 Session 校验后调用 `sessionPersistence.create`，取得独占 write handle，再 `append → flush → close`。只有 flush 成功才确认持久化，失败仍释放 ownership 并报告目标 ID。只复制所选文本，不复制历史工具权限、provider replay state 或 reasoning。工作目录沿用 source；缺失时用 Harness 启动目录。

Lineage schema v1 复用 HistoryStays 的校验和与 origin 模型，以 `historystays/lineage` 信息事件和文本 seed 一起保存。该事件 `ignorable: true`、没有 surface marker，因此不进入 `deriveMessages()`；即使不加载插件，Harness 仍能恢复和继续该 session。选择性复制不是 Harness 原生完整前缀 fork，因此不错误设置 `isSeeded` / `parentSession`；来源由 HistoryStays 自己记录。

重建时按完整 seed 前缀匹配精确 message IDs 和内容 hash，每个 inherited block 只出现一次，再追加 native turns。修改、缺失、重复或不匹配的 lineage 会拒绝分支，不按文字相同静默去重。snapshot 自包含，不递归读取原始祖先。不能把校验和当作签名：只信任自己的本地 session 存储和备份。

## 验证

`npm test` 不调用模型。`npm run test:dsh:integration` 启动三个独立 Harness 进程，测试真实命令注册、session listing/read、分支、持久化和重启恢复。验收测试再增加真实 B turns 和 C 问答。

```powershell
$env:HISTORYSTAYS_DSH_TEST_MODEL = 'deepseek-flash'
# 自动识别本机 deepseek-official / deepseek route；其他 route 可显式指定
# $env:HISTORYSTAYS_DSH_TEST_PROVIDER = 'your-configured-route'
npm run test:dsh:acceptance
```

测试 A 是用官方 Session API 保存的文本 fixture，不消耗模型调用。A → B 保留四个 facts；B 真实新增两条 native turns；B → C 选择 A3/A5/B2。C 应知道 recursive descent、source locations、snapshot plus unit tests，而不知道 ORBIT 和随机 canary。程序同时检查 provenance、模型请求消息、A/B 日志 hash 和第三个进程中的恢复结果。

验收禁用测试 agent 的工具访问，在空临时目录运行，固定 reasoning=off、短输出上限；全进程请求拦截器拒绝非指定 route/model。测试 overlay 禁用自动标题模型，避免附带调用。Astra、reasoner、Pro 不允许作为自动验收模型。结果写到被 git 忽略的 `artifacts/dsh-*`；随机 canary 只在测试 session 和本地测试状态中。测试 sessions 保留，不自动删除。

## 当前限制

- 当前选择界面是 Harness 原生命令加 Q 范围，尚无 Harness checkbox 面板；Codex CLI checkbox 保留。
- 已按桌面版 dsh 0.2.0-rc.2 的公开接口验证，升级后需要重跑 integration/acceptance；不声明兼容旧 0.1 runtime。
- 仅 conversation text，不是工具、附件或仓库状态的完整克隆。
- 被选中的回答若提到了被排除事实，字面内容仍会保留；不会做语义擦除。
- 模型仍可得到 Harness 的当前系统提示和环境信息。普通使用时的工具/文件权限由 Harness 控制，选择上下文不是数据安全沙箱。
- 未实现 Codex ↔ Harness 迁移、图谱或独立 Web UI。

参考：[官方插件开发](https://deepseek-harness.github.io/deepseek-harness/en/develop/basic/)、[bundle 发布](https://deepseek-harness.github.io/deepseek-harness/en/develop/basic/publish)、[session API](https://deepseek-harness.github.io/deepseek-harness/en/reference/subsystems/session)。线上文档可能领先安装版本，编译与测试以本机官方 package types 为准。
