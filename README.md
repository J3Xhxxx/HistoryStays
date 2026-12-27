# HistoryStays

**Context version control for AI coding agents.**

> Your conversation is history. Your context is a view.

把 DeepSeek Harness（DSH）里的问答当积木。从不同会话里挑几轮、摘一句，拖成你想要的顺序，就能在新会话里接着聊。**原会话保持不变，新会话逐条保留用户和助手的角色。**

[快速试用](#快速试用) · [桌面安装](https://github.com/J3Xhxxx/HistoryStays/blob/codex/context-composer/docs/DEEPSEEK.md#启动与安装) · [Codex CLI](docs/CODEX.md) · [验收记录](https://github.com/J3Xhxxx/HistoryStays/blob/codex/context-composer/VALIDATION.md)

![从产品决策中选两轮，其中一轮只摘取一句，再加入三轮同步接口讨论和一轮发布验收。三个来源合成六轮新会话。](docs/images/context-flow.svg)

三个来源，四块积木，六轮问答。**A0 → A2（摘取一句）→ B0、B1、B2 → C3**

## 快速试用

可视化插件 **v0.0.5** 在 [`codex/context-composer` 分支](https://github.com/J3Xhxxx/HistoryStays/tree/codex/context-composer)。默认分支 [`main`](https://github.com/J3Xhxxx/HistoryStays/tree/main) 保留 v0.0.2 的 Codex CLI。下面的命令会直接下载带界面的版本。

需要 Git、Node.js 22.13+、npm，以及已安装的 **DeepSeek Harness 0.2.0-rc.2**。插件依赖与此版本匹配。

```sh
git clone --branch codex/context-composer https://github.com/J3Xhxxx/HistoryStays.git
cd HistoryStays
npm ci
npm run dsh:demo
```

打开终端打印的本机地址。若提示输入 API Key，点 **稍后配置**，然后在左侧栏打开 **HistoryStays → 自由编排**。演示使用独立目录和五份中文示例，可以创建并查看新会话，不调用模型。

要使用自己的历史并继续聊天，在同一目录运行 `npm run dsh:web`，或按[桌面版安装指南](https://github.com/J3Xhxxx/HistoryStays/blob/codex/context-composer/docs/DEEPSEEK.md#启动与安装)加载本地插件。已安装后，也能从会话的 **… → 用 HistoryStays 编排** 直接进入。

## 把三场讨论接成一场

假设你要接手一个离线阅读器。产品决策、同步接口和发布标准各在一个会话里。你想带上已经定下来的内容，跳过讨论过程。

1. 打开 **离线阅读器 · 产品决策**，加入 Q0。对 Q2 使用 **摘取**，只保留回答中的“使用本地 IndexedDB。”，再点 **加入编排**。
2. 点击 **切换会话**，把 **多端同步 · 接口约定** 整段拖到编排区。三轮问答会组成一块，需要逐轮调整时点 **拆分**。
3. 从 **发布前的验收清单** 加入 Q3。拖动六点手柄调整位置，再点 **预览并创建**。

![左侧素材区中 Q0 和 Q2 已加入。右侧依次排列两轮产品决策、一组同步接口和一轮验收条件，共四块、六轮。](docs/images/composer.png)

左侧勾选的问答需要点 **逐轮加入** 或 **合为一组**。只有右侧编排区里的内容会进入新会话。想直接沿用单个会话的时间顺序，可以切换到 **按原顺序**。

### 一条长回答，只取有用的一句

在提问或回答里选中文字，点 **只保留选中部分**，核对下方的“已保留”再加入。每轮至少保留一条提问和一条回答，每条消息可摘取一段连续原文。要保留两处内容，可以复制积木，再分别选取。

![摘取窗口在原回答中选中“使用本地 IndexedDB。”，只保留这一句，省去后续同步细节。](docs/images/excerpt.png)

### 创建后，直接接着聊

预览会将四块展开成 **6 轮、12 条消息**。确认顺序、标题和工作区后，点 **创建并打开新会话**。下图是新会话的前三轮，第二条回答只剩选中的一句，下一轮接着讨论同步接口。

![DSH 原生会话“离线阅读器 · 开发交接”展示前三轮问答和下方输入框。](docs/images/conversation.png)

在新会话里聊几轮，再打开 HistoryStays。你可以把继承的问答和刚聊的内容一起编排，点击来源标签回看原文。想用同一组决定分别讨论实现和测试，可以先把编排存入 **我的方案**，下次载入后再添加素材。

## 哪些内容会进入上下文

| 内容 | 处理方式 |
| --- | --- |
| 已完成问答里的用户文本、助手可见回答 | 按编排顺序写入新会话，保留角色和选中的原文 |
| 未选轮次、截掉的文字、推理过程、工具调用与输出、附件 | 不复制到新会话的对话历史 |
| 来源、位置、摘取范围和标题 | 用于追溯和显示，不作为聊天消息发送 |
| 原会话、已创建的新会话 | 各自独立。后续修改编排不会改写已有会话 |
| 保存的方案 | 仅在当前客户端保存名称与引用等信息，载入时重新核对来源 |

选择范围只控制复制的历史。若保留的回答里提到被排除的事实，那句话仍会保留。当前系统指令、工具权限、工作区文件和模型窗口由宿主管理。

## 如何验证

[v0.0.5 真实模型验收](https://github.com/J3Xhxxx/HistoryStays/blob/codex/context-composer/VALIDATION.md)在发送前逐条比对了角色、正文和顺序。DeepSeek Flash 按编排顺序复述了五项决定，也识别出只在助手回答中出现的标签。对未选的代号和被截掉的随机值，它都回答了 `UNKNOWN`。测试还核对了来源会话未改变，并在进程重启后再次分支。

在可视化分支上运行以下检查，不使用模型配额。

```sh
npm run build
npm test
npm run test:dsh:integration
```

Codex CLI 支持在单个 thread 内按原顺序选择和多代分支。跨会话自由编排目前只在 DSH 提供，两种宿主之间不能互相迁移历史。详见 [Codex 使用与恢复](docs/CODEX.md) 和 [DSH 操作手册](https://github.com/J3Xhxxx/HistoryStays/blob/codex/context-composer/docs/DEEPSEEK.md)。

[路线图](https://github.com/J3Xhxxx/HistoryStays/blob/codex/context-composer/ROADMAP.md) · [参与贡献](https://github.com/J3Xhxxx/HistoryStays/blob/codex/context-composer/CONTRIBUTING.md) · [MIT License](LICENSE)

*History stays. Context changes.*
