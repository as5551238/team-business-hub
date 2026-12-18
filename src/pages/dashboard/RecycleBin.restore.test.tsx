/**
 * 回收站的「全部恢复」（「批量操作入口改进」开关打开时显示）：按目标、项目、任务的顺序恢复所有还能恢复的事项。
 * 恢复动作本身不检查权限，所以按钮只恢复当前成员有删除权限的那几类事项，和删除的权限一致。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { AppState, Member, Permission } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';

let mockState: AppState;
const mocks = vi.hoisted(() => ({ dispatch: vi.fn() }));
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: mocks.dispatch }),
}));

import { RecycleBin } from './RecycleBin';

const NOW = new Date('2026-12-18T10:00:00').getTime();
const iso = (daysAgo: number) => new Date(NOW - daysAgo * 86400000).toISOString();
const member = (id: string, permissions: Permission[]): Member => ({
  id, name: id, nickname: '', wechatId: '', phone: '', email: '', role: 'member', department: '', avatar: id,
  status: 'active', joinDate: '2026-01-01', permissions, teamId: '__default__',
});
const ADMIN = { ...member('boss', []), role: 'admin' } as Member;
const NO_PERMISSIONS: Permission[] = [];
const TASKS_ONLY: Permission[] = ['tasks_delete'];

function stateWith(user: Member, members: Member[]) {
  return ensureAppStateDefaults({
    members, currentUser: user, currentTeamId: '__default__',
    goals: [{ id: 'g1', title: '目标一', deletedAt: iso(1) }, { id: 'g9', title: '过期目标', deletedAt: iso(40) }, { id: 'g2', title: '在用目标' }],
    projects: [{ id: 'p1', title: '项目一', deletedAt: iso(2) }],
    tasks: [{ id: 't1', title: '任务一', deletedAt: iso(3) }, { id: 't2', title: '任务二', deletedAt: iso(5) }],
  } as unknown as Partial<AppState> & { members: Member[] });
}

beforeEach(() => {
  mocks.dispatch.mockReset();
  localStorage.clear();
  setMaster(true);
  setFeature('batchEntry', true);
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('回收站：全部恢复', () => {
  it('管理员：按目标、项目、任务的顺序恢复所有还能恢复的事项；超过 30 天的不恢复', () => {
    mockState = stateWith(ADMIN, [ADMIN]);
    render(<RecycleBin />);
    fireEvent.click(screen.getByRole('button', { name: /回收站/ }));
    expect(screen.getByTestId('recycle-restore-hint').textContent).toContain('不会自动归回');
    fireEvent.click(screen.getByTestId('recycle-restore-all'));
    expect(mocks.dispatch.mock.calls.map(c => c[0])).toEqual([
      { type: 'RESTORE_GOAL', payload: 'g1' },
      { type: 'RESTORE_PROJECT', payload: 'p1' },
      { type: 'RESTORE_TASK', payload: 't1' },
      { type: 'RESTORE_TASK', payload: 't2' },
    ]);
  });

  it('只有任务删除权限的成员：按钮只恢复任务，不恢复目标和项目', () => {
    const user = member('li', TASKS_ONLY);
    mockState = stateWith(user, [ADMIN, user]);
    render(<RecycleBin />);
    fireEvent.click(screen.getByRole('button', { name: /回收站/ }));
    expect(screen.getByTestId('recycle-restore-all').textContent).toContain('全部恢复（2）');
    fireEvent.click(screen.getByTestId('recycle-restore-all'));
    expect(mocks.dispatch.mock.calls.map(c => c[0])).toEqual([
      { type: 'RESTORE_TASK', payload: 't1' },
      { type: 'RESTORE_TASK', payload: 't2' },
    ]);
  });

  it('没有任何删除权限的成员：没有「全部恢复」按钮（逐条恢复与原来一样）', () => {
    const user = member('li', NO_PERMISSIONS);
    mockState = stateWith(user, [ADMIN, user]);
    render(<RecycleBin />);
    fireEvent.click(screen.getByRole('button', { name: /回收站/ }));
    expect(screen.queryByTestId('recycle-restore-all')).toBeNull();
  });

  it('开关关闭时没有「全部恢复」按钮，界面与原来一致', () => {
    setFeature('batchEntry', false);
    mockState = stateWith(ADMIN, [ADMIN]);
    render(<RecycleBin />);
    fireEvent.click(screen.getByRole('button', { name: /回收站/ }));
    expect(screen.queryByTestId('recycle-restore-all')).toBeNull();
    expect(screen.getAllByRole('button', { name: /^恢复$/ }).length).toBeGreaterThan(0);
  });
});
