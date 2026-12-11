import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { AppState, Goal, Member, Project, Task } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { dayKey, recognitionMessage } from '@/lib/interactions';
import DemoTodayPage from './DemoTodayPage';
import DemoGoalsPage from './DemoGoalsPage';
import { DemoShell } from './DemoShell';
import { countKpis, dueLabel, ganttBars, parseRecognition } from './DemoBoardData';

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

const ME: Member = {
  id: 'm1', name: '林一舟', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '林',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const OTHER: Member = { ...ME, id: 'm2', name: '周宁', avatar: '周', role: 'member' };
const GOAL: Goal = {
  id: 'g1', title: '客诉率降到 0.8%', description: '', type: 'okr', status: 'in_progress', priority: 'high', parentId: null,
  level: 0, category: '', appType: 'personal', startDate: '2026-01-01', endDate: '2026-12-31', leaderId: 'm2', supporterIds: [],
  tags: [], keyResults: [{ id: 'kr1', title: '客诉 48 小时闭环率', targetValue: 90, currentValue: 86, unit: '%', selected: true }],
  selectedKRIds: [], attachments: [], trackingRecords: [], repeatCycle: 'none', progress: 52, discussionThreadId: null,
  summary: '', teamId: '__default__', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
};
const PROJECT: Project = {
  id: 'p1', title: '天津工厂过程审核', description: '', goalId: 'g1', parentId: null, status: 'in_progress', priority: 'medium',
  startDate: '2026-01-01', endDate: '2026-06-30', leaderId: 'm1', supporterIds: [], tags: [], category: '', appType: 'personal',
  attachments: [], trackingRecords: [], repeatCycle: 'none', taskCount: 1, progress: 70, discussionThreadId: null, summary: '',
  teamId: '__default__', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
};

function task(overrides: Partial<Task>): Task {
  return {
    id: 't1', title: '完成天津过程审核报告', description: '', projectId: 'p1', goalId: 'g1', parentId: null, status: 'todo',
    priority: 'high', leaderId: 'm1', supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null,
    dueDate: dayKey(), reminderDate: null, completedAt: null, subtasks: [], attachments: [], trackingRecords: [],
    repeatCycle: 'none', blockedBy: [], sprintId: null, discussionThreadId: null, summary: '', teamId: '__default__',
    createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', ...overrides,
  };
}

beforeEach(() => {
  mockDispatch.mockClear();
  localStorage.clear();
  setState({
    members: [ME, OTHER], goals: [GOAL], projects: [PROJECT],
    tasks: [task({}), task({ id: 't2', title: '来自微信的来料异常', projectId: null, goalId: null, description: '来源：微信' })],
    currentUser: ME, viewingMemberId: null, currentTeamId: '__default__',
  });
});

// ---------- 纯计算 ----------

describe('DemoBoardData', () => {
  it('顶部四个数字：逾期、今日到期、进行中、已完成，已删除的不算', () => {
    const today = '2026-12-08';
    const tasks = [
      task({ id: 'a', dueDate: '2026-12-07' }),
      task({ id: 'b', dueDate: '2026-12-08' }),
      task({ id: 'c', status: 'in_progress', dueDate: null }),
      task({ id: 'd', status: 'done', dueDate: '2026-12-01' }),
      task({ id: 'e', status: 'cancelled' }),
      task({ id: 'f', dueDate: '2026-12-01', deletedAt: '2026-12-02' }),
    ];
    expect(countKpis(tasks, today)).toEqual({ overdue: 1, dueToday: 1, inProgress: 1, done: 1 });
  });

  it('截止日期的说法：今天、明天、周几；没有截止日期时不显示', () => {
    expect(dueLabel('2026-12-08', '2026-12-08')).toBe('今天');
    expect(dueLabel('2026-12-09', '2026-12-08')).toBe('明天');
    expect(dueLabel('2026-12-10', '2026-12-08')).toBe('周四');
    expect(dueLabel('2026-12-07', '2026-12-08')).toBe('已逾期 1 天');
    expect(dueLabel(null, '2026-12-08')).toBeNull();
  });

  it('甘特图的横向条按计划开始时间错开，长度是进度，不会超出轨道', () => {
    const bars = ganttBars([
      { ...PROJECT, startDate: '2026-01-01', endDate: '2026-03-31', progress: 50 },
      { ...PROJECT, id: 'p2', startDate: '2026-02-01', endDate: '2026-03-31', progress: 80 },
      { ...PROJECT, id: 'p3', startDate: '', endDate: '', progress: 30 },
    ]);
    expect(bars[0]).toEqual({ offset: 0, width: 50 });
    expect(bars[1].offset).toBeGreaterThan(30);
    expect(bars[1].offset + bars[1].width).toBeLessThanOrEqual(100);
    expect(bars[2]).toEqual({ offset: 0, width: 30 });
  });

  it('从认可通知的内容里取出各类文字', () => {
    const message = recognitionMessage({ type: '帮了大忙', recipientName: '林一舟', senderName: '赵小满', note: '报告很清楚', context: { type: 'project', id: 'p1', title: '天津工厂过程审核' } });
    expect(parseRecognition(message)).toEqual({ type: '帮了大忙', recipientName: '林一舟', senderName: '赵小满', contextTitle: '天津工厂过程审核', note: '报告很清楚' });
    expect(parseRecognition('其他通知')).toBeNull();
  });
});

// ---------- 页面 ----------

describe('工作台（DemoTodayPage）', () => {
  it('显示五个标签（工作台合并后没有「后续计划」）和「我的今日」的各张卡片，焦点里是今天的任务', () => {
    render(<DemoTodayPage />);
    for (const text of ['工作台', '我的今日 · 主要部分', '业务现况', '风险智能', '甘特图', '团队']) expect(screen.getByText(text)).toBeTruthy();
    // 「后续计划」并入「我的今日」（开关 wbmerge，默认打开）：标签栏里没有它，取而代之的是「本周和以后」
    expect(screen.queryByRole('button', { name: '后续计划' })).toBeNull();
    expect(screen.getByTestId('week-and-beyond-card')).toBeTruthy();
    for (const text of ['今天的焦点', '伙伴的建议', '收进任何东西', '与我相关', '需要我回应', '收到的认可']) expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getByText('完成天津过程审核报告')).toBeTruthy();
    // 演示在「管理者视角」下不显示「习惯与生活」（myToday 里的 if (S.who === 'me')）
    expect(screen.queryByText('习惯与生活')).toBeNull();
  });

  it('「我的视角」下显示「习惯与生活」：没有习惯时显示一句说明，有习惯时显示圆点和连续天数', () => {
    localStorage.removeItem('tbh-personal-habits-m1');
    localStorage.removeItem('tbh-personal-countdowns-m1');
    setState({ ...mockState, viewingMemberId: 'm1' });
    const empty = render(<DemoTodayPage />);
    expect(screen.getByText('仅本人可见')).toBeTruthy();
    expect(screen.getByText('还没有习惯和倒数日。')).toBeTruthy();
    empty.unmount();

    localStorage.setItem('tbh-personal-habits-m1', JSON.stringify([{ id: 'h1', name: '阅读 20 分钟', target: '每天', checks: [], createdAt: '' }]));
    render(<DemoTodayPage />);
    expect(screen.getByText('阅读 20 分钟')).toBeTruthy();
    expect(screen.getByText('每天 · 连续 0 天')).toBeTruthy();
    // 一周七个圆点，只有今天可以点
    const dots = screen.getAllByRole('button', { name: /^周[一二三四五六日]/ });
    expect(dots).toHaveLength(7);
    expect(dots.filter(dot => !dot.hasAttribute('disabled'))).toHaveLength(1);
  });

  it('焦点里「为了：」后面的目标名称是文字按钮，点开是说明抽屉', () => {
    setState({ ...mockState, viewingMemberId: 'm1' });
    render(<DemoTodayPage />);
    const link = screen.getByRole('button', { name: '客诉率降到 0.8%' });
    expect(link.closest('.why')).toBeTruthy();
    fireEvent.click(link);
    expect(screen.getByText('这件事为了什么')).toBeTruthy();
    expect(screen.getByText('到目标页查看')).toBeTruthy();
  });

  it('勾选焦点里的任务会把它标记为已完成', () => {
    render(<DemoTodayPage />);
    fireEvent.click(screen.getAllByLabelText('完成')[0]);
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'UPDATE_TASK', payload: { id: 't1', updates: { status: 'done' } } });
  });

  it('「收进 TBH」会新建一条今天到期、由我负责的任务；没有内容时只提示', () => {
    render(<DemoTodayPage />);
    fireEvent.click(screen.getByText('收进 TBH'));
    expect(mockDispatch).not.toHaveBeenCalled();
    fireEvent.change(screen.getByPlaceholderText('随手记一句话，或者转发微信、邮件、照片、文档进来'), { target: { value: '把客诉率降到 0.8% 的周报先整理一下' } });
    fireEvent.click(screen.getByText('收进 TBH'));
    const action = mockDispatch.mock.calls.find(call => call[0].type === 'ADD_TASK')?.[0];
    expect(action.payload.title).toBe('把客诉率降到 0.8% 的周报先整理一下');
    expect(action.payload.leaderId).toBe('m1');
    expect(action.payload.dueDate).toBe(dayKey());
    // 内容里出现了目标「客诉率降到 0.8%」的名称，所以归到这个目标上
    expect(action.payload.goalId).toBe('g1');
  });

  it('切到「业务现况」显示各目标的进度，切到「团队」显示负载和互助', () => {
    render(<DemoTodayPage />);
    fireEvent.click(screen.getByText('业务现况'));
    expect(screen.getByText('52%')).toBeTruthy();
    expect(screen.getByText('客诉率降到 0.8%')).toBeTruthy();
    fireEvent.click(screen.getByText('团队'));
    for (const text of ['团队负载', '互助', '本周的认可', '日程与协作']) expect(screen.getByText(text)).toBeTruthy();
  });
});

describe('目标（DemoGoalsPage）', () => {
  it('显示团队目标、负责人和关键结果，并可以写一句进展', () => {
    render(<DemoGoalsPage />);
    expect(screen.getByText(`团队目标（${new Date().getFullYear()} 年度）`)).toBeTruthy();
    expect(screen.getByText('负责人 周宁 · 关键结果：客诉 48 小时闭环率')).toBeTruthy();
    // 管理者视角：显示说明卡片，不显示「我的目标」
    expect(screen.getByText('管理者能看到什么')).toBeTruthy();
    expect(screen.queryByText('我的目标')).toBeNull();
    fireEvent.change(screen.getByLabelText('写一句进展或困难'), { target: { value: '审核完成 70%' } });
    fireEvent.click(screen.getByText('发布'));
    const action = mockDispatch.mock.calls.find(call => call[0].type === 'ADD_COMMENT')?.[0];
    expect(action.payload).toMatchObject({ itemId: 'g1', itemType: 'goal', memberId: 'm1', content: '审核完成 70%' });
  });

  it('「我的视角」显示「我的目标」；「指标」显示目标进度', () => {
    setState({ ...mockState, viewingMemberId: 'm1' });
    const { unmount } = render(<DemoGoalsPage />);
    expect(screen.getByText('我的目标')).toBeTruthy();
    expect(screen.queryByText('管理者能看到什么')).toBeNull();
    unmount();

    // 回到管理者视角：全部目标都在可见范围里
    setState({ ...mockState, viewingMemberId: null });
    render(<DemoGoalsPage />);
    fireEvent.click(screen.getByText('指标（原管理中心的 KPI）'));
    expect(screen.getByText('团队指标')).toBeTruthy();
    expect(screen.getByText('客诉 48 小时闭环率 目标 90%')).toBeTruthy();
  });

  it('打开「方向一栏」后显示三张卡片和引导入口', () => {
    render(<DemoGoalsPage />);
    expect(screen.queryByText('用引导工具修改')).toBeNull();
    fireEvent.click(screen.getByRole('switch'));
    for (const text of ['愿景', '价值观', '三年战略', '用引导工具修改']) expect(screen.getByText(text)).toBeTruthy();
  });
});

describe('外壳的默认视角（DemoShell）', () => {
  const viewActions = () => mockDispatch.mock.calls.map(call => call[0]).filter(action => action.type === 'SET_VIEWING_MEMBER');

  it('进入优化布局时处在团队整体视图，就改成只看本人；离开时恢复', () => {
    const view = render(<DemoShell currentPage="goals" onPageChange={() => {}}>x</DemoShell>);
    expect(viewActions()).toEqual([{ type: 'SET_VIEWING_MEMBER', payload: 'm1' }]);
    view.unmount();
    expect(viewActions()).toEqual([{ type: 'SET_VIEWING_MEMBER', payload: 'm1' }, { type: 'SET_VIEWING_MEMBER', payload: null }]);
  });

  it('已经在查看某位成员时保持原样；用户切到「管理者视角」后不会被改回来', () => {
    setState({ ...mockState, viewingMemberId: 'm2' });
    const other = render(<DemoShell currentPage="goals" onPageChange={() => {}}>x</DemoShell>);
    expect(viewActions()).toEqual([]);
    other.unmount();
    mockDispatch.mockClear();

    // 回到团队整体视图后重新进入；让模拟的 dispatch 真的更新查看对象，模拟用户在侧栏切换视角
    setState({ ...mockState, viewingMemberId: null });
    mockDispatch.mockImplementation((action: { type: string; payload?: string | null }) => {
      if (action.type === 'SET_VIEWING_MEMBER') mockState = { ...mockState, viewingMemberId: action.payload ?? null };
    });
    render(<DemoShell currentPage="goals" onPageChange={() => {}}>x</DemoShell>);
    // 侧栏里的「管理者视角」按钮（目标页的说明卡片里也有这几个字）
    fireEvent.click(screen.getAllByText('管理者视角')[0]);
    expect(viewActions()).toEqual([{ type: 'SET_VIEWING_MEMBER', payload: 'm1' }, { type: 'SET_VIEWING_MEMBER', payload: null }]);
  });
});
