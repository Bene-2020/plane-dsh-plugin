# 决策 0003：悬浮面板「显示哪个项目」的解析（P0）

> 状态：**已决定**（v1 手动选择器；auto-follow 延期）
> 关联：[架构说明](../architecture.md)

## 背景

`shell.overlay` 是 `root` scope（全局），不自动给「当前会话」。面板的 `summary(projectContextId)` 需要一个 `projectContextId`。三个候选：A 手动选择器 / B 自动跟随活跃会话 / C 混合。

## 核实结论（源码）

1. **host 不追踪「当前活跃/聚焦会话」**——`ctx.sessions`（SessionStore）只 create/list/get by id，活跃会话是 client UI 状态。
2. **client 能读会话**——`useSessions` 全局 hook（`PropsRuntime` root scope 标准座）。
3. **live RPC 是 pull-only**（对外部插件）——`ctx.remote.$mount` 是 client→host 拉取；push（`ctx.remote.$on`）受 forwarded-events 白名单约束，外部插件要 push 得改 DSH 源码。

## 决策

**v1 = 手动选择器（A），auto-follow 作为后续增强（B 延期）。**

- host remote 暴露：`listBoundProjects()`（返回已绑定项目）、`summary(projectContextId)`、`setStatus(projectContextId, itemId, status)`、`retryBatch(projectContextId, batchId)`。
- 面板顶部一个项目下拉（有多个绑定时），优先恢复浏览器中保存的稳定 `projectContextId`，否则使用确定性回退；单项目时隐藏选择器、直接显示。
- 理由：不依赖「活跃会话」语义、不依赖 push、`root` scope 跨会话稳定、实现最简单。
- **auto-follow（B）延期**：需要 client `useSessions` 拿活跃会话 cwd → host `getBindingByCwd(cwd)`，且会话切换要 client 侧响应式重取（无 push）。v1 不做，留作 FU。

## 实现约束

- 选择键只能使用稳定的 `projectContextId`，不能使用可能重复的展示名称。
- 所有读取和写入都显式携带项目上下文，并拒绝跨项目工作项或批次。
- 旧项目的异步响应不能覆盖新选择；同一工作项的旧 mutation 也不能回滚更新的状态。

## 被否 / 延期

- **B（auto-follow）**：延期（需要 client 活跃会话管线 + 响应式重取，非 v1 必需）。
- **C（混合）**：v1 先做 A，B 作为后续增强并入 C。
