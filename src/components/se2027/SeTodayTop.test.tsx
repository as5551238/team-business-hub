/**
 * 施耐德2027 在工作台里的三个图层：横幅、成长面板、快捷入口。
 * - 没有选施耐德2027 时什么都不显示；选了之后按各自的开关显示
 * - 横幅里的数字只统计与当前用户有关的任务
 * - 成长面板只有本人可见：管理员正在查看某位成员时不显示
 * - 点快捷入口会跳到对应的页面
 * 数据来源用测试里准备的数据替换，不连接任何外部服务。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { todayISO } from '@/lib/assistant/core';
import { setThemeLayer } from '@/lib/themeLayers';

const mocks = vi.hoisted(() => ({ dispatch: vi.fn() }));

interface FakeTask { id: string; title: string; status: string; dueDate: string | null; leaderId?: string | null; supporterIds?: string[]; completedAt?: string | null }
interface FakeState {
  currentUser: { id: string; name: string; nickname?: string; role: string } | null;
  tasks: FakeTask[];
  comments: { id: string; mentionedMemberIds: string[]; isRead: boolean }[];
  notifications: never[];
}

const TODAY = todayISO();
const yesterday = new Date(Date.now() - 86400000);
const past = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;

let mockState: FakeState;

vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: mocks.dispatch }),
}));

import { SeTodayMobileAfter, SeTodayMobileBefore, SeTodayTop } from './SeTodayTop';

function useSe27() {
  localStorage.setItem('tbh-theme', 'se2027');
}
function useDefaultTheme() {
  localStorage.setItem('tbh-theme', 'light');
}
const has = (testId: string) => !!document.querySelector(`[data-testid="${testId}"]`);

beforeEach(() => {
  localStorage.clear();
  useDefaultTheme();
  for (const key of ['nav', 'band', 'growth', 'hub', 'charts'] as const) setThemeLayer(key, true);
  mockState = {
    currentUser: { id: 'u1', name: '张五洲', role: 'member' },
    tasks: [
      { id: 't1', title: '客户投诉复盘', status: 'todo', dueDate: past, leaderId: 'u1', supporterIds: [] },
      { id: 't2', title: '来料检验安排', status: 'todo', dueDate: TODAY, leaderId: 'u1', supporterIds: [] },
      { id: 't3', title: '别人的任务', status: 'todo', dueDate: past, leaderId: 'u2', supporterIds: [] },
      { id: 't4', title: '更新检验标准', status: 'done', dueDate: past, leaderId: 'u1', supporterIds: [], completedAt: new Date().toISOString() },
    ],
    comments: [
      { id: 'c1', mentionedMemberIds: ['u1'], isRead: false },
      { id: 'c2', mentionedMemberIds: ['u1'], isRead: true },
      { id: 'c3', mentionedMemberIds: ['u9'], isRead: false },
    ],
    notifications: [],
  };
});
afterEach(() => { cleanup(); localStorage.clear(); });

describe('没有选施耐德2027 时', () => {
  it('电脑端和手机端都不显示任何施耐德2027 的内容', () => {
    const { container } = render(<SeTodayTop onNavigate={() => undefined} />);
    expect(container.textContent).toBe('');
    cleanup();
    const before = render(<SeTodayMobileBefore />);
    expect(before.container.textContent).toBe('');
    cleanup();
    const after = render(<SeTodayMobileAfter onNavigate={() => undefined} />);
    expect(after.container.textContent).toBe('');
  });
});

describe('选了施耐德2027 之后（电脑端）', () => {
  it('显示横幅、成长面板和五栏快捷入口', () => {
    useSe27();
    render(<SeTodayTop onNavigate={() => undefined} />);
    expect(has('se27-band')).toBe(true);
    expect(has('se27-growth')).toBe(true);
    expect(has('se27-hub-card')).toBe(true);
    expect(document.querySelectorAll('.se27-hub > div')).toHaveLength(5);
  });

  it('横幅里的数字只统计与本人有关的任务：1 项逾期、1 项今天到期、1 条未读的提及；别人的任务不算', () => {
    useSe27();
    render(<SeTodayTop onNavigate={() => undefined} />);
    const overdue = screen.getByTestId('se27-band-overdue').textContent || '';
    expect(overdue).toContain('1 项已逾期');
    expect(overdue).toContain('客户投诉复盘');
    expect(screen.getByTestId('se27-band-today').textContent).toContain('1 项今天到期');
    expect(screen.getByTestId('se27-band-points').textContent).toContain('1 条提到我的内容还没有看');
    expect(screen.getByTestId('se27-band-points').textContent).not.toContain('别人的任务');
  });

  it('没有逾期和今天到期的事项时，横幅如实说明', () => {
    useSe27();
    mockState.tasks = [mockState.tasks[3]];
    render(<SeTodayTop onNavigate={() => undefined} />);
    const points = screen.getByTestId('se27-band-points').textContent || '';
    expect(points).toContain('没有逾期的事项');
    expect(points).toContain('今天没有到期的事项');
    expect(has('se27-band-overdue')).toBe(false);
  });

  it('成长面板有六个数据格，并标明仅本人可见', () => {
    useSe27();
    render(<SeTodayTop onNavigate={() => undefined} />);
    const panel = screen.getByTestId('se27-growth');
    expect(within(panel).getAllByTestId(/se27-tile-/).length).toBe(6);
    expect(screen.getByTestId('se27-growth-private').textContent).toBe('仅本人可见');
    expect(within(panel).getByText('本周完成').textContent).toBe('本周完成');
  });

  it('每一层可以单独关闭：关闭后对应内容消失，其余内容保留', () => {
    useSe27();
    setThemeLayer('band', false);
    const { container } = render(<SeTodayTop onNavigate={() => undefined} />);
    expect(has('se27-band')).toBe(false);
    expect(has('se27-growth')).toBe(true);
    expect(has('se27-hub-card')).toBe(true);
    cleanup();
    setThemeLayer('growth', false);
    render(<SeTodayTop onNavigate={() => undefined} />);
    expect(has('se27-growth')).toBe(false);
    expect(container.textContent).not.toContain('仅本人可见');
    cleanup();
    setThemeLayer('hub', false);
    expect(render(<SeTodayTop onNavigate={() => undefined} />).container.textContent).toBe('');
  });

  it('管理员正在查看某位成员时，不显示成长面板（那是成员本人的数据）', () => {
    useSe27();
    setThemeLayer('band', false);
    setThemeLayer('hub', false);
    render(<SeTodayTop onNavigate={() => undefined} viewingOther />);
    expect(has('se27-growth')).toBe(false);
  });

  it('点快捷入口会跳到对应的页面', () => {
    useSe27();
    const onNavigate = vi.fn();
    render(<SeTodayTop onNavigate={onNavigate} />);
    fireEvent.click(screen.getByRole('button', { name: '进行中的项目' }));
    expect(onNavigate).toHaveBeenCalledWith('projects');
    fireEvent.click(screen.getByRole('button', { name: '质量问题库' }));
    expect(onNavigate).toHaveBeenCalledWith('knowledge');
    // 「成长」一栏指向本页的成长面板，不跳转
    fireEvent.click(screen.getByRole('button', { name: '成长值与等级' }));
    expect(onNavigate).toHaveBeenCalledTimes(2);
  });

  it('本机的成长数据损坏时也能正常显示，按 0 处理', () => {
    useSe27();
    localStorage.setItem('tbh-growth', '{损坏的内容');
    render(<SeTodayTop onNavigate={() => undefined} />);
    expect(screen.getByTestId('se27-tile-成长值').textContent).toBe('0');
  });
});

describe('选了施耐德2027 之后（手机端）', () => {
  it('原有内容之前显示横幅，原有内容之后显示一行五个入口和成长面板', () => {
    useSe27();
    render(<SeTodayMobileBefore onOpenTasks={() => undefined} />);
    expect(has('se27-band')).toBe(true);
    expect(has('se27-growth')).toBe(false);
    cleanup();
    render(<SeTodayMobileAfter onNavigate={() => undefined} />);
    expect(has('se27-mobile-after')).toBe(true);
    expect(document.querySelectorAll('.se27-hub-mini button')).toHaveLength(5);
    expect(has('se27-growth')).toBe(true);
  });

  it('手机端的入口可以点击跳转；对应的图层关闭后不显示', () => {
    useSe27();
    const onNavigate = vi.fn();
    render(<SeTodayMobileAfter onNavigate={onNavigate} />);
    fireEvent.click(screen.getByRole('button', { name: '任务' }));
    expect(onNavigate).toHaveBeenCalledWith('tasks');
    cleanup();
    setThemeLayer('band', false);
    setThemeLayer('hub', false);
    setThemeLayer('growth', false);
    expect(render(<SeTodayMobileBefore />).container.textContent).toBe('');
    expect(render(<SeTodayMobileAfter onNavigate={onNavigate} />).container.textContent).toBe('');
  });
});
