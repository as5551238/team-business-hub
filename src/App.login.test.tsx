/**
 * 登录相关的整体流程测试（渲染整个应用，把状态仓库和云端调用换成模拟实现）：
 * - 登录流程中的账号密码（所有设备一致）
 * - 刷新页面恢复登录状态时，还没有设置密码的先设置再进入
 * - 登录成功后回到工作台
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AppState, Member } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { setDevicePassword } from '@/lib/assistant/loginPrefs';
import { setLoginNotice } from '@/components/account/PasswordStep';
import { hasPasswordChecked } from '@/lib/accountPassword';
import App, { landingHash, takeNotifyTarget } from './App';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), dispatch: vi.fn(), state: {} as AppState, useShareTarget: vi.fn() }));
// 状态仓库换成固定的测试数据；StoreProvider 直接显示内容
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }),
  StoreProvider: ({ children }: { children?: unknown }) => children,
}));
// 云端：只记录调用了哪个函数、传了什么参数
vi.mock('@/supabase/client', () => ({
  getSupabaseClient: () => ({ rpc: mocks.rpc, from: () => ({ insert: () => Promise.resolve() }) }),
  setRLSContext: vi.fn(),
}));
// 应用外壳只显示当前页面名
vi.mock('@/components/layout/Layout', async () => {
  const { createElement } = await import('react');
  return { default: ({ currentPage }: { currentPage: string }) => createElement('div', { 'data-testid': 'app-layout' }, `页面:${currentPage}`) };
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

function setState(members: Member[] = [ADMIN, SUN]) {
  mocks.state = ensureAppStateDefaults({
    members, currentUser: null, currentTeamId: 't1',
    teams: [{ id: 't1', name: '测试团队', description: '', avatar: '测', inviteCode: 'ABC123', ownerId: 'boss', settings: {}, createdAt: '', updatedAt: '' }],
    teamMembers: members.map(m => ({ id: `tm-${m.id}`, teamId: 't1', memberId: m.id, role: m.role, permissions: [], joinedAt: '2026-01-01' })),
  } as Partial<AppState> & { members: Member[] });
}

/**
 * 安排云端各函数的返回内容；没有安排到的函数视为调用失败。
 * 同一个函数需要先后返回不同内容时写成数组，按调用顺序取用，最后一个重复使用。
 */
function cloudAnswers(answers: Record<string, unknown>) {
  const used: Record<string, number> = {};
  mocks.rpc.mockImplementation(async (fn: string) => {
    if (!(fn in answers)) return { data: null, error: new Error(`测试没有安排 ${fn} 的返回`) };
    const list = Array.isArray(answers[fn]) ? answers[fn] as unknown[] : [answers[fn]];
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

/** 模拟「上次登录时选择了保持登录，然后刷新页面」 */
function restoreSession(userId: string, members: Member[] = [ADMIN, SUN]) {
  localStorage.setItem('tbh-current-user', userId);
  localStorage.setItem('tbh-login-time', String(Date.now()));
  setState(members);
  mocks.state = { ...mocks.state, currentUser: members.find(m => m.id === userId) ?? null };
}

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
    render(<App />);
    fireEvent.click(screen.getAllByRole('button', { name: '注册' })[0]);
    fireEvent.change(screen.getByPlaceholderText('请输入您的姓名'), { target: { value: '新同事' } });
    fireEvent.change(screen.getByPlaceholderText('请输入手机号'), { target: { value: '13800000000' } });
    fireEvent.click(screen.getAllByRole('button', { name: '注册' })[1]);
    expect(await screen.findByText('选择团队')).toBeTruthy();
    expect(mocks.rpc).not.toHaveBeenCalled();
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

  it('管理员设置过管理密码（云端有他的密码记录）：登录时仍然不需要密码', async () => {
    cloudAnswers({ member_password_status: true, member_password_verify: { result: 'ok' } });
    render(<App />);
    loginAs('张明');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(callsTo('member_password_status')).toHaveLength(0);
    expect(callsTo('member_password_verify')).toHaveLength(0);
    expect(screen.queryByTestId('acct-step')).toBeNull();
  });

  it('开关关闭时：没有密码界面和拦截，也不调用密码相关的云端函数', async () => {
    setFeature('acpwd', false);
    cloudAnswers({});
    render(<App />);
    loginAs('孙静');
    expect(await enteredPage()).toBe('页面:dashboard');
    expect(mocks.rpc).not.toHaveBeenCalled();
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
