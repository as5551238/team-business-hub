/**
 * 「我的今日」面板与个人聚焦的界面行为
 * - 业务优先级、逾期提示点开后请求打开对应任务的详情（在当前页面打开，不跳转）
 * - 外部信息在原地提供「转为任务」「存为笔记」「忽略」三个按钮
 * - 贴合度、最近做的事可以点开查看明细
 * - 只使用个人界面的人（员工和经理）不显示团队层面的卡片
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import type { AppState, Member, Task } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { AssistantTodayPanels, GreetingCard, InboxRow, ReportsAssistantCards, WeeklyProgressCard } from './AssistantPanels';
import { DataRangeSwitch } from './DataRangeSwitch';
import { AdminOnlyNotice } from './AdminOnlyNotice';
import { MobileMoreSheet } from '@/components/layout/MobileMoreSheet';
import { MobileMe } from '@/components/mobile/MobileMe';
import type { InboxItem } from '@/lib/assistant/inbox';
import { setPersonalDataOwner } from '@/lib/assistant/personal';

// jsdom 没有 matchMedia：主题和「安装到桌面」的检测会用到，这里统一替换成空实现
Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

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
const MANAGER: Member = { ...ADMIN, id: 'wang', name: '王芳', avatar: '王', role: 'manager' };

const iso = (offsetDays: number) => {
  const d = new Date(); d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `任务${id}`, description: '', projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium',
  leaderId: 'li', supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: iso(3), reminderDate: null,
  completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
  discussionThreadId: null, summary: '', teamId: '__default__', createdAt: iso(-20), updatedAt: iso(-1), ...extra,
});

const INBOX_ITEM: InboxItem = {
  id: 'in1', source: 'im', title: '供应商审核改到周五', text: '供应商来消息，审核改到周五进行。', receivedAt: '', done: false,
  suggestion: { action: 'note', goalId: null, goalName: null, reason: '这是一条参考信息，适合存为笔记' },
};

/** 监听「打开详情」的请求 */
function listenOpenDetail() {
  const got: { itemId: string; itemType: string }[] = [];
  const handler = (e: Event) => { got.push((e as CustomEvent).detail); };
  window.addEventListener('tbh-open-detail', handler);
  return { got, stop: () => window.removeEventListener('tbh-open-detail', handler) };
}

beforeEach(() => {
  cleanup();
  mockDispatch.mockReset();
  localStorage.clear();
  sessionStorage.clear();
  window.location.hash = '';
  setMaster(true);
  setFeature('focus', true);
  // 当前登录人是李聪；外部信息清单按成员保存，这里在旧位置（不分账号）预置一条，组件第一次读取时会复制给当前登录人
  setPersonalDataOwner('li');
  localStorage.setItem('tbh-inbox', JSON.stringify([INBOX_ITEM]));
  setState({
    members: [ADMIN, MANAGER, MEMBER], currentUser: MEMBER, viewingMemberId: 'li',
    tasks: [task('t1', { dueDate: iso(-2), priority: 'urgent' }), task('t2', { dueDate: iso(0) }), task('t3')],
  });
});
afterEach(() => { setFeature('focus', true); window.location.hash = ''; });

// ---------- A1 / A4：业务优先级、贴合度、最近做的事 ----------

describe('我的业务优先级', () => {
  it('点一条任务就请求打开这条任务的详情，不跳转到任务中心', () => {
    const listener = listenOpenDetail();
    render(<AssistantTodayPanels />);
    const rows = screen.getAllByTestId('priority-item');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].tagName).toBe('BUTTON');
    fireEvent.click(rows[0]);
    expect(listener.got).toEqual([{ itemId: 't1', itemType: 'task' }]);
    expect(window.location.hash).toBe('');
    listener.stop();
  });

  it('开关关闭时保持原样：条目只展示，点了不会请求打开详情', () => {
    setFeature('focus', false);
    const listener = listenOpenDetail();
    render(<AssistantTodayPanels />);
    fireEvent.click(screen.getAllByTestId('priority-item')[0]);
    expect(listener.got).toEqual([]);
    listener.stop();
  });
});

describe('逾期提示', () => {
  it('开场问候里的逾期提示可以点开：打开的是最早逾期的那一件任务', () => {
    const listener = listenOpenDetail();
    render(<GreetingCard />);
    const link = screen.getByTestId('greeting-overdue-link');
    expect(link.textContent).toContain('今天有 1 项任务已逾期');
    fireEvent.click(link);
    expect(listener.got).toEqual([{ itemId: 't1', itemType: 'task' }]);
    listener.stop();
  });

  it('没有逾期的任务时，逾期提示只是一句说明', () => {
    setState({ ...mockState, tasks: [task('t3')] });
    render(<GreetingCard />);
    expect(screen.queryByTestId('greeting-overdue-link')).toBeNull();
    expect(screen.getByText('今天没有逾期的事。')).toBeTruthy();
  });
});

describe('贴合度与最近做的事的明细', () => {
  it('点「查看明细」后，贴合度列出每个任务是否属于团队主业务', () => {
    localStorage.setItem('tbh-main-categories', JSON.stringify(['公司重点业务']));
    setState({
      ...mockState,
      tasks: [task('t1', { category: '公司重点业务' }), task('t2', { category: '日常事务' })],
    });
    render(<AssistantTodayPanels />);
    expect(screen.queryByTestId('align-detail')).toBeNull();
    fireEvent.click(screen.getByTestId('align-detail-toggle'));
    const rows = screen.getAllByTestId('align-row');
    expect(rows.map(r => r.getAttribute('data-main'))).toEqual(['1', '0']);
    expect(rows[0].textContent).toContain('属于团队主业务');
    expect(rows[1].textContent).toContain('不属于团队主业务');
    // 再点一次收起
    fireEvent.click(screen.getByTestId('align-detail-toggle'));
    expect(screen.queryByTestId('align-detail')).toBeNull();
  });

  it('明细里的任务可以点开', () => {
    const listener = listenOpenDetail();
    render(<AssistantTodayPanels />);
    fireEvent.click(screen.getByTestId('align-detail-toggle'));
    fireEvent.click(screen.getAllByTestId('align-row')[0]);
    expect(listener.got[0].itemType).toBe('task');
    listener.stop();
  });

  it('点「查看明细」后，最近做的事列出任务清单', () => {
    setPersonalDataOwner('me');
    localStorage.setItem('tbh-wins:me', JSON.stringify([{ ts: Date.now() - 60000, title: '整理来料记录', when: '刚才', goalId: null }]));
    setState({ ...mockState, tasks: [task('done1', { status: 'done', completedAt: new Date().toISOString() })] });
    render(<AssistantTodayPanels />);
    fireEvent.click(screen.getByTestId('wins-detail-toggle'));
    expect(screen.getByTestId('wins-detail').textContent).toContain('最近 3 天做成的 2 件事');
    // 由任务推算出来的条目可以点开对应的任务
    const listener = listenOpenDetail();
    fireEvent.click(screen.getAllByTestId('win-row')[0]);
    expect(listener.got).toEqual([{ itemId: 'done1', itemType: 'task' }]);
    listener.stop();
  });
});

// ---------- A3 / B6：外部信息 ----------

describe('来自外部渠道的信息', () => {
  it('在原地提供「转为任务」「存为笔记」「忽略」三个按钮', () => {
    render(<InboxRow item={INBOX_ITEM} onChanged={() => {}} />);
    expect(screen.getByTestId('inbox-to-task').textContent).toBe('转为任务');
    expect(screen.getByTestId('inbox-to-note').textContent).toBe('存为笔记');
    expect(screen.getByTestId('inbox-ignore').textContent).toBe('忽略');
    expect(screen.queryByText('确认处理')).toBeNull();
  });

  it('存为笔记：笔记放在「个人」文件夹，只有本人可见', () => {
    render(<InboxRow item={INBOX_ITEM} onChanged={() => {}} />);
    fireEvent.click(screen.getByTestId('inbox-to-note'));
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'ADD_NOTE', payload: expect.objectContaining({ title: '供应商审核改到周五', folder: '个人', createdBy: 'li' }) });
    // 这条信息同时被标记为已处理（改的是本人那份清单；旧位置的数据保持原样）
    expect(JSON.parse(localStorage.getItem('tbh-inbox:li') || '[]')[0]).toMatchObject({ id: 'in1', done: true });
    expect(JSON.parse(localStorage.getItem('tbh-inbox') || '[]')[0].done).toBe(false);
  });

  it('转为任务：新任务的负责人是本人；忽略：不产生任务或笔记', () => {
    render(<InboxRow item={INBOX_ITEM} onChanged={() => {}} />);
    fireEvent.click(screen.getByTestId('inbox-to-task'));
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'ADD_TASK', payload: expect.objectContaining({ title: '供应商审核改到周五', leaderId: 'li' }) });
    mockDispatch.mockClear();
    localStorage.setItem('tbh-inbox:li', JSON.stringify([INBOX_ITEM]));
    localStorage.setItem('tbh-inbox-legacy-copied', 'true');
    cleanup();
    render(<InboxRow item={INBOX_ITEM} onChanged={() => {}} />);
    fireEvent.click(screen.getByTestId('inbox-ignore'));
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem('tbh-inbox:li') || '[]')[0].done).toBe(true);
  });

  it('开关关闭时保持原样：「确认处理」按建议处理，存为笔记时放在「工作」文件夹', () => {
    setFeature('focus', false);
    render(<InboxRow item={INBOX_ITEM} onChanged={() => {}} />);
    expect(screen.queryByTestId('inbox-to-task')).toBeNull();
    fireEvent.click(screen.getByText('确认处理'));
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'ADD_NOTE', payload: expect.objectContaining({ folder: '工作' }) });
  });
});

// ---------- B4：个人界面不显示团队层面的卡片 ----------

describe('个人界面只保留与本人有关的内容', () => {
  it('员工和经理的「我的今日」里没有团队花园；管理员有', () => {
    localStorage.setItem('tbh-loop', JSON.stringify({}));
    const mine = render(<AssistantTodayPanels />);
    expect(screen.queryByText(/团队花园/)).toBeNull();
    mine.unmount();
    setState({ ...mockState, currentUser: ADMIN });
    render(<AssistantTodayPanels />);
    expect(screen.getByText(/团队花园/)).toBeTruthy();
  });

  it('报告页的团队主业务看板和团队花园：只对管理员显示', () => {
    const mine = render(<ReportsAssistantCards />);
    expect(mine.container.textContent).toBe('');
    mine.unmount();
    setState({ ...mockState, currentUser: MANAGER });
    const manager = render(<ReportsAssistantCards />);
    expect(manager.container.textContent).toBe('');
    manager.unmount();
    setState({ ...mockState, currentUser: ADMIN });
    render(<ReportsAssistantCards />);
    expect(screen.getByText(/团队主业务看板/)).toBeTruthy();
  });

  it('「本周我的进步」里，员工和经理没有团队花园这一项', () => {
    render(<WeeklyProgressCard />);
    expect(screen.queryByText('团队花园')).toBeNull();
    expect(screen.getByText('完成任务')).toBeTruthy();
    expect(screen.getByText('主业务贴合度')).toBeTruthy();
    cleanup();
    setState({ ...mockState, currentUser: ADMIN });
    render(<WeeklyProgressCard />);
    expect(screen.getByText('团队花园')).toBeTruthy();
  });

  it('开关关闭时与原来一致：所有人都显示团队花园', () => {
    setFeature('focus', false);
    render(<AssistantTodayPanels />);
    expect(screen.getByText(/团队花园/)).toBeTruthy();
  });

  it('开场问候里不出现团队喜讯：本人只选了「团队喜讯」时，显示其他内容库里的一句话', () => {
    localStorage.setItem('tbh-greeting-settings', JSON.stringify({ libs: ['team'], frequency: 'always' }));
    render(<GreetingCard />);
    expect(screen.getByTestId('greeting-headline').textContent).not.toContain('团队花园');
    cleanup();
    setState({ ...mockState, currentUser: ADMIN });
    render(<GreetingCard />);
    expect(screen.getByTestId('greeting-headline').textContent).toContain('团队花园');
  });
});

// ---------- B3：没有「团队整体 / 我的」切换 ----------

describe('数据范围切换', () => {
  it('员工和经理没有切换，只显示「我的」', () => {
    const mine = render(<DataRangeSwitch />);
    expect(screen.getByTestId('scope-personal').textContent).toBe('我的');
    expect(screen.queryByTestId('range-team')).toBeNull();
    expect(screen.queryByTestId('range-my')).toBeNull();
    mine.unmount();
    setState({ ...mockState, currentUser: MANAGER });
    render(<DataRangeSwitch />);
    expect(screen.getByTestId('scope-personal')).toBeTruthy();
    expect(screen.queryByTestId('range-team')).toBeNull();
  });

  it('管理员可以在团队整体和我的之间切换', () => {
    setState({ ...mockState, currentUser: ADMIN, viewingMemberId: null });
    render(<DataRangeSwitch />);
    expect(screen.getByTestId('range-team')).toBeTruthy();
    expect(screen.getByTestId('range-my')).toBeTruthy();
    expect(screen.queryByTestId('scope-personal')).toBeNull();
  });

  it('开关关闭时与原来一致：所有人都有切换', () => {
    setFeature('focus', false);
    render(<DataRangeSwitch />);
    expect(screen.getByTestId('range-team')).toBeTruthy();
  });
});

// ---------- B1：导航入口与页面说明 ----------

describe('只对管理员开放的入口和页面', () => {
  it('移动端「我的」里，员工看不到管理中心、整体业务、Agent 协作；管理员能看到', () => {
    const mine = render(<MobileMe onNavigate={() => {}} />);
    expect(screen.queryByText('管理中心')).toBeNull();
    expect(screen.queryByText('整体业务')).toBeNull();
    expect(screen.queryByText('Agent 协作')).toBeNull();
    expect(screen.getByText('隐私与设置')).toBeTruthy();
    mine.unmount();
    setState({ ...mockState, currentUser: ADMIN });
    render(<MobileMe onNavigate={() => {}} />);
    expect(screen.getByText('管理中心')).toBeTruthy();
    expect(screen.getByText('整体业务')).toBeTruthy();
  });

  it('移动端「更多」抽屉按传入的名单隐藏入口', () => {
    render(<MobileMoreSheet open onClose={() => {}} currentPage="dashboard" onNavigate={() => {}} theme="system" onToggleTheme={() => {}} density="comfortable" onToggleDensity={() => {}} hiddenPages={['admin']} />);
    expect(screen.queryByText('管理中心')).toBeNull();
    expect(screen.getByText('隐私设置')).toBeTruthy();
  });

  it('不能打开的页面只显示一句说明，不显示内容', () => {
    render(<AdminOnlyNotice />);
    const notice = screen.getByTestId('admin-only-notice');
    expect(notice.textContent).toBe('这些功能目前只对管理员开放');
  });
});
