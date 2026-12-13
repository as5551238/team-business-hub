/**
 * 施耐德2027 在工作台里的三个图层：横幅、成长面板、快捷入口。
 * - 没有选施耐德2027 时什么都不显示；选了之后按各自的开关显示
 * - 横幅里的数字只统计与当前用户有关的任务；「今日完成」按本地日期计算
 * - 成长面板只有本人可见：管理员正在查看某位成员时不显示，指向它的「成长」入口也一并隐藏
 * - 点快捷入口会跳到对应的页面
 * 数据来源用测试里准备的数据替换，不连接任何外部服务。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { todayISO } from '@/lib/assistant/core';
import { setThemeLayer } from '@/lib/themeLayers';
import { setPersonalDataOwner } from '@/lib/assistant/personal';
import { recordPartnerTalk } from '@/lib/assistant/partnerTalks';

const mocks = vi.hoisted(() => ({ dispatch: vi.fn() }));

interface FakeTask { id: string; title: string; status: string; dueDate: string | null; leaderId?: string | null; supporterIds?: string[]; completedAt?: string | null }
interface FakeState {
  currentUser: { id: string; name: string; nickname?: string; role: string } | null;
  viewingMemberId: string | null;
  tasks: FakeTask[];
  comments: { id: string; mentionedMemberIds: string[]; isRead: boolean }[];
  notifications: never[];
  notes: { id: string; title: string; folder: string; category: string; tags: string[]; createdBy: string; deletedAt?: string | null }[];
}

/** 本地时间的某一天某一时刻，换算成任务保存完成时间用的世界时写法 */
const completedAtLocal = (dayOffset: number, hour: number, minute: number) => {
  const base = new Date();
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + dayOffset, hour, minute).toISOString();
};
const dayOffsetISO = (offset: number) => {
  const base = new Date();
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const TODAY = todayISO();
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
const noop = () => undefined;

beforeEach(() => {
  localStorage.clear();
  useDefaultTheme();
  for (const key of ['nav', 'band', 'growth', 'hub', 'charts'] as const) setThemeLayer(key, true);
  mockState = {
    currentUser: { id: 'u1', name: '张五洲', role: 'member' },
    viewingMemberId: 'u1',
    tasks: [
      { id: 't1', title: '客户投诉复盘', status: 'todo', dueDate: dayOffsetISO(-1), leaderId: 'u1', supporterIds: [] },
      { id: 't2', title: '来料检验安排', status: 'todo', dueDate: TODAY, leaderId: 'u1', supporterIds: [] },
      { id: 't3', title: '别人的任务', status: 'todo', dueDate: dayOffsetISO(-1), leaderId: 'u2', supporterIds: [] },
      { id: 't4', title: '更新检验标准', status: 'done', dueDate: dayOffsetISO(-1), leaderId: 'u1', supporterIds: [], completedAt: completedAtLocal(0, 9, 0) },
    ],
    comments: [
      { id: 'c1', mentionedMemberIds: ['u1'], isRead: false },
      { id: 'c2', mentionedMemberIds: ['u1'], isRead: true },
      { id: 'c3', mentionedMemberIds: ['u9'], isRead: false },
    ],
    notifications: [],
    notes: [],
  };
  setPersonalDataOwner('u1');
});
afterEach(() => { cleanup(); localStorage.clear(); vi.useRealTimers(); });

describe('没有选施耐德2027 时', () => {
  it('电脑端和手机端都不显示任何施耐德2027 的内容', () => {
    expect(render(<SeTodayTop onNavigate={noop} />).container.textContent).toBe('');
    cleanup();
    expect(render(<SeTodayMobileBefore />).container.textContent).toBe('');
    cleanup();
    expect(render(<SeTodayMobileAfter onNavigate={noop} />).container.textContent).toBe('');
  });
});

describe('选了施耐德2027 之后（电脑端）', () => {
  it('显示横幅、成长面板和五栏快捷入口', () => {
    useSe27();
    render(<SeTodayTop onNavigate={noop} />);
    expect(has('se27-band')).toBe(true);
    expect(has('se27-growth')).toBe(true);
    expect(has('se27-hub-card')).toBe(true);
    expect(document.querySelectorAll('.se27-hub > div')).toHaveLength(5);
  });

  it('横幅里的数字只统计与本人有关的任务：1 项逾期、1 项今天到期、1 条未读的提及；别人的任务不算', () => {
    useSe27();
    render(<SeTodayTop onNavigate={noop} />);
    const overdue = screen.getByTestId('se27-band-overdue').textContent || '';
    expect(overdue).toContain('1 项已逾期');
    expect(overdue).toContain('客户投诉复盘');
    expect(screen.getByTestId('se27-band-today').textContent).toContain('1 项今天到期');
    const points = screen.getByTestId('se27-band-points').textContent || '';
    expect(points).toContain('1 条提到我的内容还没有看');
    expect(points).not.toContain('别人的任务');
    expect(screen.getByTestId('se27-band-points').querySelectorAll('li')).toHaveLength(3);
  });

  it('没有逾期和今天到期的事项时，横幅如实说明', () => {
    useSe27();
    mockState.tasks = [mockState.tasks[3]];
    mockState.comments = [];
    render(<SeTodayTop onNavigate={noop} />);
    const points = screen.getByTestId('se27-band-points').textContent || '';
    expect(points).toContain('没有逾期的事项');
    expect(points).toContain('今天没有到期的事项');
    expect(points).toContain('没有还没看的提及');
    expect(has('se27-band-overdue')).toBe(false);
  });

  it('成长面板有六个数据格，数字来自本人完成的任务；并标明仅本人可见', () => {
    useSe27();
    render(<SeTodayTop onNavigate={noop} />);
    const panel = screen.getByTestId('se27-growth');
    expect(within(panel).getAllByTestId(/^se27-tile-/)).toHaveLength(6);
    expect(screen.getByTestId('se27-growth-private').textContent).toBe('仅本人可见');
    expect(screen.getByTestId('se27-tile-本周做成的事').textContent).toBe('1');
    // 别人完成的任务不计入
    mockState.tasks = [...mockState.tasks, { id: 't9', title: '别人做完的', status: 'done', dueDate: null, leaderId: 'u2', supporterIds: [], completedAt: completedAtLocal(0, 8, 0) }];
    cleanup();
    render(<SeTodayTop onNavigate={noop} />);
    expect(screen.getByTestId('se27-tile-本周做成的事').textContent).toBe('1');
  });

  it('「今日完成」按本地日期计算：今天凌晨完成的算今天，昨天深夜完成的不算', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 12, 1, 0));
    useSe27();
    mockState.tasks = [
      { id: 'a', title: '今天零点半完成', status: 'done', dueDate: null, leaderId: 'u1', supporterIds: [], completedAt: completedAtLocal(0, 0, 30) },
      { id: 'b', title: '昨天深夜完成', status: 'done', dueDate: null, leaderId: 'u1', supporterIds: [], completedAt: completedAtLocal(-1, 23, 30) },
      { id: 'c', title: '今天到期', status: 'todo', dueDate: todayISO(), leaderId: 'u1', supporterIds: [] },
    ];
    render(<SeTodayTop onNavigate={noop} />);
    expect(screen.getByTestId('se27-ring-num').textContent).toBe('1/1');
  });

  it('完成环：进度为 0 时不画绿色弧线；有进度时才画', () => {
    useSe27();
    mockState.tasks = mockState.tasks.filter(task => task.status !== 'done');
    render(<SeTodayTop onNavigate={noop} />);
    expect(screen.getByTestId('se27-ring-num').textContent).toBe('0/2');
    expect(document.querySelectorAll('[data-testid="se27-band"] circle[stroke="#3dcd58"]')).toHaveLength(0);
    cleanup();
    mockState.tasks.push({ id: 'd', title: '今天完成', status: 'done', dueDate: null, leaderId: 'u1', supporterIds: [], completedAt: completedAtLocal(0, 9, 0) });
    render(<SeTodayTop onNavigate={noop} />);
    expect(document.querySelectorAll('[data-testid="se27-band"] circle[stroke="#3dcd58"]')).toHaveLength(1);
  });

  it('每一层可以单独关闭：关闭后对应内容消失，其余内容保留', () => {
    useSe27();
    setThemeLayer('band', false);
    render(<SeTodayTop onNavigate={noop} />);
    expect(has('se27-band')).toBe(false);
    expect(has('se27-growth')).toBe(true);
    expect(has('se27-hub-card')).toBe(true);
    cleanup();
    setThemeLayer('growth', false);
    render(<SeTodayTop onNavigate={noop} />);
    expect(has('se27-growth')).toBe(false);
    expect(document.body.textContent).not.toContain('仅本人可见');
    cleanup();
    setThemeLayer('hub', false);
    expect(render(<SeTodayTop onNavigate={noop} />).container.textContent).toBe('');
  });

  it('管理员正在查看某位成员时，不显示成长面板（那是成员本人的数据），「成长」入口也一并隐藏', () => {
    useSe27();
    mockState.viewingMemberId = 'u2';
    render(<SeTodayTop onNavigate={noop} />);
    expect(has('se27-growth')).toBe(false);
    expect(has('se27-band')).toBe(true);
    expect(document.querySelectorAll('.se27-hub > div')).toHaveLength(4);
    expect(screen.queryByRole('button', { name: '成长值与等级' })).toBeNull();
    cleanup();
    // 查看自己时照常显示
    mockState.viewingMemberId = 'u1';
    render(<SeTodayTop onNavigate={noop} />);
    expect(has('se27-growth')).toBe(true);
    expect(document.querySelectorAll('.se27-hub > div')).toHaveLength(5);
  });

  it('成长面板这一层关闭时，快捷入口里没有「成长」一栏（不留点了没有反应的入口）', () => {
    useSe27();
    setThemeLayer('growth', false);
    render(<SeTodayTop onNavigate={noop} />);
    expect(document.querySelectorAll('.se27-hub > div')).toHaveLength(4);
    expect(screen.queryByRole('button', { name: '本周做成的事' })).toBeNull();
  });

  it('点快捷入口会跳到对应的页面；「成长」一栏滚动到本页的成长面板，不跳转', () => {
    useSe27();
    const onNavigate = vi.fn();
    render(<SeTodayTop onNavigate={onNavigate} />);
    fireEvent.click(screen.getByRole('button', { name: '进行中的项目' }));
    expect(onNavigate).toHaveBeenCalledWith('projects');
    fireEvent.click(screen.getByRole('button', { name: '质量问题库' }));
    expect(onNavigate).toHaveBeenCalledWith('knowledge');
    fireEvent.click(screen.getByRole('button', { name: '成长值与等级' }));
    expect(onNavigate).toHaveBeenCalledTimes(2);
  });

  it('横幅上的主按钮跳到任务中心', () => {
    useSe27();
    const onNavigate = vi.fn();
    render(<SeTodayTop onNavigate={onNavigate} />);
    fireEvent.click(screen.getByTestId('se27-band-go'));
    expect(onNavigate).toHaveBeenCalledWith('tasks');
  });

  it('六个数据格与演示一致：成长值、本周做成的事、连续专注、学习笔记、收到的感谢、与伙伴对话', () => {
    // 把「现在」固定在周三：下面用到「今天」「昨天」完成的任务，而「本周」从周一起算，
    // 不固定日期的话，周一运行时「昨天」属于上一周，数字就不同了
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 16, 10, 0));
    useSe27();
    mockState.tasks[3].completedAt = completedAtLocal(0, 9, 0);
    mockState.tasks.push({ id: 'y', title: '昨天完成', status: 'done', dueDate: null, leaderId: 'u1', supporterIds: [], completedAt: completedAtLocal(-1, 10, 0) });
    mockState.notes = [
      { id: 'n1', title: 'SPC 笔记', folder: '学习', category: '', tags: [], createdBy: 'u1' },
      { id: 'n2', title: '别人的笔记', folder: '学习', category: '', tags: [], createdBy: 'u2' },
      { id: 'n3', title: '带学习标签', folder: '工作', category: '', tags: ['学习'], createdBy: 'u1' },
      { id: 'n4', title: '工作笔记', folder: '工作', category: '质量', tags: [], createdBy: 'u1' },
      { id: 'n5', title: '已删除的学习笔记', folder: '学习', category: '', tags: [], createdBy: 'u1', deletedAt: '2026-12-01T00:00:00.000Z' },
      { id: 'n6', title: '另一种标记的已删除笔记', folder: '学习', category: '', tags: ['del:1733900000000'], createdBy: 'u1' },
    ];
    recordPartnerTalk(); recordPartnerTalk(); recordPartnerTalk();
    render(<SeTodayTop onNavigate={noop} />);
    const tile = (label: string) => screen.getByTestId(`se27-tile-${label}`).textContent;
    // 数字和单位是相邻的两个元素，数据格里显示的是数字
    expect(tile('本周做成的事')).toBe('2');
    expect(tile('连续专注')).toBe('2');
    expect(tile('学习笔记')).toBe('2');
    expect(tile('与伙伴对话')).toBe('3');
    expect(screen.getByTestId('se27-tile-本周做成的事').nextElementSibling?.textContent).toBe('件');
  });

  it('有新的伙伴对话后，「与伙伴对话」的数字随即更新', () => {
    useSe27();
    render(<SeTodayTop onNavigate={noop} />);
    expect(screen.getByTestId('se27-tile-与伙伴对话').textContent).toBe('0');
    act(() => { recordPartnerTalk(); });
    expect(screen.getByTestId('se27-tile-与伙伴对话').textContent).toBe('1');
  });

  it('连续专注：连续每天都有完成任务才累加，中断后从头算；今天还没完成时从昨天往前数', () => {
    useSe27();
    // 昨天、前天各完成一件（今天还没有完成）；更早的 5 天前虽然也完成过，但中间断了，不算进连续天数
    mockState.tasks = [
      { id: 'a', title: '昨天', status: 'done', dueDate: null, leaderId: 'u1', supporterIds: [], completedAt: completedAtLocal(-1, 9, 0) },
      { id: 'b', title: '前天', status: 'done', dueDate: null, leaderId: 'u1', supporterIds: [], completedAt: completedAtLocal(-2, 10, 0) },
      { id: 'c', title: '五天前', status: 'done', dueDate: null, leaderId: 'u1', supporterIds: [], completedAt: completedAtLocal(-5, 10, 0) },
    ];
    render(<SeTodayTop onNavigate={noop} />);
    expect(screen.getByTestId('se27-tile-连续专注').textContent).toBe('2');
    expect(screen.getByTestId('se27-tile-连续专注').nextElementSibling?.textContent).toBe('天');
  });

  it('成长值按账号保存：只显示当前登录人自己的，换一个账号后从 0 开始', () => {
    useSe27();
    localStorage.setItem('tbh-growth:u1', JSON.stringify({ xp: 120, events: [] }));
    localStorage.setItem('tbh-growth:u2', JSON.stringify({ xp: 30, events: [] }));
    localStorage.setItem('tbh-growth', JSON.stringify({ xp: 999, events: [] }));
    const view = render(<SeTodayTop onNavigate={noop} />);
    expect(screen.getByTestId('se27-tile-成长值').textContent).toBe('120');
    view.unmount();
    setPersonalDataOwner('u2');
    render(<SeTodayTop onNavigate={noop} />);
    expect(screen.getByTestId('se27-tile-成长值').textContent).toBe('30');
  });

  it('本机的成长数据损坏时也能正常显示，按 0 处理', () => {
    useSe27();
    localStorage.setItem('tbh-growth:u1', '{损坏的内容');
    render(<SeTodayTop onNavigate={noop} />);
    expect(screen.getByTestId('se27-tile-成长值').textContent).toBe('0');
  });
});

describe('选了施耐德2027 之后（手机端）', () => {
  it('原有内容之前显示横幅，原有内容之后显示一行五个入口和成长面板', () => {
    useSe27();
    render(<SeTodayMobileBefore onOpenTasks={noop} />);
    expect(has('se27-band')).toBe(true);
    expect(has('se27-growth')).toBe(false);
    cleanup();
    render(<SeTodayMobileAfter onNavigate={noop} />);
    expect(has('se27-mobile-after')).toBe(true);
    expect(document.querySelectorAll('.se27-hub-mini button')).toHaveLength(5);
    expect(has('se27-growth')).toBe(true);
  });

  it('手机端的入口可以点击跳转；查看别人或对应的图层关闭时不显示', () => {
    useSe27();
    const onNavigate = vi.fn();
    render(<SeTodayMobileAfter onNavigate={onNavigate} />);
    fireEvent.click(screen.getByRole('button', { name: '任务' }));
    expect(onNavigate).toHaveBeenCalledWith('tasks');
    cleanup();
    mockState.viewingMemberId = 'u2';
    render(<SeTodayMobileAfter onNavigate={onNavigate} />);
    expect(has('se27-growth')).toBe(false);
    expect(document.querySelectorAll('.se27-hub-mini button')).toHaveLength(4);
    cleanup();
    mockState.viewingMemberId = 'u1';
    setThemeLayer('band', false);
    setThemeLayer('hub', false);
    setThemeLayer('growth', false);
    expect(render(<SeTodayMobileBefore />).container.textContent).toBe('');
    expect(render(<SeTodayMobileAfter onNavigate={onNavigate} />).container.textContent).toBe('');
  });
});
