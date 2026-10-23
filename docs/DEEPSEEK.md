# DeepSeek Harness — v0.0.4

HistoryStays 是普通 Cordis 插件，在 Harness 左侧栏提供可视化上下文选择面板，并保留 `/historystays` 命令。使用本机 0.2.0-rc.2 官方类型，没有直接读写 session 文件，也不需要启动 Codex。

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

这是官方 bundle 安装方式，包内 `cordis.patch.yml` 注册服务端插件，package manifest 的 `dsh.client` 声明客户端入口。从 0.0.3 升级时，需让插件管理器重新加载 bundle manifest（必要时重新安装本地 bundle），然后刷新或重新打开 DSH 界面。仅重新构建文件不足以让旧 manifest 发现新增面板。

仅启动独立调试窗口不会自动给其他已打开的窗口安装插件。本项目仍为本地开发包，未发布到 npm。peerDependencies 严格对应已验证版本；遇到不兼容提示，应适配并测试对应协议，不能只放宽 semver 范围。

## 可视化入口

在 DSH 桌面版或 Web 版**左侧栏点击 HistoryStays**。侧栏收起时显示分支图标，展开后显示名称。它是全局主面板，不需要当前已有活动聊天；插件管理页用于检查插件是否已加载。

1. 在会话列表按标题或 ID 搜索，点击源会话。
2. 勾选 Q 编号对应的问答；不可用项显示原因并禁用。
3. 展开完整问答，查看 `inherited` / `native` 和原始会话、turn 来源。
4. 点击“仅看已选”检查保留内容。底部按历史顺序显示 Q 编号，点击顺序不会改变 chronology。
5. 点击“创建并打开新会话”。插件先刷新 Harness 会话目录，再打开持久化成功的新会话。
6. 在新会话继续对话后，再从面板读取它，可混选继承和本会话内容，继续创建下一代。

这条图形操作路径不执行聊天命令，因此不需要专门的操作会话，也不向 source 写入命令记录。如果新会话创建成功但自动导航失败，使用“打开新会话”按钮重试导航，不要再次创建。

如果创建时连接中断，面板保留本次请求身份并提供“查询上次创建结果”。它只查询服务端已记录的结果，不会重新执行创建或注入，也不会自动轮询。查询成功后可打开返回的目标会话；明确的持久化错误仍显示目标 ID 供检查。重新读取源会话不会清除这条未确认结果提示。

## 备用斜杠命令

在聊天输入框发送 `/historystays help` 查看命令。此路径仍需单独的操作会话：

1. 在 Harness 新建一个操作会话。不要把它当作待筛选的 source。
2. `/historystays list` 列出 session IDs。
3. `/historystays read <id>` 查看 Q 编号、来源、用户文本预览和不可用原因。
4. `/historystays branch <id> Q1,Q3-Q7,Q9` 创建选择性分支。编号从 Q0 开始，逗号之间不加空格。Q9,Q1 与 Q1,Q9 等价。
5. 在 Harness 历史列表找到返回的 `hsd_...` ID，打开继续对话；必要时刷新列表。
6. 回到操作会话，read 新 ID，选择 inherited/native 混合内容，再创建下一代。

两种入口的预览有效期均为 30 分钟。source 在预览后改变时拒绝写入，要求重新读取。分支命令或面板创建按钮就是明确创建操作，不另加确认轮次。写入结果不明确时报告目标 ID，不自动重试或删除任何会话。

**命令记录边界**：Harness 的 registry 在执行任何斜杠命令前后记录 `command/run` / `command/done`。这些不进入模型历史，但会改变接收命令的日志。HistoryStays 因此要求单独的操作会话；误在源会话执行命令时，Harness 已经记录命令，插件不能撤销。插件自身不向 source append、resume、archive 或 rollback。

## 面板与服务端边界

面板通过 Harness 官方 `slots` 和 sidebar 注册接口加载，复用宿主 React 18、主题和 UI primitives。构建产物 `dist/client.js` 由 Harness 客户端模块加载器载入，无需独立 Web 服务或第二个 React runtime。

浏览器只接收 session 列表、可见消息文本和 provenance DTO。官方认证 Typert Remote bridge 将请求交给服务端 selector；预览 token 由服务端生成，绑定当前 operator peer、源快照 revision 和允许选择的 block IDs。浏览器不能上传任意 history 作为编译输入。

创建时消耗预览并重新校验源快照。同一请求 ID 与同一选择的并发提交共享同一个结果，包括结果不明确的失败；不同请求不能重新使用已消耗的预览。预览缓存有数量上限和过期时间，只保留身份与校验信息，不缓存消息正文。刷新连接或插件后，失效预览需要重新读取。

只读 `result` endpoint 按同一 operator、preview ID 和 request ID 查找已开始的执行，不存在的请求不会被执行。结果查询也受预览有效期限制；过期、缓存被淘汰或服务端重启后可能返回“结果未知”。**查不到结果不代表没有创建，不能据此认定重新创建是安全的。** 此时先刷新 Harness 会话列表检查目标。请求身份只保留在当前面板内存中，整页刷新或关闭面板后应直接从会话列表核对。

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

`npm test` 不调用模型，包含 selector 的 owner/过期/失效选择校验、重复提交、未知写入结果和 RPC 边界。`npm run test:dsh:integration` 启动三个独立 Harness 进程，测试 session listing/read、分支、持久化和重启恢复。验收测试再增加真实 B turns 和 C 问答。具体运行结果记录在 [VALIDATION.md](../VALIDATION.md)。

```powershell
$env:HISTORYSTAYS_DSH_TEST_MODEL = 'deepseek-flash'
# 自动识别本机 deepseek-official / deepseek route；其他 route 可显式指定
# $env:HISTORYSTAYS_DSH_TEST_PROVIDER = 'your-configured-route'
npm run test:dsh:acceptance
```

测试 A 是用官方 Session API 保存的文本 fixture，不消耗模型调用。A → B 保留四个 facts；B 真实新增两条 native turns；B → C 选择 A3/A5/B2。C 应知道 recursive descent、source locations、snapshot plus unit tests，而不知道 ORBIT 和随机 canary。程序同时检查 provenance、模型请求消息、A/B 日志 hash 和第三个进程中的恢复结果。

验收禁用测试 agent 的工具访问，在空临时目录运行，固定 reasoning=off、短输出上限；全进程请求拦截器拒绝非指定 route/model。测试 overlay 禁用自动标题模型，避免附带调用。Astra、reasoner、Pro 不允许作为自动验收模型。结果写到被 git 忽略的 `artifacts/dsh-*`；随机 canary 只在测试 session 和本地测试状态中。测试 sessions 保留，不自动删除。

手工界面检查：在没有活动聊天时打开面板，搜索专用测试会话，按逆序勾选两项，展开内容并切换“仅看已选”，确认预览仍按 chronology 排列。创建后应直接进入新会话；再打开面板读取新会话，确认 inherited 来源未变化。零选择、不可用 turn 和过期/变化的源都不应触发创建。

## 当前限制

- 已按桌面版 dsh 0.2.0-rc.2 的公开接口验证，升级后需要重跑 integration/acceptance；不声明兼容旧 0.1 runtime。
- 仅 conversation text，不是工具、附件或仓库状态的完整克隆。
- 被选中的回答若提到了被排除事实，字面内容仍会保留；不会做语义擦除。
- 模型仍可得到 Harness 的当前系统提示和环境信息。普通使用时的工具/文件权限由 Harness 控制，选择上下文不是数据安全沙箱。
- 未实现 Codex ↔ Harness 迁移、图谱或独立 Web UI。

参考：[官方插件开发](https://deepseek-harness.github.io/deepseek-harness/en/develop/basic/)、[bundle 发布](https://deepseek-harness.github.io/deepseek-harness/en/develop/basic/publish)、[session API](https://deepseek-harness.github.io/deepseek-harness/en/reference/subsystems/session)。线上文档可能领先安装版本，编译与测试以本机官方 package types 为准。
