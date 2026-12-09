/**
 * 工作台的甘特图页签
 * - 「个人聚焦与可见范围」开关打开时：打开页签就直接显示完整的甘特图，不需要点「打开甘特图」
 * - 只使用个人界面的人只看到自己的任务，人员负载里也只有自己
 * - 项目筛选只列本人负责或参与的项目（管理员看全部）
 * - 开关关闭时与原来一样：上方是按钮，下方是预览
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import type { AppState, Member, Project, Task } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import GanttTab from './GanttTab';
import { GanttModal } from '@/components/GanttModal';

const mockDispatch = vi.fn();
let mockState: AppState;
function setState(partial: Partial<AppState>) {
  mockState = ensureAppStateDefaults({ members: [], ...partial } as AppState);
}
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: mockDispatch }),
}));

const ADMIN: Member = {
  id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '张',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const MEMBER: Member = { ...ADMIN, id: 'li', name: '李聪', avatar: '李', role: 'member' };

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `任务${id}`, description: '', projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium',
  leaderId: 'li', supporterIds: [], tags: [], category: '', appType: 'personal', startDate: '2026-12-01', dueDate: '2026-12-20', reminderDate: null,
  completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
  discussionThreadId: null, summary: '', teamId: '__default__', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', ...extra,
});
const TASKS: Task[] = [task('mine'), task('others', { leaderId: 'boss' })];

const project = (id: string, extra: Partial<Project> = {}): Project => ({
  id: `project-${id}`, title: `项目${id}`, description: '', goalId: null, parentId: null, status: 'todo', priority: 'medium', startDate: '', endDate: '',
  leaderId: 'boss', supporterIds: [], tags: [], category: '', appType: 'personal', attachments: [], trackingRecords: [],
  repeatCycle: 'none', taskCount: 0, progress: 0, discussionThreadId: null, summary: '', teamId: '__default__', createdAt: '', updatedAt: '', ...extra,
});
const PROJECTS: Project[] = [project('mine', { leaderId: 'li' }), project('joined', { supporterIds: ['li'] }), project('others')];

beforeEach(() => {
  cleanup();
  localStorage.clear();
  setMaster(true);
  setFeature('focus', true);
  setState({ members: [ADMIN, MEMBER], currentUser: MEMBER, viewingMemberId: 'li', tasks: TASKS });
});
afterEach(() => { setFeature('focus', true); });

/** 页签的属性：这个页签只用到 onOpenGantt，另外两个是类型要求，给空函数 */
const tabProps = (onOpenGantt: () => void) => ({ onOpenGantt, onOpenDetail: () => {}, onPageChange: () => {} });

/** 甘特图左侧「任务名称」一栏里的任务（输入框的值就是任务名称） */
const taskNames = (container: HTMLElement) => Array.from(container.querySelectorAll('input')).map(input => input.value);
/** 工具栏里「项目筛选」下拉框的选项（第一项是「全部项目」） */
function projectFilterOptions(container: HTMLElement): string[] {
  const select = Array.from(container.querySelectorAll('select')).find(s => s.querySelector('option')?.textContent === '全部项目');
  return Array.from(select?.querySelectorAll('option') ?? []).map(o => o.textContent ?? '');
}

describe('甘特图页签', () => {
  it('打开页签就直接显示甘特图；「打开甘特图」按钮保留，用来全屏查看', () => {
    const openGantt = vi.fn();
    render(<GanttTab {...tabProps(openGantt)} />);
    expect(screen.getByTestId('gantt-inline')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '打开甘特图' }));
    expect(openGantt).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('gantt-inline')).toBeTruthy();
  });

  it('员工只看到自己的任务，人员负载里也只有自己', () => {
    const view = render(<GanttTab {...tabProps(() => {})} />);
    expect(taskNames(view.container)).toEqual(['任务mine']);
    expect(screen.getByText('人员负载')).toBeTruthy();
    // 李聪的名字出现在他自己的任务行和人员负载里；团队里其他人的名字不出现
    expect(screen.getAllByText('李聪').length).toBeGreaterThan(0);
    expect(screen.queryByText('张明')).toBeNull();
  });

  it('管理员看到全部任务和全部成员', () => {
    setState({ ...mockState, currentUser: ADMIN, viewingMemberId: null });
    const view = render(<GanttTab {...tabProps(() => {})} />);
    expect(taskNames(view.container)).toEqual(['任务mine', '任务others']);
    expect(screen.getAllByText('张明').length).toBeGreaterThan(0);
  });

  it('项目筛选：员工只列本人负责或参与的项目，别人的项目名称不出现', () => {
    setState({ ...mockState, projects: PROJECTS });
    const view = render(<GanttTab {...tabProps(() => {})} />);
    expect(projectFilterOptions(view.container)).toEqual(['全部项目', '项目mine', '项目joined']);
    expect(screen.queryByText('项目others')).toBeNull();
  });

  it('项目筛选：管理员列出全部项目；开关关闭时员工也列出全部项目', () => {
    setState({ ...mockState, projects: PROJECTS, currentUser: ADMIN, viewingMemberId: null });
    const adminView = render(<GanttTab {...tabProps(() => {})} />);
    expect(projectFilterOptions(adminView.container)).toEqual(['全部项目', '项目mine', '项目joined', '项目others']);
    cleanup();
    // 开关关闭时页签里只有一个打开按钮，这里直接打开全屏的甘特图
    setFeature('focus', false);
    setState({ ...mockState, currentUser: MEMBER, viewingMemberId: 'li' });
    const memberView = render(<GanttModal open onClose={() => {}} />);
    expect(projectFilterOptions(memberView.container)).toEqual(['全部项目', '项目mine', '项目joined', '项目others']);
  });

  it('开关关闭时与原来一样：显示「打开甘特图」按钮和预览', () => {
    setFeature('focus', false);
    render(<GanttTab {...tabProps(() => {})} />);
    expect(screen.queryByTestId('gantt-inline')).toBeNull();
    expect(screen.getByRole('button', { name: '打开甘特图' })).toBeTruthy();
    expect(screen.getByText('全局甘特图')).toBeTruthy();
  });
});
