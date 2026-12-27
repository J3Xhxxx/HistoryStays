# HistoryStays · DeepSeek Harness 操作手册

[返回首页](../README.md) · [测试记录](../VALIDATION.md) · [升级说明](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-rc.1)

v0.0.6 使用 DSH 0.4.0-rc.1 的会话、身份和持久化接口。无需安装 Codex。桌面版和 Web 版都从左侧栏的 **HistoryStays** 进入。侧栏收起时显示分支图标。

## 启动与安装

| 场景 | 入口 | 数据位置 |
| --- | --- | --- |
| 练习或演示 | `npm run dsh:demo -- --open` | 每次使用新的 `artifacts/dsh-demo-*/home`，9 个合成示例，不调用模型 |
| 日常 Web 使用 | `npm run dsh:web -- --open` | 使用当前 `DSH_HOME` 或默认的 `~/.dsh`，Web 配置名默认是 `historystays-v006` |
| 日常桌面使用 | 用匹配的桌面 CLI 安装插件包 | 当前桌面版的会话库 |

### 源码试用

需要 Node.js 22.13+ 和 npm。独立 DSH CLI 的 [Node 要求](https://registry.npmjs.org/@deepseek-ai/dsh/0.4.0-rc.1) 更高，为 `^24.22.3 || >=26.13.1`。在当前分支根目录执行以下命令。

```sh
npm ci
npm run dsh:setup
npm run dsh:demo -- --open
```

`dsh:setup` 在项目的 `artifacts/runtime` 安装固定版本的 Harness。系统 Node 不满足 DSH 要求时，脚本在支持的 Windows、macOS、Linux x64 / arm64 平台尝试安装本地 Node 24.22.3。它不替换全局 Node 或 DSH。已有匹配运行时可以跳过此步。

Windows 已完成安装和构建时，可双击 **HistoryStays Demo.cmd** 或 **HistoryStays.cmd**。终端窗口维持本次服务，按 Ctrl+C 结束。命令不加 `--open` 时只输出本机地址，地址内有访问令牌，请勿分享。

首次打开点击 **继续**，演示时关闭“开始使用”对话框即可。真实聊天请在日常 DSH 中配置模型。独立 Web 启动只在该进程中加载未安装的插件，不会自动为桌面版注册插件。已有同名插件的 profile 使用已安装的版本。

**重要**　Web profile 隔离插件配置，日常入口仍与桌面版共用同一个 DSH 数据目录。旧桌面版用户请优先试用演示。若需隔离不同版本的真实数据，请先为新实例指定单独的 `DSH_HOME`，按宿主的升级说明处理历史兼容性。不要用两个版本同时写同一个会话。

显式设置 `DSH_BIN` 可以指定 DSH 的 `lib/bin.js` 或原生可执行文件，不能附带 shell 参数。Windows 也可以设置 `HISTORYSTAYS_DSH_DESKTOP_EXE` 指向桌面程序。默认依次检测项目隔离运行时、默认安装的 Windows 桌面版、本地 npm 目录和 PATH，启动前检查精确版本。自定义 Web 配置使用 `HISTORYSTAYS_DSH_PROFILE`，不要指定保留名称 `desktop`。

### 安装到 Windows 桌面版

1. 先在“关于 DeepSeek Harness”确认 [桌面版](https://www.deepseek.com/harness) 为 **0.4.0-rc.1**。如使用 0.2.0-rc.2，保留 v0.0.5 插件，等待宿主升级后再更换。不要简单放宽版本检查。
2. 新安装的桌面程序先启动一次。保存工作后从托盘完全退出，再使用与该安装一起提供的 `dsh.cmd`。全局 npm CLI 不能管理桌面配置。详见 [DSH 桌面命令说明](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.0-rc.1/apps/desktop/README.zh.md#bundled-command-runtime)。
3. 如果已拿到 `historystays-0.0.6.tgz`，在包所在目录运行下面的命令。使用源码时，在项目根目录先执行 `npm ci`、`npm run build` 和 `npm pack`。

```powershell
$dsh = Join-Path $env:LOCALAPPDATA 'Programs/DeepSeek Harness/resources/runtime/cli/bin/dsh.cmd'
if ((& $dsh --version).Trim() -ne '0.4.0-rc.1') { throw 'DSH version mismatch' }
$package = (Resolve-Path -LiteralPath './historystays-0.0.6.tgz').Path
& $dsh plugin --profile desktop add $package
```

4. 重新打开桌面版，在插件管理页确认 HistoryStays 为 0.0.6，再从侧栏进入。开发时也可将最后一条命令里的 `$package` 换成构建后源码目录的绝对路径。目录安装会跟随本地文件变化，请勿将旧版桌面插件直接链接到新版源码。

## 会话时间线

首次进入默认打开时间线。同一窗口会记住上次使用的标签页和选中会话。侧栏某个会话的 **… → 查看时间线与分支** 会直接定位它。**… → 用 HistoryStays 编排** 则打开自由编排。

1. 在图谱中选择“离线阅读器 · 产品决策”。按会话标题或 ID 搜索会保留相关会话，便于追踪上下游。点 **有关联** 过滤独立会话。
2. 在右侧的 Q1 和 Q2 下方，分别打开“批注与笔记”和“离线存储方案”。从来源标签可回到分叉点。使用 **在编排中定位** 会跳到对应问答，不会自动把它加到草稿中。
3. 从 Q2 点 **从这里分支**，输入新名称并确认范围。新会话继承 Q0、Q1、Q2 的原生事件。包括其中的工具记录、附件引用、历史配置等。后面的问答不会继承。**这里不做内容脱敏。** 如只需要部分文本，请改用自由编排。
4. 选中分支后，点 **继续对话**。DSH 原生界面会标记继承历史。新产生的问答出现在继承部分之后，可以再次分支。会话历史与磁盘上的文件版本独立。
5. 长对话可搜索“段落 42”定位 Q70。缺少问答、被中断、未完成的轮次不能作为分叉点。更早的不完整事件仍会被后续原生分支继承。

![会话时间线中的两个分叉点](images/timeline.png)

### 全景图和导出

**分支全景图** 仅包含当前会话所在的一组关联会话。会话时间线按组内先后排列，全景图则从左至右按代次排列。在全景图中选择节点，下方会列出它的直接来源和去向。点关系标签可移动到相邻节点，双击节点或选择 **查看此会话** 返回时间线。支持缩放、适应窗口、定位当前会话和键盘选择。

![深色主题下，选中的交付计划连接到三个不同的来源](images/branches-dark.png)

**导出 SVG** 在客户端完成。图片包含显示用标题、时间、分叉点和关系，不包含问答正文、工作区路径、工具结果、会话 ID 字段或预览凭据。自动生成的会话 ID 占位标题会被替换。自定义标题可能包含私人信息，分享前请检查。[示例文件](images/branch-export.svg)

## 自由编排与按原顺序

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

如果创建时连接中断，面板保留本次请求身份并提供“查询上次创建结果”。它只查询服务端已记录的结果，不会重新执行创建或注入，也不会自动轮询。查询成功后可打开返回的目标会话。明确的持久化错误仍显示目标 ID 供检查。重新读取源会话不会清除这条未确认结果提示。

## 备用斜杠命令

在聊天输入框发送 `/historystays help` 查看命令。此路径仍需单独的操作会话。

1. 在 Harness 新建一个操作会话。不要把它当作待筛选的 source。
2. `/historystays list` 列出 session IDs。
3. `/historystays read <id>` 查看 Q 编号、来源、用户文本预览和不可用原因。
4. `/historystays branch <id> Q1,Q3-Q7,Q9` 创建选择性分支。编号从 Q0 开始，逗号之间不加空格。Q9,Q1 与 Q1,Q9 等价。
5. 在 Harness 历史列表找到返回的 `hsd_...` ID，打开继续对话。必要时刷新列表。
6. 回到操作会话，read 新 ID，选择 inherited/native 混合内容，再创建下一代。

两种入口的预览有效期均为 30 分钟。source 在预览后改变时拒绝写入，要求重新读取。分支命令或面板创建按钮就是明确创建操作，不另加确认轮次。写入结果不明确时报告目标 ID，不自动重试或删除任何会话。

Harness 的 registry 在执行任何斜杠命令前后记录 `command/run` / `command/done`。这些不进入模型历史，但会改变接收命令的日志。HistoryStays 因此要求单独的操作会话。误在源会话执行命令时，Harness 已经记录命令，插件不能撤销。插件自身不向 source append、resume、archive 或 rollback。

## 插件与数据边界

- 前端通过官方 slots 注册。DSH 负责加载 React、原生控件和已认证的 Typert Remote。会话访问限本机宿主所有者，预览及写入回执绑定到发起调用的连接。客户端不能提交自写的问答。
- `timeline` 返回标题、时间、直接来源和轮次，不发送整库问答。服务端对 HistoryStays 会话读取指定位置的来源记录。DSH 提供的明确父会话关系也会显示。部分普通 DSH 分支没有保存父 ID，会标出“来源未知”。损坏记录独立报错，不根据标题或文本相似度猜测父子边。
- 创建前复查预览和来源版本。预览只缓存身份、轮次及指纹，有效期 30 分钟。同一预览、请求 ID 和选择共享一次执行结果。创建结果未确认时，先查询回执和会话列表。连接或服务端重启后可能查不到，**查不到不代表没有创建**。
- 原生分支通过 `sessionQuery.observeSession` 获取只读快照，`buildForkCreation` 定位包含选中 `turn/end` 的事件前缀。用 `sessionData.create` 一次性保存 DSH 原生继承边界、子会话专属的 `plugin:historystays/fork` 记录和标题。只写新会话。重新编排时仍保留最初来源，包含截短已编排会话后再次续聊、再分叉的情况。
- 选段与编排在离线数据上验证生成的 DSH 事件，再对新 ID 依次执行 `sessionPersistence.create`、`append`、`flush`、`close`。来源事件不进入模型消息。后续打开和继续对话由 DSH 执行。

## 选段编译规则

| Harness 数据 | 策略 |
| --- | --- |
| completed turn 中 `user/message`，source.kind=user、surfaceOp=append | 保留文本块和相对顺序 |
| `assistant/message`，surfaceOp=append | 保留所有非空可见 text 块，包括一个 turn 的多条回答。保留 provider/model 来源 |
| reasoning、chunks、tool calls/results、插件注入的 user context、model-only replacements、请求配置、系统提示 | 不编译 |
| 图片、附件与非文本块 | 忽略。不复制文件资源 |
| aborted/error/interrupted/incomplete turn、缺少 user 或 assistant | 不允许选择 |

单来源选择可以使用 v1 记录，自由编排使用 v2。每个输出位置使用独立身份，记录本次选取来源、最初来源、摘取范围、顺序与注入消息 ID。v2 不重复保存正文。二次摘取的偏移映射回原消息，以 UTF-16 计。读取时校验记录、消息 ID 和内容指纹。新版写入可忽略的 `plugin:historystays/lineage`，仍读取旧版的 `historystays/lineage`。标题和来源只在日志中，不投影为用户或助手消息。

## 验证

```sh
npm run build
npm test
npm run test:dsh:integration
```

离线测试覆盖时间线排序、图谱、多代分支、重复提交、摘取、持久化失败和损坏记录。集成测试在新目录启动三个 DSH 进程，使用合成会话，无模型请求。

```powershell
$env:HISTORYSTAYS_DSH_TEST_MODEL = 'deepseek-flash'
$env:HISTORYSTAYS_DSH_TEST_PROVIDER = 'deepseek-official'
npm run test:dsh:acceptance
```

真实验收会使用本机配额。测试会话、配置和报告保存在被 Git 忽略的 `artifacts/dsh-acceptance-*`。通过宿主的凭据提供方解析 API Key，不复制凭据文件。禁用自动标题、推理和工具，拒绝 Astra、Pro 和 reasoner。预算为建立阶段 0 次、编排阶段 5 次、重启后的分支验证 1 次。

## 当前限制

- 当前面向 DSH 0.4.0-rc.1。其他版本需重新验证。没有直接父 ID 的外部分支可能成为独立节点。
- 一份编排上限为 50 个来源、10,000 轮、40,000 条消息及 8 MiB UTF-8 正文。实际模型窗口可能更小。
- 选中回答中已提及的事实仍会保留。系统指令、当前环境、工具和文件权限由 DSH 控制。上下文筛选不能代替访问控制。
- 没有实现 Codex 与 Harness 跨宿主迁移，也不操作 Git 或回滚工作区。

参考 [官方插件入门](https://deepseek-harness.github.io/deepseek-harness/en/develop/basic/) 和 [0.4.0-rc.1 官方会话定义](https://github.com/deepseek-ai/deepseek-harness/tree/dsh-v0.4.0-rc.1/packages/core/session)。
