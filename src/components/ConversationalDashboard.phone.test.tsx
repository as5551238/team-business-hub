/**
 * 对话式工作台在手机宽度下的减负（2026-12-19）
 * - 电脑上是左右两栏（对话 + 面板）；手机上两栏放不下，只显示一栏
 * - 手机上默认显示对话；AI 要用某个面板时自动切到面板；面板顶部可以回到对话，或者用下拉框换面板
 * - 电脑宽度下与原来一样：两栏并排
 *
 * 对话区（调用 AI 服务）不在这组测试范围内，替换成可以发信号的占位内容。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { AppState, Member, Task } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';

Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

const mocks = vi.hoisted(() => ({ dispatch: vi.fn() }));
let mockState: AppState;
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: mocks.dispatch }),
}));
vi.mock('@/components/AiHomepageChat', () => ({
  AiHomepageChat: ({ compact, tools, onPanelChange }: { compact?: boolean; tools?: (close: () => void) => ReactNode; onPanelChange?: (panel: string) => void }) => (
    <div data-testid="chat-stub" data-compact={compact ? '1' : '0'}>
      <div data-testid="tools-slot">{tools ? tools(() => undefined) : null}</div>
      <button type="button" data-testid="signal-quadrant" onClick={() => onPanelChange?.('quadrant')}>查看四象限</button>
    </div>
  ),
}));

import { ConversationalDashboard } from './ConversationalDashboard';

const ADMIN: Member = {
  id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '张',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};

const iso = (offsetDays: number) => {
  const d = new Date(); d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `任务${id}`, description: '', projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium',
  leaderId: 'boss', supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: iso(3), reminderDate: null,
  completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
  discussionThreadId: null, summary: '', teamId: '__default__', createdAt: iso(-20), updatedAt: iso(-1), ...extra,
});

function setWidth(width: number) { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width }); }

beforeEach(() => {
  setWidth(390);
  setMaster(true);
  setFeature('focus', true);
  mockState = ensureAppStateDefaults({ members: [ADMIN], currentUser: ADMIN, viewingMemberId: null, tasks: [task('t1')] } as AppState);
});
afterEach(() => { cleanup(); setWidth(1024); });

describe('对话式工作台：手机宽度', () => {
  it('只显示对话一栏；对话区是手机样式，带着「更多」菜单的内容', () => {
    render(<ConversationalDashboard phone tools={() => <button type="button">建任务</button>} />);
    expect(screen.getByTestId('chat-stub').getAttribute('data-compact')).toBe('1');
    expect(screen.getByTestId('tools-slot').textContent).toContain('建任务');
    // 面板没有显示：既没有面板的切换行，也没有面板的内容
    expect(screen.queryByTestId('assistant-panel')).toBeNull();
    expect(screen.queryByTestId('my-quadrant')).toBeNull();
  });

  it('AI 要用四象限时切到面板；面板顶部可以换面板，也可以回到对话', () => {
    render(<ConversationalDashboard phone />);
    fireEvent.click(screen.getByTestId('signal-quadrant'));
    const panel = screen.getByTestId('assistant-panel');
    expect(within(panel).getByTestId('my-quadrant')).toBeTruthy();
    expect(screen.queryByTestId('chat-stub')).toBeNull();
    // 下拉框换到「风险」
    fireEvent.change(screen.getByTestId('assistant-panel-select'), { target: { value: 'risk' } });
    expect(screen.getByTestId('rule-risk-panel')).toBeTruthy();
    // 回到对话
    fireEvent.click(screen.getByTestId('assistant-back-to-chat'));
    expect(screen.getByTestId('chat-stub')).toBeTruthy();
    expect(screen.queryByTestId('assistant-panel')).toBeNull();
  });

  it('下拉框里是全部面板（风险只对管理员显示）', () => {
    render(<ConversationalDashboard phone />);
    fireEvent.click(screen.getByTestId('signal-quadrant'));
    const options = Array.from((screen.getByTestId('assistant-panel-select') as HTMLSelectElement).options).map(o => o.textContent);
    expect(options).toEqual(['今日', '四象限', '晨间聚焦', '报告', '风险']);
  });
});

describe('对话式工作台：电脑宽度与原来一样', () => {
  it('对话和面板两栏并排显示，面板上有切换的页签', () => {
    setWidth(1024);
    render(<ConversationalDashboard />);
    expect(screen.getByTestId('chat-stub').getAttribute('data-compact')).toBe('0');
    expect(screen.getByRole('button', { name: '四象限' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '晨间聚焦' })).toBeTruthy();
    // 默认面板「今日」直接显示
    expect(screen.getByText('今日到期')).toBeTruthy();
    expect(screen.queryByTestId('assistant-panel-select')).toBeNull();
  });
});
