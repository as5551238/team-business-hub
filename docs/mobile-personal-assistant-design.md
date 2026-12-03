# TBH 移动端「个人助手」设计规范

> 版本 1.0 · 2026-12-03 · 适用范围：`src/components/mobile/`、`src/lib/mobile*.ts`、`src/lib/inboxModel.ts`、`src/lib/notificationPolicy.ts`
>
> 来源：《TBH 手机端深度对标与优化方案》三阶段路线图落地沉淀。对标 Linear（sidekick 范式）、Todoist（Today）、Slack（AI 交付行动）。

## 1. 一句话定位

手机端不是桌面的等比缩小，而是团队成员的**「今日指挥台 + 随身 AI 助手」**：打开 3 秒知道今天做什么，一次点击完成捕获与处理，全量功能仍可达但不抢占注意力。

## 2. 五条设计原则

| # | 原则 | 判断标准 | 对标来源 |
|---|---|---|---|
| 1 | **首屏即意图** | 首屏回答"我现在该做什么"，而非展示模块目录 | Todoist Today |
| 2 | **入口克制** | 底部导航固定 5 个触控位，每个 ≥56px；低频项不占黄金位 | Linear |
| 3 | **可达但不显眼** | 全量功能从「我的」进入；不删除任何能力 | Todoist "features don't get in your way" |
| 4 | **AI 交付行动且可确认** | AI 的写操作必须经用户确认后才执行 | Slack "action, not just answers" + 人工复核 |
| 5 | **实时但不是一直** | 通知受安静时段 / 优先级 / 摘要约束 | Linear notification schedule |

## 3. 信息架构

```
MobileShell（<768px 独立壳层；桌面端继续使用 LayoutInner，零改动）
├─ 今日      MobileToday     首屏。Hero(x/y + AI 建议) → 摘要横幅 → 逾期 → 今日到期 → 需要关注 → 进行中
├─ 任务      children        复用 Tasks 页面（壳层承载，不重写）
├─ ＋        QuickCreateModal 快速创建，支持自然语言
├─ 助手      MobileAssistant 行动条(4) + AI 对话（写操作有确认门）
└─ 我的      MobileMe        全量入口分组 + 偏好 + 通知纪律
      └─ 子页面：目标 / 项目 / 知识 / 报告 / 管理 / 隐私（顶部返回栏）
```

**分流规则**（`src/lib/mobileNav.ts`）：
- `currentPage === 'tasks'` → 壳层承载 Tasks 页
- `currentPage ∈ SUB_PAGES` → 子页面模式（返回栏 + children）
- 其余（dashboard）→ 壳层内部 Tab，由本地状态 `tab` 决定

**页面间跳转**：打开详情统一走 `tbh-open-detail` 事件（`{itemId, itemType}`），Tasks/Goals/Projects 已监听；壳层负责先切页再延迟派发（260ms，等监听器挂载）。

### 3.1 子页面容器契约（必须遵守）

桌面页面的根节点普遍是 `h-full flex flex-col`，内部依赖 `flex-1 min-h-0` + 内部滚动。这条高度链要求承载它的容器满足四点，缺一不可（常量定义在 `mobileNav.ts` 的 `SHELL_SUBPAGE_CONTRACT`，有测试守护）：

| 层 | class 要点 | 作用 |
|---|---|---|
| `main` | `flex-1 min-h-0 flex flex-col`，自身**不**滚动 | 提供有确定高度的 flex 列 |
| 滚动兜底层 | `flex-1 min-h-0 overflow-y-auto` | 页面内容超出时在此滚动 |
| `min-h-full` 包裹层 | `min-h-full flex flex-col` | 使页面的 `h-full` 有解析基准（与 LayoutInner 一致） |
| 内边距 | **不加** `px-*` | 页面自带内边距；叠加会让编辑器宽度从 343px 缩到 303px |

> 事故记录（2026-12-03）：壳层曾用 `display:block` + `px-4` 承载子页面，叠加知识库页头重复、工具栏换行，导致笔记正文滚动窗口只剩 39px。验证子页面时**必须打开一条真实内容**（如打开一篇笔记），不能只看列表是否可见。

### 3.2 移动端工具栏规则

- 多按钮操作栏在移动端用 `flex-nowrap overflow-x-auto [&>*]:shrink-0`（单行横向滚动），桌面端 `md:flex-wrap md:overflow-visible`。21 个按钮换行会占 110px+。
- 与壳层标题重复的页面大标题在移动端隐藏（`hidden sm:block`）。
- 壳层内滚动工具栏的按钮触控目标 ≥36px（`index.css` 中的媒体查询规则）。
- 列表的筛选栏在"打开单条内容、列表已隐藏"时同步隐藏。

## 4. 组件清单与职责

| 组件 / 模块 | 类型 | 职责 | 复用来源 |
|---|---|---|---|
| `MobileShell` | 壳层 | 头部 / 内容路由 / 5 位底栏 / 通知面板 / 单 Tab 错误边界 | — |
| `MobileToday` | 页面 | 今日指挥台 + 收件箱呈现 + 稍后处理弹层 | `aiMorningBriefing` |
| `MobileAssistant` | 页面 | 行动条 + 目标进度 / 昨日总结卡 + AI 对话 + 质量模板快选 | `ConversationalDashboard`、`aiWeeklyReport`、`PRESET_NOTE_TEMPLATES` |
| `MobileMe` | 页面 | 入口分组 + 主题 / 通知权限 / 通知纪律设置 | `useTheme`、`browserNotify` |
| `SwipeRow` | 原子 | 左滑或点时钟唤起动作；按钮常驻保证可达性 | — |
| `mobileNav.ts` | 纯逻辑 | Tab / 子页面 / 分流规则 | — |
| `naturalLanguage.ts` | 纯逻辑 | 一句话识别日期 / @负责人 / 优先级 | — |
| `inboxModel.ts` | 纯逻辑 | 统一聚合需我处理的条目 + snooze / dismiss | — |
| `notificationPolicy.ts` | 纯逻辑 | 安静时段（支持跨夜）/ 优先级 / 摘要队列 | — |
| `mobileBriefing.ts` | 纯逻辑 | 目标进度排序 / 昨日总结 | — |

## 5. 收件箱模型（`inboxModel.ts`）

条目种类与动作：

| kind | 来源 | 「处理」 | 「稍后」 |
|---|---|---|---|
| overdue / dueToday | 我负责的逾期 / 今日到期任务 | 勾选完成（UPDATE_TASK） | 真实改期 dueDate |
| blocked | 被阻塞任务 | 打开详情 | 真实改期 |
| mention | @我未读评论 | 打开详情并标记已读 | 本地 snooze；可忽略 |
| approval | 待审批目标（仅管理员） | 打开详情 | 本地 snooze；可忽略 |
| risk | AI 风险信号（仅与我相关） | 打开详情 | 本地 snooze；可忽略 |

原则：**只收"与我相关"的条目**；任务类不因 snooze 从列表消失（按新截止日自然重新归类），非任务类用 `tbh-inbox-snooze` / `tbh-inbox-dismiss` 两个 localStorage 键。

## 6. AI 确认门（`AiHomepageChat`）

AI 解析出的**写操作**（ADD/UPDATE/DELETE）不直接执行，而是生成一条 `confirmState: 'pending'` 的消息：

```
[我准备执行：已创建任务「xxx」]  [确认执行] [取消]
```

- 确认 → `dispatch(action)`，消息变为绿色「✅ 已执行」
- 取消 → 不执行任何写操作，消息标注「已取消，未执行」

查询类意图不经过确认门。此门在共享组件中实现，桌面端同样生效。

## 7. 通知纪律（`notificationPolicy.ts` + `browserNotify.ts`）

```
sendBrowserNotification(title, options)
  → priority = priorityForType(options.data.type)
  → decision = decideDelivery(policy, priority)
      suppress → 丢弃（低于最低优先级）
      queue    → 入队（安静时段 或 摘要模式）
      deliver  → 即时弹出
takeDigestIfDue()   应用打开时调用：非安静时段且队列非空 → 返回摘要文案并清空
```

默认策略：安静时段 22:00–07:30（开启），每日摘要关闭，最低优先级「全部」。设置持久化在 `tbh-notify-policy`。

## 8. 约束与边界

- **桌面零回归**：所有改动限定在 `MobileShell` 分支与共享组件的增量逻辑（确认门、通知策略）；`LayoutInner` 不改。
- **数据模型不变**：snooze 对任务是 `dueDate` 字段的真实变更；不新增 Store 字段。
- **纯逻辑可测**：所有规则放在 `src/lib/*` 的无 React 模块中，组件只做渲染。
- **可达性**：手势（左滑）必须有等价可见按钮；所有图标按钮带 `aria-label`；底栏 `aria-current="page"`。

## 9. 验证清单（每次改动后）

1. `npx tsc --noEmit` 0 error；`npx vitest run` 全绿
2. 375px：底栏 5 个触控位各 ≥56px；`document.body.scrollWidth - clientWidth === 0`
3. 1440px：`nav[aria-label="主导航"]` **不存在**（壳层未挂载），侧边栏存在
4. AI 对话输入「创建任务：xxx」→ 出现「确认执行 / 取消」，点取消后无「✅ 已执行」
5. 真实设备 UA（华为/鸿蒙）验证不进入 H5 布局（见 `h5Mode.ts`）
6. **子页面逐个打开一条真实内容**（不只看列表），对每个模块检查三项：内容区可见高度占比 ≥50%、可内部滚动、无横向溢出。2026-12-03 排查结果：

| 模块 | 页面层 | 打开单条内容 | 结论 |
|---|---|---|---|
| 知识库 · 笔记 | 列表正常 | 正文窗口 39px → **483px（69%）**，可编辑 | 已修复（容器契约 + 页头/工具栏精简） |
| 知识库 · 条目 | 正常 | 复用 RichTextEditor 工具栏（已改单行） | 随工具栏修复受益 |
| 任务 | 看板正常 | 详情为全屏抽屉，概览/详情/跟踪/评论四页签，整体滚动 | 无同类问题 |
| 目标 / 项目 | 正常 | 与任务共用 ItemDetailPanel | 无同类问题 |
| 报告 / 管理 / 隐私 | 根高度 = 容器高度，无极小滚动窗 | — | 无同类问题 |

> AI生成
