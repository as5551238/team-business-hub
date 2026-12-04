import { describe, it, expect } from 'vitest';
import {
  isMobileViewport, isSubPage, pageToTab, pageForDetailType, SHELL_TABS, TAB_LABELS, SUB_PAGE_LABELS, LANDSCAPE_PHONE_QUERY, SHELL_SUBPAGE_CONTRACT,
} from './mobileNav';

describe('子页面容器契约（回归守护：笔记正文 39px 事故）', () => {
  it('main 是有确定高度的 flex 列且自身不滚动', () => {
    expect(SHELL_SUBPAGE_CONTRACT.main).toContain('flex-1');
    expect(SHELL_SUBPAGE_CONTRACT.main).toContain('min-h-0');
    expect(SHELL_SUBPAGE_CONTRACT.main).toContain('flex-col');
    expect(SHELL_SUBPAGE_CONTRACT.main).not.toContain('overflow-y-auto');
  });
  it('滚动兜底层提供 overflow-y-auto，且不含横向内边距', () => {
    expect(SHELL_SUBPAGE_CONTRACT.scrollWrap).toContain('overflow-y-auto');
    expect(SHELL_SUBPAGE_CONTRACT.scrollWrap).not.toMatch(/\bpx-\d/);
    expect(SHELL_SUBPAGE_CONTRACT.scrollWrap).not.toMatch(/\bp[xy]\b/);
  });
  it('min-h-full 包裹层存在，使页面 h-full 可解析', () => {
    expect(SHELL_SUBPAGE_CONTRACT.minFullWrap).toContain('min-h-full');
    expect(SHELL_SUBPAGE_CONTRACT.minFullWrap).toContain('flex-col');
  });
});

describe('mobileNav', () => {
  it('底部导航恰好 5 个触控位（4 Tab + FAB），Tab 定义为 4 个', () => {
    expect(SHELL_TABS).toEqual(['today', 'tasks', 'assistant', 'me']);
    expect(Object.keys(TAB_LABELS)).toHaveLength(4);
  });

  it('竖屏：768px 以下走移动壳层，与 Tailwind md 断点一致', () => {
    expect(isMobileViewport(375)).toBe(true);
    expect(isMobileViewport(767)).toBe(true);
    expect(isMobileViewport(768)).toBe(false);
    expect(isMobileViewport(1440)).toBe(false);
  });

  it('横屏手机（触控 + 短视口）也走移动壳层，不会退回桌面布局', () => {
    // iPhone 15 Pro Max 横屏 932×430；Android 横屏 915×412；华为横屏 896×414
    expect(isMobileViewport(932, true, 430)).toBe(true);
    expect(isMobileViewport(915, true, 412)).toBe(true);
    expect(isMobileViewport(896, true, 414)).toBe(true);
  });

  it('iPad 横屏（高度 ≥768）与桌面短窗口仍走桌面布局', () => {
    expect(isMobileViewport(1024, true, 768)).toBe(false);
    expect(isMobileViewport(1200, false, 400)).toBe(false); // 桌面浏览器把窗口拉矮
  });

  it('横屏媒体查询表达式与判定阈值一致', () => {
    expect(LANDSCAPE_PHONE_QUERY).toBe('(pointer: coarse) and (max-height: 499px)');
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

  it('新增模块（整体业务 / Agent 协作）按子页面承载：高亮「我的」且有返回栏标题', () => {
    for (const p of ['biz', 'agents']) {
      expect(isSubPage(p)).toBe(true);
      expect(pageToTab(p)).toBe('me');
      expect(SUB_PAGE_LABELS[p]).toBeTruthy();
    }
  });

  it('详情类型映射到承载页面', () => {
    expect(pageForDetailType('task')).toBe('tasks');
    expect(pageForDetailType('goal')).toBe('goals');
    expect(pageForDetailType('project')).toBe('projects');
  });
});
