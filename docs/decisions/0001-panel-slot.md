# 决策 0001：Panel 挂载位置（D1a）

> 状态：**已决定**（选 B）
> 日期：2026-08-18
> 关联：[架构说明](../architecture.md)

## 背景

Ambient Panel 需要一个在 DSH Web GUI 里「常驻、可展开、可拖拽」的入口，通过 live RPC 读/改工作项。DSH client 插件的 UI 只能通过 slot 系统注册。三个候选：

## 选项对比（源码核实后）

| | A. `details` | B. `shell.overlay` | C. 新 slot |
|---|---|---|---|
| 位置 | 右侧常驻列 | 全界面悬浮层 | 需在 DSH 新开位置 |
| slot 属性 | `kind:'single'; scope:'session'` | `kind:'list'; scope:'root'` | 无（要新建） |
| 顶掉现有功能 | **会**：整体替换 `ui-conversation` 的 `DetailsPanel` | 不会（加法座，可多条目叠加） | 不会 |
| 改 DSH 源码 | 不用 | 不用 | **要**（fork/PR） |
| 框架自带几何 | 有（拖宽、挤压链、关合） | 无（纯 React/CSS 自实现） | 需一并实现 |

### A 会顶掉的「现有功能」精确是什么（关键）

`details` slot 当前被 `ui-conversation` 的 `DetailsPanel` 占用（`packages/client/ui-conversation/src/client/skeleton/DetailsPanel.tsx`）。它渲染的是「**被选中那次 tool call 的输入参数（args，JSON）+ 输出结果（result）**」。

用户在「轨迹」tab 里「点 step → 右侧看详情」走的就是它（`openDetails(target)` → `actions.select(target)` + `layout.openDetails()`）。整个 DSH **只有这一个**右栏详情面板（对话 tab 与轨迹 tab 共用），不存在第二个。因此注册 A 会破坏「轨迹点 step 看 args/output」这一实际被使用的功能。

## 决策

**选 B：`shell.overlay`**，Panel 做成「贴边悬浮球 → 点击展开 → 可拖拽」的浮窗。

理由：
1. 不顶掉任何原生功能（`list` 加法座），尤其保住「轨迹点 step 看详情」。
2. 不需改 DSH 源码，符合「为更多人做插件、不要求他们部署定制版 DSH」的目标。
3. `root` scope 使面板**跨会话存活**（切换会话不重挂载），正合「常驻贴边」体验。

代价（已接受）：
- 无框架自带几何/动画，拖拽、展开、贴边由纯 React/CSS 自实现（常规工作量）。
- `root` scope 不自动给「当前会话」，需自行解决「显示哪个项目」（见 `migration-plan.md` §4.6.6，待确认）。

## 被否选项

- **A**：破坏用户实际依赖的「轨迹详情视图」，与「不改 DSH」目标冲突。
- **C**：需 fork/PR DSH，最重，且只对装新版 DSH 的用户生效，违背分发目标。

## 后果

- Panel 注册到 `shell.overlay`，自行负责拖拽、停靠和展开几何。
- 全局 overlay 不自动携带当前会话，因此项目解析由单独决策处理（见 [0003](0003-panel-project-resolution.md)）。
