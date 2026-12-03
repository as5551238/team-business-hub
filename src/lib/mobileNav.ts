/**
 * 移动壳层导航模型（纯逻辑，无 React 依赖）
 *
 * 设计依据：《TBH手机端深度对标与优化方案》§6 —— 底部导航 7→5：
 *   今日 / 任务 / ＋ / 助手 / 我的
 * 其余页面（目标/项目/知识/报告/管理…）作为「子页面」从「我的」进入，
 * 壳层顶部显示返回栏；全部功能仍可达，只是不再同时出现在首屏。
 */

export type ShellTab = 'today' | 'tasks' | 'assistant' | 'me';

export const SHELL_TABS: readonly ShellTab[] = ['today', 'tasks', 'assistant', 'me'] as const;

/** 不在底部导航、需要从「我的」或今日进入的页面 */
export const SUB_PAGES: readonly string[] = ['goals', 'projects', 'knowledge', 'insight', 'admin', 'health', 'privacy', 'settings'] as const;

/** 与 Tailwind md 断点一致：低于 768 走移动壳层 */
export const MOBILE_BREAKPOINT = 768;

export function isMobileViewport(width: number): boolean {
  return width < MOBILE_BREAKPOINT;
}

export function isSubPage(page: string): boolean {
  return SUB_PAGES.includes(page);
}

/**
 * 页面 → 壳层高亮 Tab。
 * dashboard 映射为 today（今日首屏取代了旧的对话首屏）。
 */
export function pageToTab(page: string): ShellTab {
  if (page === 'tasks') return 'tasks';
  if (isSubPage(page)) return 'me';
  return 'today';
}

/** 详情类型 → 承载页面 */
export function pageForDetailType(type: 'goal' | 'project' | 'task'): 'goals' | 'projects' | 'tasks' {
  if (type === 'goal') return 'goals';
  if (type === 'project') return 'projects';
  return 'tasks';
}

export const TAB_LABELS: Record<ShellTab, string> = {
  today: '今日',
  tasks: '任务',
  assistant: '助手',
  me: '我的',
};

export const SUB_PAGE_LABELS: Record<string, string> = {
  goals: '目标',
  projects: '项目中心',
  knowledge: '知识库',
  insight: '报告',
  admin: '管理中心',
  health: '系统健康',
  privacy: '隐私与设置',
  settings: '设置',
};
