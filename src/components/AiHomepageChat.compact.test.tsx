/**
 * 对话区在手机宽度下的减负（2026-12-19）
 * - 手机上（compact）：不显示标题栏和快捷提问，输入框旁边有「更多」按钮
 * - 「更多」菜单里有：调用方放进去的工具、快捷提问、切换助手
 * - 输入框和发送按钮在页面上；壳层的悬浮新建按钮打开时，输入行右边给它让出位置
 * - 电脑宽度下与原来一样：标题栏和快捷提问直接显示
 *
 * AI 服务不在这组测试范围内，替换成空实现。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AppState, Member } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';

Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

let mockState: AppState;
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: vi.fn() }),
}));
// jsdom 没有实现 scrollIntoView（新消息出现时会调用），替换成空操作
Element.prototype.scrollIntoView = () => {};

const AGENTS = vi.hoisted(() => [
  { id: 'pm', emoji: '📋', name: 'PM 助手', description: '帮你管理任务', greeting: '你好！我是PM助手', allowedActions: [] as string[] },
  { id: 'dev', emoji: '🛠️', name: '开发助手', description: '帮你写代码', greeting: '你好！我是开发助手', allowedActions: [] as string[] },
]);
vi.mock('@/lib/ai/aiAgentSystem', () => ({
  AI_AGENTS: AGENTS,
  AI_AGENT_MAP: new Map(AGENTS.map(a => [a.id, a])),
  getPreferredAgent: () => AGENTS[0],
  executeAiAction: vi.fn(),
}));
const ai = vi.hoisted(() => ({ parseIntent: vi.fn(), chatWithLLM: vi.fn(), executeIntent: vi.fn() }));
vi.mock('@/lib/ai/intentParser', () => ai);
vi.mock('@/store/behaviorTracking', () => ({ trackAIIntent: vi.fn(), trackAIChat: vi.fn() }));
vi.mock('@/lib/assistant/partnerTalks', () => ({ recordPartnerTalk: vi.fn() }));

import { AiHomepageChat } from './AiHomepageChat';

const MEMBER: Member = {
  id: 'li', name: '李聪', nickname: '', wechatId: '', phone: '', email: '', role: 'member', department: '', avatar: '李',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};

function setWidth(width: number) { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width }); }

beforeEach(() => {
  localStorage.clear();
  setWidth(390);
  setMaster(true);
  setFeature('mGest', true);
  ai.parseIntent.mockReset();
  mockState = ensureAppStateDefaults({ members: [MEMBER], currentUser: MEMBER, tasks: [], goals: [], projects: [] } as unknown as AppState);
});
afterEach(() => { cleanup(); localStorage.clear(); setWidth(1024); });

describe('对话区：手机宽度', () => {
  it('不显示标题栏和快捷提问；输入框、发送按钮和「更多」按钮都在', () => {
    render(<AiHomepageChat compact />);
    expect(screen.queryByTestId('chat-header')).toBeNull();
    expect(screen.queryByTestId('chat-quick-actions')).toBeNull();
    expect(screen.getByTestId('chat-input')).toBeTruthy();
    expect(screen.getByTestId('chat-send')).toBeTruthy();
    expect(screen.getByTestId('chat-more')).toBeTruthy();
  });

  it('点「更多」打开菜单：里面有工具、快捷提问和可以切换的助手；点一项后菜单关闭', () => {
    const onPanelChange = vi.fn();
    render(<AiHomepageChat compact onPanelChange={onPanelChange} tools={close => <button type="button" data-testid="slot-item" onClick={close}>建任务</button>} />);
    expect(screen.queryByTestId('chat-tools')).toBeNull();
    fireEvent.click(screen.getByTestId('chat-more'));
    const sheet = screen.getByTestId('chat-tools');
    expect(within(sheet).getByTestId('slot-item')).toBeTruthy();
    for (const name of ['今日聚焦', '创建任务', '晨间简报', '风险报告']) expect(within(sheet).getByRole('button', { name })).toBeTruthy();
    expect(within(sheet).getByText('开发助手')).toBeTruthy();

    // 切换助手：菜单关闭，空状态里的问候换成新助手的
    fireEvent.click(within(sheet).getByText('开发助手'));
    expect(screen.queryByTestId('chat-tools')).toBeNull();
    expect(screen.getByText('你好！我是开发助手')).toBeTruthy();

    // 快捷提问：立即切换到对应的面板，并把这句话发给 AI；菜单关闭
    fireEvent.click(screen.getByTestId('chat-more'));
    fireEvent.click(within(screen.getByTestId('chat-tools')).getByRole('button', { name: '风险报告' }));
    expect(onPanelChange).toHaveBeenCalledWith('risk');
    expect(ai.parseIntent).toHaveBeenCalledWith('分析当前的风险状况', expect.anything());
    expect(screen.queryByTestId('chat-tools')).toBeNull();
  });

  it('调用方放进去的工具点一下后菜单关闭', () => {
    render(<AiHomepageChat compact tools={close => <button type="button" data-testid="slot-item" onClick={close}>工具</button>} />);
    fireEvent.click(screen.getByTestId('chat-more'));
    fireEvent.click(screen.getByTestId('slot-item'));
    expect(screen.queryByTestId('chat-tools')).toBeNull();
  });

  it('输入行不需要给悬浮的新建按钮让位置：手机壳层在助手页不显示悬浮按钮，新建入口在输入框旁的「更多」菜单里', () => {
    const first = render(<AiHomepageChat compact />);
    expect(screen.getByTestId('chat-input-row').className).not.toContain('pr-[');
    expect(screen.getByTestId('chat-more')).toBeTruthy();
    first.unmount();
    setFeature('mGest', false);
    render(<AiHomepageChat compact />);
    expect(screen.getByTestId('chat-input-row').className).not.toContain('pr-[');
  });
});

describe('对话区：电脑宽度与原来一样', () => {
  it('标题栏和快捷提问直接显示，没有「更多」按钮', () => {
    setWidth(1024);
    render(<AiHomepageChat />);
    expect(screen.getByTestId('chat-header').textContent).toContain('AI 助手');
    expect(screen.getByTestId('chat-quick-actions')).toBeTruthy();
    expect(screen.queryByTestId('chat-more')).toBeNull();
    expect(screen.getByTestId('chat-input-row').className).not.toContain('pr-[76px]');
  });
});
