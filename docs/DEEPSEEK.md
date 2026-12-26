# DeepSeek Harness · v0.0.5 上下文编排

HistoryStays 从 DSH 会话抽取问答，把排好的内容编译成一个可继续使用的新会话。使用本机 0.2.0-rc.2 官方类型和 Cordis 插件接口。操作不需要 Codex，也不直接读写会话文件。

## 先用示例练习

在项目根目录运行 `npm ci` 和 `npm run dsh:demo`，打开终端打印的本机地址。首次启动如提示配置 API Key，选择“稍后配置”。每次演示都在 `artifacts/dsh-demo-*/home` 下使用独立的 DSH 数据目录，生成五份中文示例，阻止模型调用。演示可以创建和打开新会话，继续和模型聊天请使用日常 DSH 环境。

1. 从“会话素材”把“多端同步 · 接口约定”整段拖到编排区，得到一组 3 轮问答。
2. 打开“发布前的验收清单”，加入 Q3。点“切换会话”，选“离线阅读器 · 产品决策”。
3. 把 Q0 拖到第一位。点击 Q2 的“摘取”，在回答中选中“使用本地 IndexedDB。”，点“只保留选中部分”，再点“加入编排”。将它拖到第二位。
4. 此时应有 4 块、6 轮、3 个来源。“预览并创建”会把中间的整组展开成 3 轮，共 12 条消息。可以改标题、选择工作区，然后创建并打开。
5. 重新进入 HistoryStays，点击“新建编排”，再读取刚才的会话。应有 6 轮继承内容，第二轮只保留截取的回答，仍可追溯到原始 Q2。

还可以打开“长对话 · 设备回归记录”，搜索“段落 42”直达 Q70，练习选择中文、emoji 和代码。最后一轮故意不含问答文本，应当禁用。

## 启动与安装

想使用本机历史时，在源码目录运行 `npm ci` 和 `npm run dsh:web`。脚本用临时 overlay 启动 Harness，关闭进程后不写入持久插件配置。Windows 优先使用桌面安装自带的官方 CLI，其他平台使用 PATH 中的 dsh。脚本先检查版本。非标准桌面安装可设置 `HISTORYSTAYS_DSH_DESKTOP_EXE`，独立 CLI 可设置 `DSH_BIN` 为其 `lib/bin.js` 或原生可执行文件，不能包含 shell 参数。

默认从官方 web 模板创建独立 `historystays-dev` profile，沿用 Harness 的用户级 provider/credentials 服务。也可在 PowerShell 显式选择非 desktop profile：

```powershell
$env:HISTORYSTAYS_DSH_PROFILE = 'historystays-dev'
npm run dsh:web
```

Windows 默认安装位置可直接使用桌面版的配套 CLI。在项目根目录执行

```powershell
npm run build
$hsDsh = Join-Path $env:LOCALAPPDATA 'Programs/DeepSeek Harness/resources/runtime/cli/bin/dsh.cmd'
& $hsDsh --version
& $hsDsh plugin --profile desktop add (Get-Location).Path
```

先确认这条 `dsh` 来自桌面版配套 CLI、`dsh --version` 为 `0.2.0-rc.2`。全局 npm CLI 可能是另一个版本。本机已使用桌面版配套 CLI 完成安装；原有全局 0.1 CLI 未升级。`0.2` 明确禁止通过 CLI boot desktop profile，独立调试应使用 `historystays-dev`。

这是官方 bundle 安装方式，包内 `cordis.patch.yml` 注册服务端插件，package manifest 的 `dsh.client` 声明客户端入口。从 0.0.3 升级时，需让插件管理器重新加载 bundle manifest（必要时重新安装本地 bundle），然后刷新或重新打开 DSH 界面。仅重新构建文件不足以让旧 manifest 发现新增面板。

仅启动独立调试窗口不会自动给其他已打开的窗口安装插件。本项目仍为本地开发包，未发布到 npm。peerDependencies 严格对应已验证版本；遇到不兼容提示，应适配并测试对应协议，不能只放宽 semver 范围。

## 可视化入口

在 DSH 桌面版或 Web 版**左侧栏点击 HistoryStays**。侧栏收起时显示分支图标。也可以在侧栏某条会话的 **… → 用 HistoryStays 编排** 里直接打开这条会话。面板默认进入“自由编排”，窄窗口用“素材”和“编排”两个按钮切换。

| 操作 | 使用方式 |
| --- | --- |
| 找到素材 | 搜索会话标题或 ID，再搜索本会话的提问、回答或 Q 编号。测试会话默认隐藏，可勾选显示，搜索时也会纳入。 |
| 加入整段 | 直接拖动会话，或打开后点“整段加入”。只取可用的已完成问答。搜索问答后批量按钮只加入匹配项。 |
| 加入部分 | 用“加入”或拖动问答左侧的六点手柄。批量勾选后再点“合为一组”或“逐轮加入”。勾选本身不加入编排。 |
| 细选原文 | 在“摘取”窗口框选，再点“只保留选中部分”。支持单独排除多条回答中的某条。每条消息在单个积木内可取一段。要保留两段，可复制积木再分别截取。至少保留一条提问、一条回答，提问在前。 |
| 调整顺序 | 拖动积木手柄或使用上移、下移。聚焦积木后，Alt + ↑ / ↓ 移动一位，Alt + Home / End 移到开头或末尾。整组可以移动、复制、拆分。 |
| 长列表 | 超过 4 块时可点“移到…”输入目标位置。每页显示 50 块，预览每页 50 轮。复制和创建始终使用完整编排。 |
| 检查与撤销 | 点击积木摘要阅读完整保留内容，点击来源标签定位到原问答。Ctrl + Z 撤销，Ctrl + Shift + Z 或 Ctrl + Y 重做，最多保留 50 步。移除和清空只改变当前编排。 |
| 复用 | “我的方案”保存、载入、追加或移除本地方案。重复引用会有提示，编译时保留所有明确加入的副本。 |
| 创建 | “预览并创建”逐条展示实际保留的问答，可复制文本、指定标题、选择工作区与代理预设。默认沿用第一个加入且仍在编排中的来源。拖动不会切换工作区。确认后 DSH 打开新会话。 |

只需要从一个会话勾选几轮时，选择“按原顺序”。勾选顺序不改变结果，这个模式和斜杠命令维持原有行为。

## 草稿、方案和新会话

- 自由编排自动把当前草稿的引用、标题和创建回执身份保存在当前窗口的 `sessionStorage`。同一窗口刷新、切换聊天再回来可恢复。关闭窗口前请把需要长期保留的编排存进“我的方案”。
- 命名方案保存在当前客户端的 `localStorage`，只含方案名、时间、问答 ID、内容指纹、顺序、分组、摘取位置及工作区来源 ID。不会另存会话正文、凭据或服务器预览令牌。它依赖原会话，载入时会校验每块来源。原文或位置变化、来源缺失会阻止创建，需移除或从素材区重新加入受影响的积木。
- Web 存储按来源地址隔离，换端口、浏览器、客户端或清除本地数据后，之前的方案可能不可见。演示每次使用新的数据目录与端口。桌面版适合长期使用本地方案。
- 创建成功的 DSH 会话有独立的消息和来源记录。以后可直接打开、继续聊天或再次编排，不依赖草稿或最初的来源仍然可用。回到面板可选择“继续编辑”或“新建编排”。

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

客户端接收会话列表、可见消息文本、来源、工作目录和代理预设。官方认证 Typert Remote 将请求交给插件服务端。预览凭据绑定 operator、来源快照和可用的问答 ID。自由编排仅提交有序引用、原文范围、工作区来源和可选标题。服务端重读每个来源并验证快照，再从原文提取正文。客户端无法上传替换后的历史消息。

创建时消耗预览并重新校验源快照。同一请求 ID 与同一选择的并发提交共享同一个结果，包括结果不明确的失败；不同请求不能重新使用已消耗的预览。预览缓存有数量上限和过期时间，只保留身份与校验信息，不缓存消息正文。刷新连接或插件后，失效预览需要重新读取。

只读 `result` 按同一 operator、preview ID 和 request ID 查找已开始的执行。过期、缓存被淘汰或服务端重启后可能返回“结果未知”。**查不到结果不代表没有创建。** 此时先刷新 Harness 会话列表检查目标。“自由编排”会在写入前保存查询所需的编号。“按原顺序”只在面板内存中保留回执身份。

## 归一化与 lineage

| Harness 数据 | 策略 |
| --- | --- |
| completed turn 中 `user/message`，source.kind=user、surfaceOp=append | 保留文本块和相对顺序 |
| `assistant/message`，surfaceOp=append | 保留所有非空可见 text 块，包括一个 turn 的多条回答；保留 provider/model 来源 |
| reasoning、chunks、tool calls/results、插件注入的 user context、model-only replacements、请求配置、系统提示 | 不编译 |
| 图片、附件与非文本块 | 忽略；不复制文件资源 |
| aborted/error/interrupted/incomplete turn、缺少 user 或 assistant | 不允许选择 |

编译器为新 session 生成有效的 completed turn/step boundaries、文本消息和明确的 `surfaceOp: append`。按 0.2 协议创建空的 system head（不投影为模型消息，resume 时由当前系统提示替换），assistant settlement 的 `stream: []` 表示未重放原始流。通过官方 Session 校验后调用 `sessionPersistence.create`，取得独占 write handle，再 `append → flush → close`。只有 flush 成功才确认持久化，失败仍释放 ownership 并报告目标 ID。只复制所选文本，不复制历史工具权限、provider replay state 或 reasoning。工作目录沿用 source；缺失时用 Harness 启动目录。

原有单来源记录使用 schema v1。自由编排使用 v2，每个位置有独立 ID，记录输出顺序、本次选取的会话和问答、最初来源、原文选区以及注入消息 ID。重复使用同一条原文时，各副本可以独立选择。二次摘取会把范围映射回原始消息，位置按 UTF-16 计，前端处理 Windows 换行。v2 的来源记录不重复存储消息正文。两种格式都以 `historystays/lineage` 事件保存，具有 `ignorable: true` 且没有 surface marker，因此不进入 `deriveMessages()`。标题使用 DSH 的 `session/title` 日志事件，也不进入消息。插件不设置完整前缀 fork 的 `isSeeded` 或 `parentSession`。

重建时按完整 seed 前缀匹配精确 message IDs 和内容 hash，每个 inherited block 只出现一次，再追加 native turns。修改、缺失、重复或不匹配的 lineage 会拒绝分支，不按文字相同静默去重。snapshot 自包含，不递归读取原始祖先。不能把校验和当作签名：只信任自己的本地 session 存储和备份。

## 验证

`npm test` 检查两种模式、摘取、来源、重复提交、未知写入结果和 RPC 边界。`npm run test:dsh:integration` 使用独立的 `DSH_HOME` 启动三个 Harness 进程，不调用模型。真实验收使用本机已配置的测试 profile，额外生成 B 和 C 的真实问答。具体结果见 [VALIDATION.md](../VALIDATION.md)。

```powershell
$env:HISTORYSTAYS_DSH_TEST_MODEL = 'deepseek-flash'
# 自动识别本机 deepseek-official / deepseek route；其他 route 可显式指定
# $env:HISTORYSTAYS_DSH_TEST_PROVIDER = 'your-configured-route'
npm run test:dsh:acceptance
```

测试通过官方 Session API 保存两份独立材料 A 和 X。A → B 保留四轮，B 真实新增两轮。C 按 X1 摘取、B5、B3、X0、B1 的顺序交错排列。程序检查发出的用户和助手正文、顺序、排除值、来源以及原会话快照。第三个进程恢复 C，再从 C 中重排并重复使用同一轮。成功验收使用五次短模型调用。

验收禁用测试 agent 的工具访问，在空临时目录运行，固定 reasoning=off、短输出上限；全进程请求拦截器拒绝非指定 route/model。测试 overlay 禁用自动标题模型，避免附带调用。Astra、reasoner、Pro 不允许作为自动验收模型。结果写到被 git 忽略的 `artifacts/dsh-*`；随机 canary 只在测试 session 和本地测试状态中。测试 sessions 保留，不自动删除。

手工回归时，在“按原顺序”中逆序勾选两项，切换“仅看已选”后仍应按时间顺序排列。在“自由编排”中，拖动积木应该改变结果。创建后应直接进入新会话，再次读取应能追溯来源。空选、不可用问答、过期或变化的来源都不应触发创建。

## 当前限制

- 已按桌面版 dsh 0.2.0-rc.2 的公开接口验证，升级后需要重跑 integration/acceptance；不声明兼容旧 0.1 runtime。
- 一份编排最多 50 个来源、10,000 轮、40,000 条消息及 8 MiB 的 UTF-8 正文。实际模型窗口可能更小。显示的字符数使用 JavaScript 字符串长度，不能据此计算 token。
- 仅 conversation text，不是工具、附件或仓库状态的完整克隆。
- 被选中的回答若提到了被排除事实，字面内容仍会保留；不会做语义擦除。
- 模型仍可得到 Harness 的当前系统提示和环境信息。普通使用时的工具/文件权限由 Harness 控制，选择上下文不是数据安全沙箱。
- 未实现 Codex ↔ Harness 迁移、图谱或独立 Web UI。

参考：[官方插件开发](https://deepseek-harness.github.io/deepseek-harness/en/develop/basic/)、[bundle 发布](https://deepseek-harness.github.io/deepseek-harness/en/develop/basic/publish)、[session API](https://deepseek-harness.github.io/deepseek-harness/en/reference/subsystems/session)。线上文档可能领先安装版本，编译与测试以本机官方 package types 为准。
