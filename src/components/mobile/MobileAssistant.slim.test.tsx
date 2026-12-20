/**
 * 手机宽度下的「助手」页减负（2026-12-19）
 * - 顶部的行动条（建任务、记笔记、目标进度、总结昨日）收进输入框旁的「更多」菜单
 * - 目标进度、昨日总结是浮在对话上方的卡片，输入框仍然看得见
 * - 电脑宽度下与原来一样：行动条在顶部
 *
 * 对话区本身（ConversationalDashboard）调用 AI 服务，不在这组测试范围内，替换成占位内容。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { AppState, Goal, Member } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { goal } from '@/test/listBatchFixtures';
import { setFeature, setMaster } from '@/lib/assistant/core';

Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

let mockState: AppState;
const mocks = vi.hoisted(() => ({ dispatch: vi.fn() }));
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: mocks.dispatch }),
}));
vi.mock('@/components/QuickCreateModal', () => ({
  QuickCreateModal: ({ open, initialType }: { open: boolean; initialType?: string }) => (open ? <div data-testid="quick-create" data-type={initialType} /> : null),
}));
// 对话区：记下手机上传进来的参数，并把「更多」菜单的内容显示出来
vi.mock('@/components/ConversationalDashboard', () => ({
  ConversationalDashboard: ({ phone, tools }: { phone?: boolean; tools?: (close: () => void) => ReactNode }) => (
    <div data-testid="chat-stub" data-phone={phone ? '1' : '0'}>
      <div data-testid="chat-input">输入框</div>
      {tools && <div data-testid="tools-slot">{tools(() => undefined)}</div>}
    </div>
  ),
}));

import { MobileAssistant } from './MobileAssistant';

const ADMIN: Member = {
  id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '张',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};

function setWidth(width: number) { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width }); }

beforeEach(() => {
  localStorage.clear();
  setWidth(390);
  setMaster(true);
  setFeature('focus', true);
  mockState = ensureAppStateDefaults({
    members: [ADMIN], currentUser: ADMIN, viewingMemberId: null,
    goals: [goal('g1', { title: '客户续费率优化计划', leaderId: 'boss' }) as Goal],
  } as AppState);
});
afterEach(() => { cleanup(); localStorage.clear(); setWidth(1024); });

/** 对话区是按需加载的，等它出现再继续 */
async function openPage() {
  const view = render(<MobileAssistant onOpenDetail={vi.fn()} />);
  await screen.findByTestId('tools-slot');
  return view;
}

describe('手机宽度下的「助手」页', () => {
  it('没有顶部的行动条；行动入口在对话区的「更多」菜单里，输入框仍在页面上', async () => {
    await openPage();
    expect(screen.queryByRole('toolbar', { name: '助手行动' })).toBeNull();
    expect(screen.getByTestId('chat-stub').getAttribute('data-phone')).toBe('1');
    const tools = screen.getByTestId('tools-slot');
    for (const name of ['建任务', '记笔记', '目标进度', '总结昨日']) expect(within(tools).getByText(name)).toBeTruthy();
    expect(screen.getByTestId('chat-input')).toBeTruthy();
  });

  it('「目标进度」浮在对话上方，可以关闭；关闭后输入框还在', async () => {
    await openPage();
    expect(screen.queryByRole('region', { name: '目标进度' })).toBeNull();
    fireEvent.click(screen.getByTestId('assistant-tool-goals'));
    const card = screen.getByRole('region', { name: '目标进度' });
    expect(card.textContent).toContain('客户续费率优化计划');
    expect(screen.getByTestId('chat-input')).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: '关闭' }));
    expect(screen.queryByRole('region', { name: '目标进度' })).toBeNull();
    expect(screen.getByTestId('chat-input')).toBeTruthy();
  });

  it('「总结昨日」同样是一张卡片', async () => {
    await openPage();
    fireEvent.click(screen.getByTestId('assistant-tool-yesterday'));
    expect(screen.getByRole('region', { name: '昨日总结' })).toBeTruthy();
  });

  it('「建任务」打开新建任务，「记笔记」打开记笔记的面板', async () => {
    await openPage();
    fireEvent.click(screen.getByTestId('assistant-tool-task'));
    expect(screen.getByTestId('quick-create').getAttribute('data-type')).toBe('task');
    fireEvent.click(screen.getByTestId('assistant-tool-note'));
    const sheet = screen.getByRole('dialog', { name: '记笔记' });
    expect(within(sheet).getByText('空白笔记')).toBeTruthy();
  });
});

describe('电脑宽度下的「助手」页与原来一样', () => {
  it('行动条在顶部，四个按钮直接显示', async () => {
    setWidth(1024);
    render(<MobileAssistant onOpenDetail={vi.fn()} />);
    const bar = screen.getByRole('toolbar', { name: '助手行动' });
    for (const name of ['建任务', '记笔记', '目标进度', '总结昨日']) expect(within(bar).getByText(name)).toBeTruthy();
    expect((await screen.findByTestId('chat-stub')).getAttribute('data-phone')).toBe('0');
    expect(screen.queryByTestId('tools-slot')).toBeNull();
  });
});
