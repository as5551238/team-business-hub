/**
 * 工作台「AI对话」页签右侧的面板（对话式工作台）
 * - 四象限在原地显示本人任务的缩略表，点某一格展开，点任务打开详情
 * - 晨间聚焦、报告打开就有不依赖 AI 服务的内容，不需要点「刷新」
 * - 风险分析按规则判断，只对管理员显示
 * - 「个人聚焦与可见范围」开关关闭时，与原来完全一致
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import type { AppState, Member, Task } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { ConversationalDashboard } from './ConversationalDashboard';

// 对话区（调用 AI 服务）不在本测试范围内，替换成占位内容
vi.mock('@/components/AiHomepageChat', () => ({
  AiHomepageChat: () => <div data-testid="chat-stub" />,
}));

// ---------- 模拟 store ----------

const mockDispatch = vi.fn();
let mockState: AppState;

function setState(partial: Partial<AppState>) {
  mockState = ensureAppStateDefaults({ members: [], ...partial } as AppState);
}

vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: mockDispatch }),
}));

// ---------- 测试数据 ----------

const ADMIN: Member = {
  id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '张',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const MEMBER: Member = { ...ADMIN, id: 'li', name: '李聪', avatar: '李', role: 'member' };

const iso = (offsetDays: number) => {
  const d = new Date(); d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `任务${id}`, description: '', projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium',
  leaderId: 'li', supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: iso(3), reminderDate: null,
  completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
  discussionThreadId: null, summary: '', teamId: '__default__', createdAt: iso(-30), updatedAt: iso(-1), ...extra,
});

function listenOpenDetail() {
  const got: { itemId: string; itemType: string }[] = [];
  const handler = (e: Event) => { got.push((e as CustomEvent).detail); };
  window.addEventListener('tbh-open-detail', handler);
  return { got, stop: () => window.removeEventListener('tbh-open-detail', handler) };
}

beforeEach(() => {
  cleanup();
  localStorage.clear();
  setMaster(true);
  setFeature('focus', true);
  setState({
    members: [ADMIN, MEMBER], currentUser: MEMBER, viewingMemberId: 'li',
    tasks: [
      task('mine-urgent', { priority: 'urgent' }), task('mine-today', { dueDate: iso(0) }), task('mine-late', { dueDate: iso(0) }),
      task('mine-later', { dueDate: iso(0) }), task('mine-other', { dueDate: iso(5) }),
      task('others', { leaderId: 'boss' }),
    ],
  });
});
afterEach(() => { setFeature('focus', true); });

describe('四象限', () => {
  it('点「四象限」直接看到本人任务的四象限缩略表，里面没有别人的任务', () => {
    render(<ConversationalDashboard />);
    fireEvent.click(screen.getByRole('button', { name: '四象限' }));
    expect(screen.getByTestId('my-quadrant')).toBeTruthy();
    expect(screen.getByTestId('quadrant-紧急重要').textContent).toContain('任务mine-urgent');
    expect(screen.queryByText('任务others')).toBeNull();
    expect(screen.queryByText('请切换到任务页面的四象限模式查看完整交互')).toBeNull();
  });

  it('缩略表每格最多显示 3 条；点某一格展开这一格的全部任务；点任务请求打开详情', () => {
    const listener = listenOpenDetail();
    render(<ConversationalDashboard />);
    fireEvent.click(screen.getByRole('button', { name: '四象限' }));
    const cell = screen.getByTestId('quadrant-紧急不重要');
    expect(withinCount(cell, 'quadrant-task')).toBe(3);
    expect(cell.textContent).toContain('还有 1 项');
    fireEvent.click(cell);
    expect(withinCount(cell, 'quadrant-task')).toBe(4);
    expect(screen.getByTestId('quadrant-expanded-note').textContent).toContain('已展开「紧急不重要」：4 项任务');
    fireEvent.click(withinCell(cell, 'quadrant-task')[0]);
    expect(listener.got).toEqual([{ itemId: 'mine-today', itemType: 'task' }]);
    listener.stop();
  });

  it('开关关闭时保持原样：只显示一句提示，不显示任务', () => {
    setFeature('focus', false);
    render(<ConversationalDashboard />);
    fireEvent.click(screen.getByRole('button', { name: '四象限' }));
    expect(screen.queryByTestId('my-quadrant')).toBeNull();
    expect(screen.getByText('请切换到任务页面的四象限模式查看完整交互')).toBeTruthy();
  });
});

describe('晨间聚焦', () => {
  it('打开就有不依赖 AI 服务的内容，不需要点「刷新」；只显示本人的任务', async () => {
    render(<ConversationalDashboard />);
    fireEvent.click(screen.getByRole('button', { name: '晨间聚焦' }));
    await waitFor(() => expect(screen.getAllByTestId('briefing-focus-item').length).toBeGreaterThan(0));
    expect(screen.queryByText('点击刷新生成晨间聚焦')).toBeNull();
    const items = screen.getAllByTestId('briefing-focus-item').map(el => el.textContent);
    expect(items.some(text => text?.includes('任务mine-today'))).toBe(true);
    expect(items.some(text => text?.includes('任务others'))).toBe(false);
    // 自动准备的内容不标成 AI 建议
    expect(screen.getByTestId('briefing-suggestion').textContent).toContain('今日建议');
    expect(screen.getByText('我的动态')).toBeTruthy();
    // 原来的两个按钮都还在
    expect(screen.getByRole('button', { name: /刷新/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /AI增强/ })).toBeTruthy();
  });

  it('今日聚焦里的任务可以点开', async () => {
    const listener = listenOpenDetail();
    render(<ConversationalDashboard />);
    fireEvent.click(screen.getByRole('button', { name: '晨间聚焦' }));
    await waitFor(() => expect(screen.getAllByTestId('briefing-focus-item').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByTestId('briefing-focus-item')[0]);
    expect(listener.got[0]).toMatchObject({ itemType: 'task' });
    listener.stop();
  });

  it('开关关闭时保持原样：需要点「刷新」才生成', () => {
    setFeature('focus', false);
    render(<ConversationalDashboard />);
    fireEvent.click(screen.getByRole('button', { name: '晨间聚焦' }));
    expect(screen.getByText('点击刷新生成晨间聚焦')).toBeTruthy();
  });
});

describe('报告', () => {
  it('打开就有不依赖 AI 服务的内容，不需要点「刷新」', async () => {
    setState({
      ...mockState,
      // 周报按「更新时间」统计本周完成的任务，所以更新时间也用当前时间
      tasks: [task('done1', { status: 'done', completedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }), task('others-done', { leaderId: 'boss', status: 'done', completedAt: new Date().toISOString(), updatedAt: new Date().toISOString() })],
    });
    render(<ConversationalDashboard />);
    fireEvent.click(screen.getByRole('button', { name: '报告' }));
    expect(await screen.findByText('本周概述')).toBeTruthy();
    expect(screen.queryByText('点击刷新生成本周周报')).toBeNull();
    // 只统计本人的任务
    expect(screen.getByText(/本周完成1项任务/)).toBeTruthy();
    expect(screen.getByText('我的贡献')).toBeTruthy();
    expect(screen.queryByText('团队贡献')).toBeNull();
    expect(screen.getByRole('button', { name: /刷新/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /AI增强/ })).toBeTruthy();
  });

  it('开关关闭时保持原样：需要点「刷新」才生成', () => {
    setFeature('focus', false);
    render(<ConversationalDashboard />);
    fireEvent.click(screen.getByRole('button', { name: '报告' }));
    expect(screen.getByText('点击刷新生成本周周报')).toBeTruthy();
  });
});

describe('风险分析', () => {
  it('员工和经理看不到「风险」页签', () => {
    render(<ConversationalDashboard />);
    expect(screen.queryByRole('button', { name: '风险' })).toBeNull();
    expect(screen.getByRole('button', { name: '今日' })).toBeTruthy();
  });

  it('管理员：按规则列出逾期等风险，点一条任务可以打开详情', () => {
    const listener = listenOpenDetail();
    setState({ ...mockState, currentUser: ADMIN, viewingMemberId: null, tasks: [task('late', { dueDate: iso(-3) }), task('blocked', { status: 'blocked' })] });
    render(<ConversationalDashboard />);
    fireEvent.click(screen.getByRole('button', { name: '风险' }));
    const items = screen.getAllByTestId('rule-risk-item');
    expect(items.map(el => el.getAttribute('data-kind'))).toEqual(['overdue', 'blocked']);
    expect(items[0].textContent).toContain('「任务late」已逾期 3 天');
    fireEvent.click(items[0]);
    expect(listener.got).toEqual([{ itemId: 'late', itemType: 'task' }]);
    listener.stop();
  });

  it('开关关闭时保持原样：所有人都有「风险」页签，内容是原来的提示', () => {
    setFeature('focus', false);
    render(<ConversationalDashboard />);
    fireEvent.click(screen.getByRole('button', { name: '风险' }));
    expect(screen.queryByTestId('rule-risk-panel')).toBeNull();
    expect(screen.getByText(/对AI说"分析风险"即可获取风险报告/)).toBeTruthy();
  });
});

describe('今日面板', () => {
  it('逾期任务和今天到期的任务可以点开；只显示本人的任务', () => {
    const listener = listenOpenDetail();
    render(<ConversationalDashboard />);
    const rows = screen.getAllByTestId('today-task-row');
    expect(rows.map(el => el.textContent)).toEqual(['任务mine-today', '任务mine-late', '任务mine-later']);
    fireEvent.click(rows[1]);
    expect(listener.got).toEqual([{ itemId: 'mine-late', itemType: 'task' }]);
    listener.stop();
    expect(screen.queryByText('任务others')).toBeNull();
  });

  it('开关关闭时保持原样：条目只展示，点了不会请求打开详情', () => {
    setFeature('focus', false);
    const listener = listenOpenDetail();
    render(<ConversationalDashboard />);
    expect(screen.queryByTestId('today-task-row')).toBeNull();
    fireEvent.click(screen.getByText('任务mine-today'));
    expect(listener.got).toEqual([]);
    listener.stop();
  });

  describe('凌晨时段', () => {
    afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

    beforeEach(() => {
      // 固定在北京时间 2026-12-16 00:30。这一刻世界时的日期还是 12 月 15 日，所以「今天」必须按本地日期算
      vi.stubEnv('TZ', 'Asia/Shanghai');
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-15T16:30:00Z'));
    });

    it('北京时间凌晨 0 点 30 分：今天到期的任务显示在「今日到期」里，昨天的算逾期', () => {
      // 测试运行环境的时区确实是北京时间，否则这个用例说明不了问题
      expect(new Date().getTimezoneOffset()).toBe(-480);
      setState({
        ...mockState,
        tasks: [task('due-today', { dueDate: '2026-12-16' }), task('due-yesterday', { dueDate: '2026-12-15' }), task('due-tomorrow', { dueDate: '2026-12-17' })],
      });
      render(<ConversationalDashboard />);
      const rows = screen.getAllByTestId('today-task-row');
      expect(rows.map(el => el.textContent)).toEqual(['任务due-yesterday', '任务due-today']);
      expect(screen.queryByText('任务due-tomorrow')).toBeNull();
    });
  });
});

// 小工具：在某个象限里数任务按钮
function withinCell(cell: HTMLElement, testId: string) {
  return Array.from(cell.querySelectorAll(`[data-testid="${testId}"]`)) as HTMLElement[];
}
function withinCount(cell: HTMLElement, testId: string) {
  return withinCell(cell, testId).length;
}
