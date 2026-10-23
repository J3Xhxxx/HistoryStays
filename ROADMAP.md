# Roadmap

## Delivered

- v0.0.1: selective context for a new Codex thread; frozen at tag `v0.0.1`.
- v0.0.2: Context Lineage snapshots, provenance-preserving ContextBlocks, Virtual History, inherited/native selection, A → B → C acceptance.
- v0.0.2 hardening: consistent selection snapshots, state-aware duplicate checks, metadata-only `recover` command.
- v0.0.3: DeepSeek Harness native command plugin, selective session seeds and multi-generation lineage.
- v0.0.4: Harness 原生侧栏入口和可视化上下文选择面板；搜索会话、勾选问答、查看来源、预览已选内容并打开新会话。

## Future — not implemented

- 更多 Harness 版本与 provider 的兼容验证

- Conversation DAG / Graph、fork visualization
- Saved Context Sets、Pins、Tags、Notes、Bookmarks
- Semantic dependency detection、dependency warnings
- AI noise detection、context recommendations
- Token estimation / optimization、summarization、context diff
- Cross-session merge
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
