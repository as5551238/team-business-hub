import { describe, it, expect } from 'vitest';
import {
  isMobileViewport, isSubPage, pageToTab, pageForDetailType, SHELL_TABS, TAB_LABELS, SUB_PAGE_LABELS,
} from './mobileNav';

describe('mobileNav', () => {
  it('底部导航恰好 5 个触控位（4 Tab + FAB），Tab 定义为 4 个', () => {
    expect(SHELL_TABS).toEqual(['today', 'tasks', 'assistant', 'me']);
    expect(Object.keys(TAB_LABELS)).toHaveLength(4);
  });

  it('768px 以下走移动壳层，与 Tailwind md 断点一致', () => {
    expect(isMobileViewport(375)).toBe(true);
    expect(isMobileViewport(767)).toBe(true);
    expect(isMobileViewport(768)).toBe(false);
    expect(isMobileViewport(1440)).toBe(false);
  });

  it('任务页映射到任务 Tab', () => {
    expect(pageToTab('tasks')).toBe('tasks');
  });

  it('dashboard 映射到今日（今日首屏取代对话首屏）', () => {
    expect(pageToTab('dashboard')).toBe('today');
  });

  it('子页面高亮「我的」（它们从我的进入）', () => {
    for (const p of ['goals', 'knowledge', 'projects', 'insight', 'admin']) {
      expect(isSubPage(p)).toBe(true);
      expect(pageToTab(p)).toBe('me');
    }
    expect(isSubPage('tasks')).toBe(false);
    expect(isSubPage('dashboard')).toBe(false);
  });

  it('每个子页面都有中文标题（返回栏显示）', () => {
    for (const p of ['goals', 'projects', 'knowledge', 'insight', 'admin', 'privacy']) {
      expect(SUB_PAGE_LABELS[p]).toBeTruthy();
    }
  });

  it('详情类型映射到承载页面', () => {
    expect(pageForDetailType('task')).toBe('tasks');
    expect(pageForDetailType('goal')).toBe('goals');
    expect(pageForDetailType('project')).toBe('projects');
  });
});
