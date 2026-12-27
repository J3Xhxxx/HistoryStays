# Roadmap

## Delivered

- v0.0.1: selective context for a new Codex thread; frozen at tag `v0.0.1`.
- v0.0.2: Context Lineage snapshots, provenance-preserving ContextBlocks, Virtual History, inherited/native selection, A → B → C acceptance.
- v0.0.2 hardening: consistent selection snapshots, state-aware duplicate checks, metadata-only `recover` command.
- v0.0.3: DeepSeek Harness native command plugin, selective session seeds and multi-generation lineage.
- v0.0.4: Harness 原生侧栏入口和可视化上下文选择面板；搜索会话、勾选问答、查看来源、预览已选内容并打开新会话。
- v0.0.5 · Harness 自由编排。整段会话和问答可以作为积木，跨会话拼接、拖动重排、摘取原文、复制、拆分、撤销重做并保存本地引用方案。支持从原生会话菜单进入。
- v0.0.6 · 适配 DSH 0.4.0-rc.1。会话时间线呈现多代分叉、多源编排和具体分叉点，支持从某一轮创建原生分支、查看全景图和导出 SVG。

## Future — not implemented

- 更多 Harness 版本与 provider 的兼容验证

- 当宿主提供可靠的父 ID 时，补全由其他工具创建的匿名分支
- 大规模图谱的增量加载与布局
- 跨设备的可携带方案、Pins、Tags、Notes、Bookmarks
- Semantic dependency detection、dependency warnings
- AI noise detection、context recommendations
- Token estimation / optimization、summarization、context diff
- 将自由编排扩展到 Codex，评估不同宿主间的迁移与角色兼容性
- Repository-state binding、Git commit/worktree integration
- VS Code extension、独立 Web 应用
- Multi-agent support
- Claude Code / Gemini / OpenCode adapters
- 数据库、云同步、用户账号系统
- 可选的只读 JSONL debug/fallback（仍不可修改原始 history）
- 官方 UI history 与 injected model history 的可见性支持
- 更多 Codex projection identity 适配、旧无 metadata 分支的显式迁移流程
- Metadata 加密、自动备份及丢失快照的恢复流程（已有 metadata-only `recover` 命令）
- Archived session 选择及更大规模的流式列表

产品原则不变：The conversation is immutable history. Context is a user-controlled view over that history.
