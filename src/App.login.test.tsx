/**
 * 登录相关的整体流程测试（渲染整个应用，把状态仓库和云端调用换成模拟实现）：
 * - 登录流程中的账号密码（所有设备一致）
 * - 登录时先取得通行凭证；管理员的管理密码；退出登录时作废凭证
 * - 刷新页面恢复登录状态时，还没有设置密码的先设置再进入；没有有效凭证的回到登录页
 * - 登录成功后回到工作台
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AppState, Member } from '@/types';
import type { ReactElement } from 'react';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { setDevicePassword, readLastLogout, recordLogoutReason, setKeepChoice, clearLoginState } from '@/lib/assistant/loginPrefs';
import { setLoginNotice } from '@/components/account/PasswordStep';
import { hasPasswordChecked } from '@/lib/accountPassword';
import { loadTicket, saveTicket, TICKET_UNAVAILABLE_TEXT, type AppTicket } from '@/lib/appTicket';
import { setPersonalDataOwner, hasPersonalDataOwner, personalDataKey } from '@/lib/assistant/personal';
import { AccountSettings } from '@/components/assistant/AccountSettings';
import App, { landingHash, takeNotifyTarget } from './App';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), dispatch: vi.fn(), state: {} as AppState, useShareTarget: vi.fn(), refreshHeaders: vi.fn(), ownerSeen: [] as string[] }));
// 状态仓库换成固定的测试数据；StoreProvider 直接显示内容
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }),
  StoreProvider: ({ children }: { children?: unknown }) => children,
}));
// 云端：只记录调用了哪个函数、传了什么参数；凭证变化后重新创建客户端这一步只记录调用
vi.mock('@/supabase/client', () => ({
  getSupabaseClient: () => ({ rpc: mocks.rpc, from: () => ({ insert: () => Promise.resolve() }) }),
  setRLSContext: vi.fn(),
  refreshSupabaseHeaders: mocks.refreshHeaders,
}));
// 应用外壳只显示当前页面名；渲染时顺带记下「个人数据此时归属哪位成员」（没有登录人时为 :null）
vi.mock('@/components/layout/Layout', async () => {
  const { createElement } = await import('react');
  const { personalDataKey } = await import('@/lib/assistant/personal');
  return { default: ({ currentPage }: { currentPage: string }) => { mocks.ownerSeen.push(personalDataKey('')); return createElement('div', { 'data-testid': 'app-layout' }, `页面:${currentPage}`); } };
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
// 分享进来的内容默认不处理（下面有一个用例会换成真实处理，验证分享不受影响）
vi.mock('@/hooks/useShareTarget', () => ({ useShareTarget: mocks.useShareTarget }));

const ADMIN: Member = {
  id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '张',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: 't1',
};
const SUN: Member = { ...ADMIN, id: 'sun', name: '孙静', avatar: '孙', role: 'member' };
const UNAVAILABLE_NOTICE = '密码功能暂时不可用，已按原方式登录';
/** 设置密码没有保存成功、已按原方式登录时的提示（原文照抄，避免文案被改坏） */
const SAVE_FAILED_NOTICE = '暂时无法保存密码，已按原方式登录，下次登录时会再次提示';
/** 云端正常签发通行凭证时的返回内容 */
const TICKET_ISSUED = { ok: true, ticket: 'ticket-for-test', expiresAt: '2027-01-15T09:00:00.000+00:00' };

function setState(members: Member[] = [ADMIN, SUN]) {
  mocks.state = ensureAppStateDefaults({
    members, currentUser: null, currentTeamId: 't1',
    teams: [{ id: 't1', name: '测试团队', description: '', avatar: '测', inviteCode: 'ABC123', ownerId: 'boss', settings: {}, createdAt: '', updatedAt: '' }],
    teamMembers: members.map(m => ({ id: `tm-${m.id}`, teamId: 't1', memberId: m.id, role: m.role, permissions: [], joinedAt: '2026-01-01' })),
  } as Partial<AppState> & { members: Member[] });
}

/**
 * 安排云端各函数的返回内容；没有安排到的函数视为调用失败。
 * 每次登录都要先取得通行凭证，所以没有特别安排时，app_issue_ticket 正常返回一张凭证。
 * 同一个函数需要先后返回不同内容时写成数组，按调用顺序取用，最后一个重复使用。
 */
function cloudAnswers(answers: Record<string, unknown>) {
  const plan: Record<string, unknown> = { app_issue_ticket: TICKET_ISSUED, ...answers };
  const used: Record<string, number> = {};
  mocks.rpc.mockImplementation(async (fn: string) => {
    if (!(fn in plan)) return { data: null, error: new Error(`测试没有安排 ${fn} 的返回`) };
    const list = Array.isArray(plan[fn]) ? plan[fn] as unknown[] : [plan[fn]];
    const data = list[Math.min(used[fn] ?? 0, list.length - 1)];
    used[fn] = (used[fn] ?? 0) + 1;
    return data instanceof Error ? { data: null, error: data } : { data, error: null };
  });
}

const searchInput = () => screen.getByPlaceholderText('请输入姓名、手机号、微信号或邮箱');
/** 用姓名搜索的方式登录 */
function loginAs(name: string) {
  fireEvent.change(searchInput(), { target: { value: name } });
  fireEvent.keyDown(searchInput(), { key: 'Enter', code: 'Enter' });
}
function typeIn(testId: string, value: string) { fireEvent.change(screen.getByTestId(testId), { target: { value } }); }
function click(testId: string) { fireEvent.click(screen.getByTestId(testId)); }
const callsTo = (fn: string) => mocks.rpc.mock.calls.filter(c => c[0] === fn);
const inApp = () => screen.getByTestId('app-layout');
/** 等到进入应用，并返回进入的页面名 */
async function enteredPage() { return (await screen.findByTestId('app-layout')).textContent; }

/** 模拟「上次登录时选择了保持登录，然后刷新页面」。withTicket 为 false 表示本机没有保存通行凭证 */
function restoreSession(userId: string, members: Member[] = [ADMIN, SUN], withTicket = true) {
  localStorage.setItem('tbh-current-user', userId);
  localStorage.setItem('tbh-login-time', String(Date.now()));
  if (withTicket) saveTicket({ ticket: `ticket-${userId}`, expiresAt: Date.now() + 24 * 3600 * 1000, memberId: userId, teamId: 't1' });
  setState(members);
  mocks.state = { ...mocks.state, currentUser: members.find(m => m.id === userId) ?? null };
}
/** 本机保存的通行凭证 */
function savedTicket(): AppTicket | null { return loadTicket(); }
/** 只统计密码相关的云端调用（取得通行凭证不属于密码功能） */
const passwordCalls = () => mocks.rpc.mock.calls.filter(c => c[0] !== 'app_issue_ticket' && c[0] !== 'app_revoke_ticket');

/** 把浏览器对象恢复原样；要等应用卸载之后再做，卸载时应用还要用到它 */
let restoreNavigator: (() => void) | null = null;

/** 记录界面里出现过的带 data-testid 的元素，包括一闪而过的 */
function watchShownElements(host: HTMLElement) {
  const testIds: string[] = [];
  const record = (node: Node) => {
    if (!(node instanceof Element)) return;
    for (const el of [node, ...node.querySelectorAll('[data-testid]')]) { const id = el.getAttribute('data-testid'); if (id) testIds.push(id); }
  };
  const observer = new MutationObserver(records => { for (const record_ of records) record_.addedNodes.forEach(record); });
  observer.observe(host, { childList: true, subtree: true });
  return { testIds, stop: () => observer.disconnect() };
}

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  setPersonalDataOwner(null); mocks.ownerSeen.length = 0;
  setMaster(true); setFeature('acpwd', true); setFeature('login', true);
  setLoginNotice(null); takeNotifyTarget();
  window.location.hash = '';
  localStorage.setItem('tbh-privacy-consented', '1');
  // 把日期固定在 2026-12-15：已经开始要求密码
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 15, 9, 0, 0));
  mocks.dispatch.mockReset();
  mocks.rpc.mockReset();
  mocks.useShareTarget.mockReset();
  mocks.refreshHeaders.mockReset();
  setState();
});
afterEach(() => {
  cleanup(); vi.useRealTimers();
  restoreNavigator?.(); restoreNavigator = null;
  setLoginNotice(null); takeNotifyTarget();
  window.location.hash = '';
  localStorage.clear(); sessionStorage.clear();
  setMaster(true); setFeature('acpwd', true); setFeature('login', true);
});

describe('登录流程：还没有设置密码的成员', () => {
  it('登录后先显示「设置登录密码」，说明从 12 月 14 日起需要密码、各设备通用、请牢记；此时还没有进入应用', async () => {
    cloudAnswers({ member_password_status: false });
    render(<App />);
    loginAs('孙静');
    const step = await screen.findByTestId('acct-step');
    expect(screen.getByText('设置登录密码')).toBeTruthy();
    expect(step.textContent).toContain('从 12 月 14 日起');
    expect(step.textContent).toContain('所有设备上通用');
    expect(step.textContent).toContain('请牢记');
    expect(callsTo('member_password_status')[0][1]).toEqual({ p_member_id: 'sun' });
    expect(screen.queryByTestId('app-layout')).toBeNull();
    // 设置密码这一步提供「返回」，回到登录页
    expect(screen.getByTestId('acct-back').textContent).toBe('返回');
  });

  it('设置登录密码的界面如实说明风险：设置之前，别人也能用本人的姓名登录并替本人设置密码', async () => {
    cloudAnswers({ member_password_status: false });
    render(<App />);
    loginAs('孙静');
    const note = (await screen.findByTestId('acct-setup-note')).textContent ?? '';
    expect(note).toContain('在你设置密码之前');
    expect(note).toContain('别人也能用你的姓名登录');
    expect(note).toContain('替你设置密码');
    expect(note).toContain('请尽快设置');
  });

  it('设置密码这一步点「返回」：回到登录表单，不保存密码，也不进入应用', async () => {
    cloudAnswers({ member_password_status: false });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    click('acct-back');
    expect(screen.queryByTestId('acct-step')).toBeNull();
    expect(searchInput()).toBeTruthy();
    expect(callsTo('member_password_set')).toHaveLength(0);
    expect(screen.queryByTestId('app-layout')).toBeNull();
  });

  it('两次输入不一致、或少于 6 位时不保存，并说明原因', async () => {
    cloudAnswers({ member_password_status: false, member_password_set: { ok: true } });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    typeIn('acct-password', 'abc123'); typeIn('acct-confirm', 'abc124'); click('acct-submit');
    expect((await screen.findByTestId('acct-error')).textContent).toBe('两次输入的密码不一致');
    typeIn('acct-password', '123'); typeIn('acct-confirm', '123'); click('acct-submit');
    expect(screen.getByTestId('acct-error').textContent).toBe('密码至少 6 位');
    expect(callsTo('member_password_set')).toHaveLength(0);
    expect(screen.queryByTestId('app-layout')).toBeNull();
  });

  it('设置成功后进入应用', async () => {
    cloudAnswers({ member_password_status: false, member_password_set: { ok: true } });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    typeIn('acct-password', 'abc123'); typeIn('acct-confirm', 'abc123'); click('acct-submit');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(callsTo('member_password_set')[0][1]).toEqual({ p_member_id: 'sun', p_new_password: 'abc123' });
    expect(screen.queryByTestId('acct-step')).toBeNull();
  });

  it('保存时密码功能不可用：不阻止登录，按原方式进入，并提示下次登录时会再次提示', async () => {
    cloudAnswers({ member_password_status: false });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    typeIn('acct-password', 'abc123'); typeIn('acct-confirm', 'abc123'); click('acct-submit');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(screen.getByTestId('login-notice').textContent).toContain(SAVE_FAILED_NOTICE);
  });

  it('云端找不到这位成员的记录：不拦截，继续登录进入应用，并提示下次登录时会再次提示', async () => {
    cloudAnswers({ member_password_status: false, member_password_set: { ok: false, error: 'no_member' } });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    typeIn('acct-password', 'abc123'); typeIn('acct-confirm', 'abc123'); click('acct-submit');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(screen.getByTestId('login-notice').textContent).toContain(SAVE_FAILED_NOTICE);
    // 界面上不再显示「没有找到你的成员信息」这类把人挡住的提示
    expect(screen.queryByTestId('acct-step')).toBeNull();
  });

  it('保存时云端返回了不认识的结果：同样不拦截，按原方式进入', async () => {
    cloudAnswers({ member_password_status: false, member_password_set: { ok: false, error: '不认识的错误' } });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    typeIn('acct-password', 'abc123'); typeIn('acct-confirm', 'abc123'); click('acct-submit');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(screen.getByTestId('login-notice').textContent).toContain(SAVE_FAILED_NOTICE);
  });

  it('只有密码不符合要求时才留在设置界面提示修改：云端判定密码不符合要求', async () => {
    cloudAnswers({ member_password_status: false, member_password_set: { ok: false, error: 'bad_password' } });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    typeIn('acct-password', 'abc123'); typeIn('acct-confirm', 'abc123'); click('acct-submit');
    expect((await screen.findByTestId('acct-error')).textContent).toContain('6 到 64 位');
    expect(screen.queryByTestId('app-layout')).toBeNull();
    expect(screen.queryByTestId('login-notice')).toBeNull();
  });

  it('设置时云端提示这位成员已经有密码：说明原因，不进入应用', async () => {
    cloudAnswers({ member_password_status: false, member_password_set: { ok: false, error: 'old_password_wrong' } });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    typeIn('acct-password', 'abc123'); typeIn('acct-confirm', 'abc123'); click('acct-submit');
    expect((await screen.findByTestId('acct-error')).textContent).toBe('这位成员已经设置了登录密码，请刷新页面后输入密码登录');
    expect(screen.queryByTestId('app-layout')).toBeNull();
  });

  it('注册新成员：也要先设置登录密码，设置之后才去选择团队', async () => {
    cloudAnswers({ member_password_status: false, member_password_set: { ok: true } });
    render(<App />);
    fireEvent.click(screen.getAllByRole('button', { name: '注册' })[0]); // 切到「注册」
    fireEvent.change(screen.getByPlaceholderText('请输入您的姓名'), { target: { value: '新同事' } });
    fireEvent.change(screen.getByPlaceholderText('请输入手机号'), { target: { value: '13800000000' } });
    fireEvent.click(screen.getAllByRole('button', { name: '注册' })[1]); // 提交注册
    expect(await screen.findByText('设置登录密码')).toBeTruthy();
    expect(screen.queryByText('选择团队')).toBeNull();
    typeIn('acct-password', 'abc123'); typeIn('acct-confirm', 'abc123'); click('acct-submit');
    expect(await screen.findByText('选择团队')).toBeTruthy();
    expect(callsTo('member_password_set')[0][1]).toMatchObject({ p_new_password: 'abc123' });
  });

  it('注册的新成员保存密码时云端还没有他的记录：不拦截，继续去选择团队', async () => {
    cloudAnswers({ member_password_status: false, member_password_set: { ok: false, error: 'no_member' } });
    render(<App />);
    fireEvent.click(screen.getAllByRole('button', { name: '注册' })[0]);
    fireEvent.change(screen.getByPlaceholderText('请输入您的姓名'), { target: { value: '新同事' } });
    fireEvent.change(screen.getByPlaceholderText('请输入手机号'), { target: { value: '13800000000' } });
    fireEvent.click(screen.getAllByRole('button', { name: '注册' })[1]);
    await screen.findByText('设置登录密码');
    typeIn('acct-password', 'abc123'); typeIn('acct-confirm', 'abc123'); click('acct-submit');
    expect(await screen.findByText('选择团队')).toBeTruthy();
    expect(callsTo('member_password_set')).toHaveLength(1);
  });

  it('注册新成员时开关关闭：与原来一样，直接去选择团队', async () => {
    setFeature('acpwd', false);
    cloudAnswers({});
    render(<App />);
    fireEvent.click(screen.getAllByRole('button', { name: '注册' })[0]);
    fireEvent.change(screen.getByPlaceholderText('请输入您的姓名'), { target: { value: '新同事' } });
    fireEvent.change(screen.getByPlaceholderText('请输入手机号'), { target: { value: '13800000000' } });
    fireEvent.click(screen.getAllByRole('button', { name: '注册' })[1]);
    expect(await screen.findByText('选择团队')).toBeTruthy();
    // 不调用密码相关的云端函数；取得通行凭证不属于密码功能，仍然会调用
    expect(passwordCalls()).toHaveLength(0);
    expect(callsTo('app_issue_ticket')).toHaveLength(1);
  });
});

describe('登录流程：已经设置密码的成员', () => {
  it('必须输入密码：密码正确才进入应用', async () => {
    cloudAnswers({ member_password_status: true, member_password_verify: { result: 'ok' } });
    render(<App />);
    loginAs('孙静');
    expect(await screen.findByText('请输入登录密码')).toBeTruthy();
    expect(screen.queryByTestId('app-layout')).toBeNull();
    // 停在密码界面时还没有写入登录状态：此时刷新页面不会绕过密码直接进入应用
    expect(localStorage.getItem('tbh-current-user')).toBeNull();
    expect(sessionStorage.getItem('tbh-current-user')).toBeNull();
    typeIn('acct-password', 'abc123'); click('acct-submit');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(callsTo('member_password_verify')[0][1]).toEqual({ p_member_id: 'sun', p_password: 'abc123' });
  });

  it('密码不正确：提示「密码不正确」，不能进入应用，可以再试', async () => {
    cloudAnswers({ member_password_status: true, member_password_verify: [{ result: 'wrong' }, { result: 'ok' }] });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    typeIn('acct-password', '错误密码'); click('acct-submit');
    expect((await screen.findByTestId('acct-error')).textContent).toBe('密码不正确');
    expect(screen.queryByTestId('app-layout')).toBeNull();
    typeIn('acct-password', 'abc123'); click('acct-submit');
    expect(await enteredPage()).toBe('页面:dashboard');
  });

  it('输错次数过多被锁定：提示等待的秒数，不能进入应用', async () => {
    cloudAnswers({ member_password_status: true, member_password_verify: { result: 'locked', waitSeconds: 120 } });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    typeIn('acct-password', 'abc123'); click('acct-submit');
    expect((await screen.findByTestId('acct-error')).textContent).toBe('尝试次数过多，请 120 秒后再试');
    expect(screen.queryByTestId('app-layout')).toBeNull();
  });

  it('没有输入密码就提交：提示输入密码，不请求云端', async () => {
    cloudAnswers({ member_password_status: true });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    click('acct-submit');
    expect((await screen.findByTestId('acct-error')).textContent).toBe('请输入登录密码');
    expect(callsTo('member_password_verify')).toHaveLength(0);
  });

  it('密码刚被管理员重置（云端已没有密码）：转到「设置登录密码」', async () => {
    cloudAnswers({ member_password_status: true, member_password_verify: { result: 'none' }, member_password_set: { ok: true } });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    typeIn('acct-password', '旧密码'); click('acct-submit');
    expect(await screen.findByText('设置登录密码')).toBeTruthy();
    expect(screen.getByTestId('acct-notice').textContent).toContain('已被重置');
    typeIn('acct-password', 'new123'); typeIn('acct-confirm', 'new123'); click('acct-submit');
    expect(await enteredPage()).toBe('页面:dashboard');
  });

  it('核对密码时密码功能不可用：不阻止登录，按原方式进入，并给出一条提示', async () => {
    cloudAnswers({ member_password_status: true });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    typeIn('acct-password', 'abc123'); click('acct-submit');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(screen.getByTestId('login-notice').textContent).toContain(UNAVAILABLE_NOTICE);
  });

  it('点「返回」回到登录表单，换一个账号登录', async () => {
    cloudAnswers({ member_password_status: true });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    click('acct-back');
    expect(screen.queryByTestId('acct-step')).toBeNull();
    expect(searchInput()).toBeTruthy();
  });

  it('在这台设备上还设过本机密码的成员：先验证本机密码，通过后才到账号密码这一步', async () => {
    if (!(typeof crypto !== 'undefined' && crypto.subtle)) return;
    await setDevicePassword('sun', 'abcd');
    cloudAnswers({ member_password_status: true, member_password_verify: { result: 'ok' } });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('pw-gate');
    expect(callsTo('member_password_status')).toHaveLength(0); // 本机密码通过之前不查账号密码
    typeIn('pw-input', 'abcd'); click('pw-submit');
    await screen.findByTestId('acct-step');
    expect(callsTo('member_password_status')).toHaveLength(1);
    typeIn('acct-password', 'abc123'); click('acct-submit');
    expect(await enteredPage()).toBe('页面:dashboard');
  });
});

describe('登录流程：不需要密码的情况与原来一致', () => {
  it('查不到密码状态（网络故障或云端函数缺失）：按原方式进入应用，并给出一条提示', async () => {
    cloudAnswers({});
    render(<App />);
    loginAs('孙静');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(screen.getByTestId('login-notice').textContent).toContain(UNAVAILABLE_NOTICE);
    expect(screen.queryByTestId('acct-step')).toBeNull();
  });

  it('管理员不需要密码：不查询密码状态，直接进入应用', async () => {
    cloudAnswers({});
    render(<App />);
    loginAs('张明');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(callsTo('member_password_status')).toHaveLength(0);
    expect(screen.queryByTestId('login-notice')).toBeNull();
  });

  it('开关关闭时：没有密码界面和拦截，也不调用密码相关的云端函数', async () => {
    setFeature('acpwd', false);
    cloudAnswers({});
    render(<App />);
    loginAs('孙静');
    expect(await enteredPage()).toBe('页面:dashboard');
    // 取得通行凭证（app_issue_ticket）不属于密码功能，开关关闭时同样要取得
    expect(passwordCalls()).toHaveLength(0);
    expect(callsTo('app_issue_ticket')).toHaveLength(1);
    expect(screen.queryByTestId('acct-step')).toBeNull();
    expect(screen.queryByTestId('login-notice')).toBeNull();
  });

  it('12 月 13 日还不要求密码，登录后直接进入应用', async () => {
    vi.setSystemTime(new Date(2026, 11, 13, 9, 0, 0));
    cloudAnswers({});
    render(<App />);
    loginAs('孙静');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(callsTo('member_password_status')).toHaveLength(0);
  });

  it('开关关闭时不影响总开关：界面总开关关闭，账号密码照样生效', async () => {
    setMaster(false);
    cloudAnswers({ member_password_status: false });
    render(<App />);
    loginAs('孙静');
    expect(await screen.findByText('设置登录密码')).toBeTruthy();
  });
});

/** 用姓名、手机号注册一位新成员 */
function registerNewMember() {
  fireEvent.click(screen.getAllByRole('button', { name: '注册' })[0]); // 切到「注册」
  fireEvent.change(screen.getByPlaceholderText('请输入您的姓名'), { target: { value: '新同事' } });
  fireEvent.change(screen.getByPlaceholderText('请输入手机号'), { target: { value: '13800000000' } });
  fireEvent.click(screen.getAllByRole('button', { name: '注册' })[1]); // 提交注册
}
/** 让这位成员同时属于测试团队（t1）和第二团队（t2） */
function joinSecondTeam(userId: string) {
  mocks.state = {
    ...mocks.state,
    teams: [...mocks.state.teams, { id: 't2', name: '第二团队', description: '', avatar: '第', inviteCode: 'XYZ789', ownerId: 'boss', settings: {}, createdAt: '', updatedAt: '' }],
    teamMembers: [...mocks.state.teamMembers, { id: `tm-${userId}-t2`, teamId: 't2', memberId: userId, role: 'member', permissions: [], joinedAt: '2026-01-01' }],
  };
}
const ticketCalls = () => callsTo('app_issue_ticket').map(c => c[1]);

describe('登录流程：先取得通行凭证', () => {
  it('取得凭证之后才进入应用：凭证带有成员和团队，保存在本机，云端客户端先带上它', async () => {
    cloudAnswers({});
    render(<App />);
    loginAs('张明');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(ticketCalls()).toEqual([{ p_member_id: 'boss', p_team_id: 't1' }]);
    expect(savedTicket()).toMatchObject({ ticket: 'ticket-for-test', memberId: 'boss', teamId: 't1' });
    expect(localStorage.getItem('tbh-current-user')).toBe('boss');
    // 进入应用时会设置当前团队：云端客户端在这之前就已经带上了凭证
    const enterApp = mocks.dispatch.mock.calls.findIndex(c => c[0].type === 'SET_CURRENT_TEAM');
    expect(enterApp).toBeGreaterThanOrEqual(0);
    expect(mocks.refreshHeaders.mock.invocationCallOrder[0]).toBeLessThan(mocks.dispatch.mock.invocationCallOrder[enterApp]);
  });

  it('取不到凭证（网络错误）：显示「暂时无法登录，请稍后重试」，不进入应用；之后可以重新登录', async () => {
    cloudAnswers({ app_issue_ticket: new Error('网络断开') });
    render(<App />);
    loginAs('张明');
    expect(await screen.findByText(TICKET_UNAVAILABLE_TEXT)).toBeTruthy();
    expect(screen.queryByTestId('app-layout')).toBeNull();
    expect(savedTicket()).toBeNull();
    // 没有进入应用，也就不写入登录状态：此时刷新页面不会绕过这一步
    expect(localStorage.getItem('tbh-current-user')).toBeNull();
    expect(sessionStorage.getItem('tbh-current-user')).toBeNull();
    // 停留在登录页，而不是空白的页面；网络恢复后重新登录即可
    expect(searchInput()).toBeTruthy();
    cloudAnswers({ app_issue_ticket: TICKET_ISSUED });
    loginAs('张明');
    expect(await enteredPage()).toBe('页面:dashboard');
  });

  it('取不到凭证（云端找不到这位成员）：同样不进入应用', async () => {
    cloudAnswers({ app_issue_ticket: { ok: false, error: 'no_member' } });
    render(<App />);
    loginAs('张明');
    expect(await screen.findByText(TICKET_UNAVAILABLE_TEXT)).toBeTruthy();
    expect(screen.queryByTestId('app-layout')).toBeNull();
    expect(localStorage.getItem('tbh-current-user')).toBeNull();
    expect(mocks.refreshHeaders).not.toHaveBeenCalled();
  });

  it('需要密码的成员：密码核对通过之前不取凭证；通过后把输入的密码交给签发函数', async () => {
    cloudAnswers({ member_password_status: true, member_password_verify: { result: 'ok' } });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    expect(callsTo('app_issue_ticket')).toHaveLength(0);
    typeIn('acct-password', 'abc123'); click('acct-submit');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(ticketCalls()).toEqual([{ p_member_id: 'sun', p_team_id: 't1', p_password: 'abc123' }]);
    expect(savedTicket()).toMatchObject({ memberId: 'sun', teamId: 't1' });
  });

  it('还没有设置密码的成员：设置密码之后，带着刚设置的密码取得凭证', async () => {
    cloudAnswers({ member_password_status: false, member_password_set: { ok: true } });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    typeIn('acct-password', 'abc123'); typeIn('acct-confirm', 'abc123'); click('acct-submit');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(ticketCalls()).toEqual([{ p_member_id: 'sun', p_team_id: 't1', p_password: 'abc123' }]);
  });

  it('新注册的成员：设置密码之后同样取得凭证，团队编号为空', async () => {
    cloudAnswers({ member_password_status: false, member_password_set: { ok: true } });
    render(<App />);
    registerNewMember();
    await screen.findByTestId('acct-step');
    expect(callsTo('app_issue_ticket')).toHaveLength(0);
    typeIn('acct-password', 'abc123'); typeIn('acct-confirm', 'abc123'); click('acct-submit');
    expect(await screen.findByText('选择团队')).toBeTruthy();
    expect(ticketCalls()).toEqual([{ p_member_id: expect.any(String), p_team_id: '', p_password: 'abc123' }]);
    // 凭证属于这位新成员（编号是刚生成的），还没有团队
    expect(savedTicket()).toMatchObject({ teamId: '' });
    expect(savedTicket()?.memberId).toMatch(/^m_/);
    expect(screen.queryByTestId('app-layout')).toBeNull();
  });

  it('新注册的成员在云端还没有记录、取不到凭证：显示提示，不去选择团队，也不进入应用', async () => {
    cloudAnswers({ member_password_status: false, member_password_set: { ok: true }, app_issue_ticket: { ok: false, error: 'no_member' } });
    render(<App />);
    registerNewMember();
    await screen.findByTestId('acct-step');
    typeIn('acct-password', 'abc123'); typeIn('acct-confirm', 'abc123'); click('acct-submit');
    expect(await screen.findByText(TICKET_UNAVAILABLE_TEXT)).toBeTruthy();
    expect(screen.queryByText('选择团队')).toBeNull();
    expect(screen.queryByTestId('app-layout')).toBeNull();
  });

  it('还没有团队的成员：先取得不带团队的凭证再去选择团队；加入团队后重新取得带团队编号的凭证', async () => {
    mocks.state = { ...mocks.state, teamMembers: [] };
    cloudAnswers({ member_password_status: false, member_password_set: { ok: true }, join_team_by_code: { team_id: 't2' } });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    typeIn('acct-password', 'abc123'); typeIn('acct-confirm', 'abc123'); click('acct-submit');
    expect(await screen.findByText('选择团队')).toBeTruthy();
    expect(ticketCalls()).toEqual([{ p_member_id: 'sun', p_team_id: '', p_password: 'abc123' }]);
    expect(screen.queryByTestId('app-layout')).toBeNull();

    // 「邀请码加入」页签里输入邀请码
    fireEvent.click(screen.getByRole('button', { name: '邀请码加入' }));
    fireEvent.change(screen.getByPlaceholderText('输入6位邀请码'), { target: { value: 'ABC123' } });
    fireEvent.click(screen.getByRole('button', { name: '加入团队' }));
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(ticketCalls()).toEqual([
      { p_member_id: 'sun', p_team_id: '', p_password: 'abc123' },
      { p_member_id: 'sun', p_team_id: 't2', p_password: 'abc123' },
    ]);
    expect(savedTicket()).toMatchObject({ memberId: 'sun', teamId: 't2', ticket: 'ticket-for-test' });
    expect(callsTo('join_team_by_code')).toHaveLength(1);
  });

  it('创建团队之后：同样重新取得带团队编号的凭证', async () => {
    mocks.state = { ...mocks.state, teamMembers: [] };
    cloudAnswers({ create_team: { team_id: 't3' } });
    render(<App />);
    loginAs('张明');
    await screen.findByText('选择团队');
    fireEvent.click(screen.getAllByRole('button', { name: '创建团队' })[0]); // 切到「创建团队」
    fireEvent.change(screen.getByPlaceholderText('输入团队名称'), { target: { value: '新团队' } });
    fireEvent.click(screen.getAllByRole('button', { name: '创建团队' })[1]); // 提交
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(ticketCalls()).toEqual([{ p_member_id: 'boss', p_team_id: '' }, { p_member_id: 'boss', p_team_id: 't3' }]);
    expect(savedTicket()).toMatchObject({ memberId: 'boss', teamId: 't3' });
  });

  it('在几个团队里选择一个：选定后重新取得带团队编号的凭证', async () => {
    joinSecondTeam('boss');
    cloudAnswers({});
    render(<App />);
    loginAs('张明');
    await screen.findByText('选择团队');
    expect(ticketCalls()).toEqual([{ p_member_id: 'boss', p_team_id: '' }]);
    expect(screen.queryByTestId('app-layout')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /第二团队/ }));
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(ticketCalls()).toEqual([{ p_member_id: 'boss', p_team_id: '' }, { p_member_id: 'boss', p_team_id: 't2' }]);
    expect(savedTicket()).toMatchObject({ memberId: 'boss', teamId: 't2' });
  });

  it('加入团队后取不到凭证：留在选择团队页并说明原因，不进入应用；点「重试」只重新取凭证，不重复加入', async () => {
    mocks.state = { ...mocks.state, teamMembers: [] };
    cloudAnswers({ member_password_status: false, member_password_set: { ok: true }, join_team_by_code: { team_id: 't2' }, app_issue_ticket: [TICKET_ISSUED, new Error('网络断开'), TICKET_ISSUED] });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    typeIn('acct-password', 'abc123'); typeIn('acct-confirm', 'abc123'); click('acct-submit');
    await screen.findByText('选择团队');
    fireEvent.click(screen.getByRole('button', { name: '邀请码加入' }));
    fireEvent.change(screen.getByPlaceholderText('输入6位邀请码'), { target: { value: 'ABC123' } });
    fireEvent.click(screen.getByRole('button', { name: '加入团队' }));
    expect(await screen.findByText(TICKET_UNAVAILABLE_TEXT)).toBeTruthy();
    expect(screen.getByText('选择团队')).toBeTruthy(); // 仍停留在选择团队页
    expect(screen.queryByTestId('app-layout')).toBeNull();
    expect(localStorage.getItem('tbh-current-team')).toBeNull();

    click('team-retry');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(ticketCalls()[2]).toEqual({ p_member_id: 'sun', p_team_id: 't2', p_password: 'abc123' });
    expect(callsTo('join_team_by_code')).toHaveLength(1);
    expect(screen.queryByTestId('team-retry')).toBeNull();
  });

  it('只属于一个团队的成员：只取一次凭证，直接带有团队编号', async () => {
    cloudAnswers({ member_password_status: true, member_password_verify: { result: 'ok' } });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    typeIn('acct-password', 'abc123'); click('acct-submit');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(ticketCalls()).toHaveLength(1);
    expect(ticketCalls()[0]).toEqual({ p_member_id: 'sun', p_team_id: 't1', p_password: 'abc123' });
  });
});

describe('登录流程：管理员的管理密码', () => {
  /** 云端：第一次不带密码去取凭证时要求密码，带上密码后正常签发 */
  const ADMIN_PASSWORD_REQUIRED = { app_issue_ticket: [{ ok: false, error: 'password_required' }, TICKET_ISSUED], member_password_verify: { result: 'ok' } };

  it('已经设置管理密码：要先输入管理密码，核对通过后进入应用；密码交给签发函数', async () => {
    cloudAnswers(ADMIN_PASSWORD_REQUIRED);
    render(<App />);
    loginAs('张明');
    expect(await screen.findByText('请输入管理密码')).toBeTruthy();
    expect(screen.getByLabelText('管理密码')).toBeTruthy();
    expect(screen.queryByTestId('app-layout')).toBeNull();
    expect(localStorage.getItem('tbh-current-user')).toBeNull(); // 停在密码界面时还没有登录
    // 不查询密码状态：管理员不强制设置密码，云端要求核对时才请他输入
    expect(callsTo('member_password_status')).toHaveLength(0);
    expect(callsTo('member_password_verify')).toHaveLength(0);

    typeIn('acct-password', 'boss123'); click('acct-submit');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(callsTo('member_password_verify')[0][1]).toEqual({ p_member_id: 'boss', p_password: 'boss123' });
    expect(ticketCalls()).toEqual([
      { p_member_id: 'boss', p_team_id: 't1' },
      { p_member_id: 'boss', p_team_id: 't1', p_password: 'boss123' },
    ]);
    expect(savedTicket()).toMatchObject({ memberId: 'boss', teamId: 't1' });
  });

  it('管理密码不正确：提示「密码不正确」，不能进入应用', async () => {
    cloudAnswers({ ...ADMIN_PASSWORD_REQUIRED, member_password_verify: { result: 'wrong' } });
    render(<App />);
    loginAs('张明');
    await screen.findByText('请输入管理密码');
    typeIn('acct-password', '错误密码'); click('acct-submit');
    expect((await screen.findByTestId('acct-error')).textContent).toBe('密码不正确');
    expect(screen.queryByTestId('app-layout')).toBeNull();
    expect(ticketCalls()).toHaveLength(1); // 核对没有通过：不带着错误的密码去取凭证
  });

  it('管理密码输错次数过多被锁定：提示等待的秒数，不能进入应用', async () => {
    cloudAnswers({ ...ADMIN_PASSWORD_REQUIRED, member_password_verify: { result: 'locked', waitSeconds: 120 } });
    render(<App />);
    loginAs('张明');
    await screen.findByTestId('acct-step');
    typeIn('acct-password', 'boss123'); click('acct-submit');
    expect((await screen.findByTestId('acct-error')).textContent).toBe('尝试次数过多，请 120 秒后再试');
    expect(screen.queryByTestId('app-layout')).toBeNull();
  });

  it('没有输入管理密码就提交：提示输入管理密码，不请求云端', async () => {
    cloudAnswers(ADMIN_PASSWORD_REQUIRED);
    render(<App />);
    loginAs('张明');
    await screen.findByTestId('acct-step');
    click('acct-submit');
    expect((await screen.findByTestId('acct-error')).textContent).toBe('请输入管理密码');
    expect(callsTo('member_password_verify')).toHaveLength(0);
  });

  it('点「返回」回到登录表单，不进入应用', async () => {
    cloudAnswers(ADMIN_PASSWORD_REQUIRED);
    render(<App />);
    loginAs('张明');
    await screen.findByTestId('acct-step');
    click('acct-back');
    expect(screen.queryByTestId('acct-step')).toBeNull();
    expect(searchInput()).toBeTruthy();
    expect(screen.queryByTestId('app-layout')).toBeNull();
  });

  it('管理员现在没有管理密码了（云端已经没有他的密码记录）：不需要输入，直接进入应用', async () => {
    cloudAnswers({ app_issue_ticket: [{ ok: false, error: 'password_required' }, TICKET_ISSUED], member_password_verify: { result: 'none' } });
    render(<App />);
    loginAs('张明');
    await screen.findByTestId('acct-step');
    typeIn('acct-password', '原来的密码'); click('acct-submit');
    // 不会转到「设置登录密码」：管理员不强制设置密码
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(screen.queryByText('设置登录密码')).toBeNull();
    expect(ticketCalls()[1]).toEqual({ p_member_id: 'boss', p_team_id: 't1' });
  });

  it('核对管理密码时密码功能不可用：带着输入的密码继续取凭证，由云端核对', async () => {
    cloudAnswers({ app_issue_ticket: [{ ok: false, error: 'password_required' }, TICKET_ISSUED] });
    render(<App />);
    loginAs('张明');
    await screen.findByTestId('acct-step');
    typeIn('acct-password', 'boss123'); click('acct-submit');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(ticketCalls()[1]).toEqual({ p_member_id: 'boss', p_team_id: 't1', p_password: 'boss123' });
  });

  it('账号密码的开关关闭时：设了管理密码的管理员同样要输入管理密码（不输入就取不到凭证）', async () => {
    setFeature('acpwd', false);
    cloudAnswers(ADMIN_PASSWORD_REQUIRED);
    render(<App />);
    loginAs('张明');
    await screen.findByText('请输入管理密码');
    expect(screen.queryByTestId('app-layout')).toBeNull();
    typeIn('acct-password', 'boss123'); click('acct-submit');
    expect(await enteredPage()).toBe('页面:dashboard');
  });
});

describe('退出登录', () => {
  it('退出登录：作废凭证、清除本机保存的凭证，并让云端客户端去掉请求头', async () => {
    restoreSession('sun');
    cloudAnswers({ app_revoke_ticket: null }); // 这个云端函数没有返回内容
    render(<AccountSettings />);
    expect(savedTicket()?.ticket).toBe('ticket-sun');
    click('account-logout');
    expect(readLastLogout()?.reason).toBe('explicit');
    // 本机的凭证立即清除，登录状态也清除
    expect(savedTicket()).toBeNull();
    expect(localStorage.getItem('tbh-app-ticket')).toBeNull();
    expect(localStorage.getItem('tbh-current-user')).toBeNull();
    expect(mocks.dispatch).toHaveBeenCalledWith({ type: 'SET_CURRENT_USER', payload: null });
    // 云端客户端去掉请求头
    expect(mocks.refreshHeaders).toHaveBeenCalledTimes(1);
    // 向云端作废这张凭证
    await waitFor(() => expect(callsTo('app_revoke_ticket')).toHaveLength(1));
    expect(callsTo('app_revoke_ticket')[0][1]).toEqual({ p_ticket: 'ticket-sun' });
  });

  it('作废凭证没有成功（网络错误）也没有关系：本机的凭证照样清除，云端客户端照样去掉请求头', async () => {
    restoreSession('sun');
    cloudAnswers({ app_revoke_ticket: new Error('网络断开') });
    render(<AccountSettings />);
    click('account-logout');
    expect(savedTicket()).toBeNull();
    expect(localStorage.getItem('tbh-current-user')).toBeNull();
    expect(mocks.refreshHeaders).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(callsTo('app_revoke_ticket')).toHaveLength(1));
    expect(callsTo('app_revoke_ticket')[0][1]).toEqual({ p_ticket: 'ticket-sun' });
  });
});

describe('刷新页面恢复登录状态：没有有效的通行凭证', () => {
  it('本机没有凭证（例如更新到新版本之后）：清除登录状态，回到登录页，不进入应用', async () => {
    restoreSession('boss', [ADMIN, SUN], false);
    cloudAnswers({});
    render(<App />);
    expect(searchInput()).toBeTruthy();
    expect(screen.queryByTestId('app-layout')).toBeNull();
    expect(localStorage.getItem('tbh-current-user')).toBeNull();
    expect(sessionStorage.getItem('tbh-current-user')).toBeNull();
    expect(mocks.dispatch).toHaveBeenCalledWith({ type: 'SET_CURRENT_USER', payload: null });
    expect(callsTo('member_password_status')).toHaveLength(0); // 没有进入应用，也就不做进入应用前的检查

    // 重新登录：取得凭证后进入应用
    loginAs('张明');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(ticketCalls()).toEqual([{ p_member_id: 'boss', p_team_id: 't1' }]);
  });

  it('凭证已经过期：同样回到登录页，并清掉这条存储', async () => {
    restoreSession('boss');
    saveTicket({ ticket: 'expired-ticket', expiresAt: Date.now() - 1, memberId: 'boss', teamId: 't1' });
    cloudAnswers({});
    render(<App />);
    expect(searchInput()).toBeTruthy();
    expect(screen.queryByTestId('app-layout')).toBeNull();
    expect(localStorage.getItem('tbh-app-ticket')).toBeNull();
    expect(localStorage.getItem('tbh-current-user')).toBeNull();
  });

  it('凭证的内容损坏：同样回到登录页', async () => {
    restoreSession('boss');
    localStorage.setItem('tbh-app-ticket', '不是 JSON');
    cloudAnswers({});
    render(<App />);
    expect(searchInput()).toBeTruthy();
    expect(screen.queryByTestId('app-layout')).toBeNull();
    expect(localStorage.getItem('tbh-app-ticket')).toBeNull();
  });

  it('有有效的凭证：照常恢复，不出现登录页，也不重新取凭证', async () => {
    restoreSession('boss');
    cloudAnswers({});
    render(<App />);
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(screen.queryByPlaceholderText('请输入姓名、手机号、微信号或邮箱')).toBeNull();
    expect(ticketCalls()).toHaveLength(0);
  });
});

describe('刷新页面恢复登录状态：还没有设置密码的先设置再进入', () => {
  it('还没有设置密码：先显示「设置登录密码」，设置成功后才进入应用', async () => {
    restoreSession('sun');
    cloudAnswers({ member_password_status: false, member_password_set: { ok: true } });
    render(<App />);
    const step = await screen.findByTestId('acct-step');
    expect(screen.getByText('设置登录密码')).toBeTruthy();
    expect(step.textContent).toContain('孙静');
    expect(screen.queryByTestId('app-layout')).toBeNull(); // 设置之前应用还没有打开
    typeIn('acct-password', 'abc123'); typeIn('acct-confirm', 'abc123'); click('acct-submit');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(screen.queryByTestId('acct-step')).toBeNull();
  });

  it('检查期间先显示「正在进入」，不显示应用', async () => {
    restoreSession('sun');
    let answer: (value: unknown) => void = () => {};
    mocks.rpc.mockImplementation(() => new Promise(resolve => { answer = (data: unknown) => resolve({ data, error: null }); }));
    render(<App />);
    expect(screen.getByTestId('acct-checking').textContent).toContain('正在检查登录密码');
    expect(screen.queryByTestId('app-layout')).toBeNull();
    await waitFor(() => expect(callsTo('member_password_status')).toHaveLength(1)); // 等应用真正发起查询
    await act(async () => { answer(true); });
    expect(await enteredPage()).toBe('页面:dashboard');
  });

  it('已经设置密码：第一次打开时向云端查询，并记在本机；之后打开不再查询，也不出现「正在检查」', async () => {
    restoreSession('sun');
    cloudAnswers({ member_password_status: true });
    const first = render(<App />);
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(callsTo('member_password_status')).toHaveLength(1);
    expect(callsTo('member_password_verify')).toHaveLength(0);
    expect(hasPasswordChecked('sun')).toBe(true);
    first.unmount();

    const host = document.createElement('div');
    document.body.appendChild(host);
    const shown = watchShownElements(host);
    const second = render(<App />, { container: host });
    expect((await screen.findByTestId('app-layout')).textContent).toBe('页面:dashboard');
    shown.stop();
    expect(callsTo('member_password_status')).toHaveLength(1); // 第二次打开：没有再查询
    expect(shown.testIds).not.toContain('acct-checking');
    expect(screen.queryByTestId('acct-step')).toBeNull();
    second.unmount();
    host.remove();
  });

  it('换了一位成员使用这台设备：仍然会先查询', async () => {
    const LI: Member = { ...SUN, id: 'li', name: '李四', avatar: '李' };
    restoreSession('sun', [ADMIN, SUN, LI]);
    cloudAnswers({ member_password_status: true });
    const first = render(<App />);
    await enteredPage();
    first.unmount();

    restoreSession('li', [ADMIN, SUN, LI]);
    render(<App />);
    await enteredPage();
    expect(callsTo('member_password_status').map(c => c[1])).toEqual([{ p_member_id: 'sun' }, { p_member_id: 'li' }]);
    expect(hasPasswordChecked('sun')).toBe(true);
    expect(hasPasswordChecked('li')).toBe(true);
  });

  it('还没有设置密码、或者查不到结果：不记录，下次打开仍然查询', async () => {
    restoreSession('sun');
    cloudAnswers({ member_password_status: [false, new Error('网络断开'), true] });
    const first = render(<App />);
    await screen.findByTestId('acct-step'); // 第一次：还没有设置密码
    click('acct-back');
    await enteredPage();
    expect(hasPasswordChecked('sun')).toBe(false);
    first.unmount();

    const second = render(<App />); // 第二次：查不到结果，直接进入
    await enteredPage();
    expect(hasPasswordChecked('sun')).toBe(false);
    second.unmount();

    render(<App />); // 第三次：查到已设置密码
    await enteredPage();
    expect(callsTo('member_password_status')).toHaveLength(3);
    expect(hasPasswordChecked('sun')).toBe(true);
  });

  it('本机记录只用于打开应用：重新登录仍然要向云端查询，并且输入正确的密码', async () => {
    restoreSession('sun');
    cloudAnswers({ member_password_status: [true, true], member_password_verify: [{ result: 'wrong' }, { result: 'ok' }] });
    const first = render(<App />);
    await enteredPage(); // 第一次打开：查询后记在本机
    expect(hasPasswordChecked('sun')).toBe(true);
    first.unmount();

    // 退出登录后重新登录
    localStorage.removeItem('tbh-current-user'); localStorage.removeItem('tbh-login-time');
    setState();
    render(<App />);
    loginAs('孙静');
    expect(await screen.findByText('请输入登录密码')).toBeTruthy();
    expect(callsTo('member_password_status')).toHaveLength(2);
    expect(screen.queryByTestId('app-layout')).toBeNull();
    typeIn('acct-password', '错误密码'); click('acct-submit');
    expect((await screen.findByTestId('acct-error')).textContent).toBe('密码不正确');
    expect(screen.queryByTestId('app-layout')).toBeNull();
    typeIn('acct-password', 'abc123'); click('acct-submit');
    expect(await enteredPage()).toBe('页面:dashboard');
  });

  it('云端找不到这位成员的记录：不拦截，进入应用，并提示下次登录时会再次提示', async () => {
    restoreSession('sun');
    cloudAnswers({ member_password_status: false, member_password_set: { ok: false, error: 'no_member' } });
    render(<App />);
    await screen.findByTestId('acct-step');
    typeIn('acct-password', 'abc123'); typeIn('acct-confirm', 'abc123'); click('acct-submit');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(screen.getByTestId('login-notice').textContent).toContain(SAVE_FAILED_NOTICE);
    expect(hasPasswordChecked('sun')).toBe(false); // 没有保存成功，不记录
  });

  it('可以点「稍后再说」先进入应用：不保存密码，下次打开时仍会提醒', async () => {
    restoreSession('sun');
    cloudAnswers({ member_password_status: false });
    const first = render(<App />);
    await screen.findByTestId('acct-step');
    expect(screen.getByTestId('acct-back').textContent).toBe('稍后再说');
    click('acct-back');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(callsTo('member_password_set')).toHaveLength(0);
    first.unmount();

    render(<App />);
    expect(await screen.findByTestId('acct-step')).toBeTruthy();
    expect(callsTo('member_password_status')).toHaveLength(2);
  });

  it('密码功能不可用：直接进入应用', async () => {
    restoreSession('sun');
    cloudAnswers({});
    render(<App />);
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(screen.queryByTestId('acct-step')).toBeNull();
    expect(screen.queryByTestId('acct-checking')).toBeNull();
  });

  it('管理员、开关关闭、12 月 13 日：直接进入应用，不查询密码状态', async () => {
    restoreSession('boss');
    cloudAnswers({});
    const view = render(<App />);
    expect(await enteredPage()).toBe('页面:dashboard');
    view.unmount();

    setFeature('acpwd', false);
    restoreSession('sun');
    const off = render(<App />);
    expect(await enteredPage()).toBe('页面:dashboard');
    off.unmount();
    setFeature('acpwd', true);

    vi.setSystemTime(new Date(2026, 11, 13, 9, 0, 0));
    restoreSession('sun');
    render(<App />);
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(callsTo('member_password_status')).toHaveLength(0);
  });

  it('「登录自主」开关关闭时，账号密码照样生效', async () => {
    setFeature('login', false);
    restoreSession('sun');
    cloudAnswers({ member_password_status: false });
    render(<App />);
    expect(await screen.findByText('设置登录密码')).toBeTruthy();
    expect(screen.queryByTestId('app-layout')).toBeNull();
  });

  it('刚在登录页完成登录的成员：进入应用时不重复检查，也不出现「正在检查」的界面', async () => {
    cloudAnswers({ member_password_status: true, member_password_verify: { result: 'ok' } });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const shown = watchShownElements(host);
    render(<App />, { container: host });
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    typeIn('acct-password', 'abc123'); click('acct-submit');
    await enteredPage();
    shown.stop();
    expect(callsTo('member_password_status')).toHaveLength(1); // 只在登录流程里查了一次
    expect(shown.testIds).toContain('acct-step');
    expect(shown.testIds).not.toContain('acct-checking');
  });
});

describe('登录成功后回到工作台', () => {
  it('地址栏里留着上次的页面：登录后进入工作台', async () => {
    window.location.hash = '#/tasks';
    cloudAnswers({});
    render(<App />);
    expect(searchInput()).toBeTruthy(); // 还在登录页
    loginAs('张明');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(window.location.hash).toBe('#/dashboard');
  });

  it('需要密码的成员设置密码之后，同样进入工作台', async () => {
    window.location.hash = '#/knowledge';
    cloudAnswers({ member_password_status: false, member_password_set: { ok: true } });
    render(<App />);
    loginAs('孙静');
    await screen.findByTestId('acct-step');
    typeIn('acct-password', 'abc123'); typeIn('acct-confirm', 'abc123'); click('acct-submit');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(window.location.hash).toBe('#/dashboard');
  });

  it('地址栏里已经是工作台，或者还是空的：进入工作台', async () => {
    cloudAnswers({});
    window.location.hash = '#/dashboard';
    const first = render(<App />);
    loginAs('张明');
    expect(await enteredPage()).toBe('页面:dashboard');
    first.unmount();
    cleanup();
    // 已登录的人再次打开应用会直接进入，不再出现登录页；这里要验证的是“新的访问者”，所以先清掉上一步留下的登录状态
    localStorage.clear(); sessionStorage.clear();

    window.location.hash = '';
    render(<App />);
    loginAs('张明');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(window.location.hash).toBe('#/dashboard');
  });

  it('刷新页面恢复登录状态时不改变当前页面', async () => {
    restoreSession('boss');
    window.location.hash = '#/tasks';
    render(<App />);
    expect(await enteredPage()).toBe('页面:tasks');
    expect(window.location.hash).toBe('#/tasks');
  });

  it('登录页里切换到别的页面后登录：仍回到工作台', async () => {
    window.location.hash = '#/goals';
    cloudAnswers({});
    render(<App />);
    loginAs('张明');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(window.location.hash).toBe('#/dashboard');
  });

  it('landingHash：通知要求打开的页面保留，其余一律回到工作台', () => {
    expect(landingHash('#/tasks', null)).toBe('#/dashboard');
    expect(landingHash('#/dashboard', null)).toBe('#/dashboard');
    expect(landingHash('', null)).toBe('#/dashboard');
    expect(landingHash('#/tasks', '#/tasks')).toBe('#/tasks');
    // 通知要打开的页面已经不是当前页面：以当前页面为准，回到工作台
    expect(landingHash('#/goals', '#/tasks')).toBe('#/dashboard');
  });

  it('从别的应用分享内容进来：登录后内容照常存为笔记，并进入工作台', async () => {
    // 换成真实的分享处理：它读取网址里的 title、text、url 参数
    const actual = await vi.importActual<typeof import('@/hooks/useShareTarget')>('@/hooks/useShareTarget');
    mocks.useShareTarget.mockImplementation(actual.useShareTarget);
    window.history.replaceState(null, '', '/?title=分享的标题&text=分享的内容');
    cloudAnswers({});
    render(<App />);
    loginAs('张明');
    expect(await enteredPage()).toBe('页面:dashboard');
    // 测试里的状态仓库是模拟的，登录不会真的更新「当前用户」，所以这里只核对分享的内容
    const note = mocks.dispatch.mock.calls.find(c => c[0].type === 'ADD_NOTE')?.[0].payload;
    expect(note).toMatchObject({ title: '分享的标题', content: '<p>分享的内容</p>', category: '分享快捕' });
    window.history.replaceState(null, '', '/');
  });
});

describe('登录成功后回到工作台：从系统通知点进来', () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let sendMessage: (data: unknown) => void = () => {};
  /** 模拟 Service Worker 发来消息（点击系统通知后由它通知页面） */
  function listenServiceWorker() {
    let handler: ((event: MessageEvent) => void) | undefined;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true, writable: true,
      value: { ...navigator, serviceWorker: { addEventListener: (_type: string, h: (event: MessageEvent) => void) => { handler = h; }, removeEventListener: () => {} } },
    });
    sendMessage = (data: unknown) => act(() => { handler?.(new MessageEvent('message', { data })); });
    restoreNavigator = () => {
      if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
      else delete (globalThis as { navigator?: unknown }).navigator;
    };
  }

  it('还没有登录时点了通知：登录后进入通知要打开的页面，不被「回到工作台」打断', async () => {
    listenServiceWorker();
    cloudAnswers({});
    render(<App />);
    sendMessage({ type: 'NAVIGATE', url: '/task/t1' });
    expect(window.location.hash).toBe('#/tasks');
    loginAs('张明');
    expect(await enteredPage()).toBe('页面:tasks');
    expect(window.location.hash).toBe('#/tasks');
  });

  it('通知要打开的页面只用一次：之后再次登录仍回到工作台', async () => {
    listenServiceWorker();
    cloudAnswers({});
    const view = render(<App />);
    sendMessage({ type: 'NAVIGATE', url: '/goal/g1' });
    loginAs('张明');
    expect(await enteredPage()).toBe('页面:goals');
    view.unmount();
    cleanup();
    sessionStorage.clear(); localStorage.removeItem('tbh-current-user'); localStorage.removeItem('tbh-login-time');
    window.location.hash = '#/goals';
    render(<App />);
    loginAs('张明');
    expect(await enteredPage()).toBe('页面:dashboard');
  });
});

/**
 * 让模拟仓库真正更新内存里的登录人：每收到一次 SET_CURRENT_USER，就更新状态并重新渲染应用。
 * 只记录调用、不更新状态的模拟仓库测不出“登录人被补上、又被清掉”这类来回变化的问题。
 * 必须在渲染应用之前调用（应用一挂载就会做登录检查并派发动作）；渲染之后把 view 属性指向渲染结果。
 */
function liveStore() {
  const holder: { view?: { rerender: (el: ReactElement) => void } } = {};
  mocks.dispatch.mockImplementation((action: { type?: string; payload?: unknown }) => {
    if (action?.type !== 'SET_CURRENT_USER') return;
    const id = typeof action.payload === 'string' ? action.payload : null;
    mocks.state = { ...mocks.state, currentUser: id ? mocks.state.members.find(m => m.id === id) ?? null : null };
    act(() => holder.view?.rerender(<App />));
  });
  return holder;
}
const setUserCalls = (id: string) => mocks.dispatch.mock.calls.filter(c => c[0]?.type === 'SET_CURRENT_USER' && c[0]?.payload === id).length;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const EIGHT_DAYS_AGO = () => String(Date.now() - 8 * 24 * 3600 * 1000 - 1000);
// 这几条用例用一位其他用例没有用过的管理员，避免账号密码的缓存结果互相影响
const BOSS2: Member = { ...ADMIN, id: 'boss2', name: '张明二' };
const loginInput = () => screen.queryByPlaceholderText('请输入姓名、手机号、微信号或邮箱');
const appShell = () => screen.queryByTestId('app-layout');

describe('打开应用时内存里还没有登录人（2026-12-14 反馈：登录一段时间后回到登录界面）', () => {
  it('登录状态和凭证有效时进入应用，把登录人补上，登录标识不被清除', async () => {
    cloudAnswers({ member_password_status: false });
    // 保存的数据里暂时没有当前登录人（例如被另一个没有登录的标签页覆盖过），但登录状态和凭证都在
    restoreSession('boss2', [BOSS2, SUN], true);
    mocks.state = { ...mocks.state, currentUser: null };
    // 这条用例的模拟仓库只记录派发的动作（不更新状态）：它验证的是“启动时不会清掉登录标识、并且会派发补上登录人的动作”
    render(<App />);
    await waitFor(() => expect(appShell()).toBeTruthy());
    expect(setUserCalls('boss2')).toBeGreaterThan(0);
    expect(localStorage.getItem('tbh-current-user')).toBe('boss2');
  });

  it('使用中登录状态过期：稳定停在登录页，不会把登录人再补回来', async () => {
    cloudAnswers({ member_password_status: false });
    restoreSession('boss2', [BOSS2, SUN]);
    const live = liveStore();
    const view = render(<App />);
    live.view = view;
    await waitFor(() => expect(appShell()).toBeTruthy());
    localStorage.setItem('tbh-login-time', EIGHT_DAYS_AGO());
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(loginInput()).toBeTruthy());
    await wait(150);
    expect(loginInput()).toBeTruthy();
    expect(appShell()).toBeNull();
    expect(localStorage.getItem('tbh-current-user')).toBeNull();
    expect(setUserCalls('boss2')).toBe(0);
    expect(readLastLogout()?.reason).toBe('expired');
  });

  it('打开应用时登录状态已经过期、内存里也没有登录人：稳定停在登录页', async () => {
    cloudAnswers({});
    restoreSession('boss');
    localStorage.setItem('tbh-login-time', EIGHT_DAYS_AGO());
    mocks.state = { ...mocks.state, currentUser: null };
    const live = liveStore();
    const view = render(<App />);
    live.view = view;
    await waitFor(() => expect(loginInput()).toBeTruthy());
    await wait(150);
    expect(loginInput()).toBeTruthy();
    expect(appShell()).toBeNull();
    expect(setUserCalls('boss')).toBe(0);
    expect(readLastLogout()?.reason).toBe('restore_invalid');
  });

  it('登录状态被清除后（例如在这台设备的其他标签页退出了登录），回到窗口时回到登录页', async () => {
    cloudAnswers({ member_password_status: false });
    restoreSession('boss2', [BOSS2, SUN]);
    const live = liveStore();
    const view = render(<App />);
    live.view = view;
    await waitFor(() => expect(appShell()).toBeTruthy());
    clearLoginState();
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(loginInput()).toBeTruthy());
    expect(appShell()).toBeNull();
    expect(readLastLogout()?.reason).toBe('state_missing');
  });

  it('选择了“不保持登录”后重新打开（登录状态不在了）：即使保存的数据里还有登录人，也回到登录页', async () => {
    cloudAnswers({});
    setKeepChoice('none');
    restoreSession('boss');
    clearLoginState();
    const live = liveStore();
    const view = render(<App />);
    live.view = view;
    await waitFor(() => expect(loginInput()).toBeTruthy());
    await wait(100);
    expect(appShell()).toBeNull();
    setKeepChoice('7');
  });
});

describe('个人数据的归属与登录状态同步', () => {
  // 个人数据（待处理清单、成长值、做成的事）按成员分开保存；界面在渲染时读取它们。
  // 如果「归属」要等副作用执行完才设置，登录后的第一次渲染会读到空清单，要等下一次刷新才出来。
  it('输入密码登录后，应用外壳的第一次渲染时个人数据已经归属登录人', async () => {
    cloudAnswers({ member_password_status: true, member_password_verify: { result: 'ok' } });
    render(<App />);
    loginAs('孙静');
    await screen.findByText('请输入登录密码');
    expect(mocks.ownerSeen).toEqual([]);
    typeIn('acct-password', 'abc123'); click('acct-submit');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(mocks.ownerSeen.length).toBeGreaterThan(0);
    expect([...new Set(mocks.ownerSeen)]).toEqual([':sun']);
  });

  // 说明：「刷新后第一屏就归属正确」这一点主要靠上一个用例守住——刷新时应用外壳要等云端回答后才渲染，
  // 那时副作用早已执行，所以即使把归属改回只在副作用里设置，这个用例也会通过。请不要删掉上一个用例。
  it('刷新页面恢复登录状态时，应用外壳的第一次渲染时个人数据已经归属登录人', async () => {
    cloudAnswers({ member_password_status: true });
    restoreSession('sun');
    render(<App />);
    await enteredPage();
    expect(mocks.ownerSeen.length).toBeGreaterThan(0);
    expect([...new Set(mocks.ownerSeen)]).toEqual([':sun']);
  });

  it('没有登录人时（停在登录页），个人数据不归属任何人', () => {
    render(<App />);
    expect(screen.queryByTestId('app-layout')).toBeNull();
    expect(mocks.ownerSeen).toEqual([]);
    expect(hasPersonalDataOwner()).toBe(false);
  });
});

describe('回到登录页的原因与登录状态的保存（2026-12-19 反馈：每次刷新都要重新登录）', () => {
  const searchBox = () => screen.getByPlaceholderText('请输入姓名、手机号、微信号或邮箱');

  it('登录状态指向的成员不在名单里：回到登录页，并在登录页上说明原因', async () => {
    // 名单里只有孙静，登录状态却是张明
    restoreSession('boss', [SUN]);
    render(<App />);
    const reason = await screen.findByTestId('login-logout-reason');
    expect(reason.textContent).toContain('成员名单里暂时找不到');
    expect(readLastLogout()?.reason).toBe('user_missing');
    expect(localStorage.getItem('tbh-current-user')).toBeNull();
    expect(screen.queryByTestId('app-layout')).toBeNull();
  });

  it('本机数据副本里的成员名单还是空的：不清除登录状态；名单取回来之后自动进入应用', async () => {
    restoreSession('boss', []);
    render(<App />);
    // 名单为空：停在登录页，但登录状态保留，也没有记成「成员不在名单」
    expect(searchBox()).toBeTruthy();
    expect(localStorage.getItem('tbh-current-user')).toBe('boss');
    expect(readLastLogout()).toBeNull();
    // 登录页上说明：是在等成员名单，而不是「成员已不在名单」
    expect(screen.getByTestId('login-logout-reason').textContent).toContain('成员名单');
    expect(screen.getByTestId('login-logout-reason').textContent).not.toContain('找不到');
    // 名单取回来（数据到达后登录页重新渲染）
    mocks.state = { ...mocks.state, members: [ADMIN, SUN], currentUser: ADMIN };
    fireEvent.change(searchBox(), { target: { value: '张' } });
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(localStorage.getItem('tbh-current-user')).toBe('boss');
  });

  it('设备上留着以前「登录已过期」的记录、这次只是成员名单还没取回来：说明的是正在读取名单，而不是过期', () => {
    recordLogoutReason('expired', Date.now() - 86400000);
    restoreSession('boss', []);
    render(<App />);
    const reason = screen.getByTestId('login-logout-reason');
    expect(reason.textContent).toContain('正在读取成员名单');
    expect(reason.textContent).not.toContain('已经过期');
    expect(readLastLogout()?.reason).toBe('expired');
  });

  it('登录成功后，上一次回到登录页的记录被清除', async () => {
    recordLogoutReason('expired', Date.now() - 86400000);
    expect(readLastLogout()?.reason).toBe('expired');
    cloudAnswers({});
    render(<App />);
    loginAs('张明');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(readLastLogout()).toBeNull();
  });

  it('本人主动退出后回到登录页：不显示说明', () => {
    recordLogoutReason('explicit');
    render(<App />);
    expect(screen.queryByTestId('login-logout-reason')).toBeNull();
  });

  it('用过这台设备却没有留下登录状态（隐私模式、清除了网站数据、选择了不保持）：说明常见原因和改法', () => {
    render(<App />);
    const reason = screen.getByTestId('login-logout-reason');
    expect(reason.textContent).toContain('没有保留登录状态');
    expect(reason.textContent).toContain('账号与登录');
  });

  it('第一次使用的设备：不显示说明', () => {
    localStorage.removeItem('tbh-privacy-consented');
    render(<App />);
    expect(screen.queryByTestId('login-logout-reason')).toBeNull();
  });

  it('登录状态保存失败（存储空间已满、隐私模式）：仍进入应用，并提示下次打开需要重新登录', async () => {
    const setItem = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === 'tbh-current-user' || key === 'tbh-login-time') throw new Error('QuotaExceededError');
      setItem.call(this, key, value);
    });
    try {
      cloudAnswers({});
      render(<App />);
      loginAs('张明');
      expect(await enteredPage()).toBe('页面:dashboard');
      const notice = await screen.findByTestId('login-notice');
      expect(notice.textContent).toContain('没有保存登录状态');
      expect(localStorage.getItem('tbh-current-user')).toBeNull();
    } finally { spy.mockRestore(); }
  });
});
