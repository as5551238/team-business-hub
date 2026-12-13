/**
 * 「帮助与更新说明」只对管理员开放（入口的检查在各布局自己的测试里）：
 * 员工直接打开地址 #/help 时，只看到一句说明，不显示帮助页面的内容；管理员照常可以打开。
 * 渲染整个应用，把状态仓库和云端调用换成模拟实现。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { AppState, Member } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { saveTicket } from '@/lib/appTicket';
import { ADMIN_ONLY_TEXT } from '@/components/assistant/AdminOnlyNotice';
import App from './App';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), dispatch: vi.fn(), state: {} as AppState }));
// 状态仓库换成固定的测试数据；StoreProvider 直接显示内容
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }),
  StoreProvider: ({ children }: { children?: unknown }) => children,
}));
// 云端：只记录调用了哪个函数（密码功能调用不到结果时按「暂时不可用」放行）
vi.mock('@/supabase/client', () => ({
  getSupabaseClient: () => ({ rpc: mocks.rpc, from: () => ({ insert: () => Promise.resolve() }) }),
  setRLSContext: vi.fn(),
  refreshSupabaseHeaders: vi.fn(),
}));
// 应用外壳只负责把页面内容显示出来
vi.mock('@/components/layout/Layout', async () => {
  const { createElement } = await import('react');
  return { default: ({ children }: { children?: unknown }) => createElement('div', null, children as never) };
});
// 登录后才会用到的模块都换成空实现，测试不依赖它们
vi.mock('@/components/assistant/AssistantBridge', () => ({ AssistantBridge: () => null }));
vi.mock('@/lib/featureFlags', () => ({ FeatureFlagProvider: ({ children }: { children?: unknown }) => children }));
vi.mock('@/components/DegradedMode', () => ({ DegradedBanner: () => null }));
vi.mock('@/lib/pushEventEngine', () => ({ startAiPushScan: vi.fn(), stopAiPushScan: vi.fn() }));
vi.mock('@/lib/ai/aiAutomaton', () => ({ startAutomaton: vi.fn(), stopAutomaton: vi.fn() }));
vi.mock('@/lib/sentry', () => ({ initSentry: vi.fn(), setSentryUser: vi.fn(), clearSentryUser: vi.fn() }));
vi.mock('@/lib/swUpdate', () => ({ initSwUpdateGuard: async () => () => {} }));
vi.mock('@/lib/nativeBridge', () => ({ initNativeFeatures: vi.fn() }));
vi.mock('@/hooks/useShareTarget', () => ({ useShareTarget: () => {} }));

const ADMIN: Member = {
  id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '张',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: 't1',
};
const SUN: Member = { ...ADMIN, id: 'sun', name: '孙静', avatar: '孙', role: 'member' };
const members = [ADMIN, SUN];

/** 模拟「上次登录时选择了保持登录，然后刷新页面」，地址停在 #/help */
function openHelpAs(userId: string) {
  localStorage.setItem('tbh-current-user', userId);
  localStorage.setItem('tbh-login-time', String(Date.now()));
  saveTicket({ ticket: `ticket-${userId}`, expiresAt: Date.now() + 24 * 3600 * 1000, memberId: userId, teamId: 't1' });
  mocks.state = {
    ...ensureAppStateDefaults({ members, currentUser: null, currentTeamId: 't1' } as Partial<AppState> & { members: Member[] }),
    currentUser: members.find(m => m.id === userId) ?? null,
  };
  window.location.hash = '#/help';
  return render(<App />);
}

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  setMaster(true); setFeature('login', true); setFeature('acpwd', true); setFeature('help', true);
  mocks.dispatch.mockReset();
  mocks.rpc.mockReset();
  localStorage.setItem('tbh-privacy-consented', '1');
});
afterEach(() => {
  cleanup();
  window.location.hash = '';
  localStorage.clear(); sessionStorage.clear();
  setMaster(true); setFeature('login', true); setFeature('acpwd', true); setFeature('help', true);
});

describe('帮助与更新说明：直接打开地址', () => {
  it('员工打开 #/help：只看到一句说明，不显示帮助页面的内容', async () => {
    openHelpAs('sun');
    const notice = await screen.findByTestId('admin-only-notice');
    expect(notice.textContent).toContain(ADMIN_ONLY_TEXT);
    expect(screen.queryByTestId('help-page')).toBeNull();
  });

  it('管理员打开 #/help：正常显示帮助页面', async () => {
    openHelpAs('boss');
    expect(await screen.findByTestId('help-page')).toBeTruthy();
    expect(screen.queryByTestId('admin-only-notice')).toBeNull();
  });
});
