/**
 * 管理中心的团队页：账号密码功能里属于管理员的两件事
 * - 重置成员的登录密码：必须输入管理员自己的管理密码，云端核对通过后才执行
 * - 设置或修改管理员自己的管理密码（只用于重置成员密码，管理员登录时不需要密码）
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AppState, Member } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { hasPasswordChecked, markPasswordChecked } from '@/lib/accountPassword';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), dispatch: vi.fn(), state: {} as AppState }));
vi.mock('@/store/useStore', () => ({ useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }) }));
// 权限按当前登录成员的角色给出：只有管理员是管理员
vi.mock('@/store/hooks', () => ({
  usePermissions: () => ({ isAdmin: mocks.state.currentUser?.role === 'admin', can: () => true, isManager: true, setMemberPermissions: vi.fn() }),
}));
// 云端调用一律模拟
vi.mock('@/supabase/client', () => ({ getSupabaseClient: () => ({ rpc: mocks.rpc, from: () => ({ update: () => Promise.resolve() }) }) }));

import { TeamTab } from './TeamTab';

const ADMIN: Member = {
  id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '品质部', avatar: '张',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: 't1',
};
const SUN: Member = { ...ADMIN, id: 'sun', name: '孙静', avatar: '孙', role: 'member' };
/** 管理员自己的管理密码（测试用的假密码） */
const ADMIN_PASSWORD = 'boss-1234';
const DONE_TEXT = '已重置，该成员下次登录时需要重新设置密码';
const USAGE_TEXT = '管理密码只用于重置成员密码，管理员登录时不需要密码。';

function signIn(currentUser: Member, members: Member[] = [ADMIN, SUN]) {
  mocks.state = ensureAppStateDefaults({
    members, currentUser, currentTeamId: 't1', viewingMemberId: null,
    teams: [{ id: 't1', name: '测试团队', description: '', avatar: '测', inviteCode: 'ABC123', ownerId: 'boss', settings: {}, createdAt: '', updatedAt: '' }],
  } as Partial<AppState> & { members: Member[] });
}
/** 默认的云端应答：管理员已经设置了管理密码；重置和保存都成功 */
const DEFAULT_ANSWERS: Record<string, unknown> = { member_password_status: true, member_password_reset: { ok: true }, member_password_set: { ok: true } };
/**
 * 调整云端各函数的返回内容（没有提到的函数沿用默认应答）；返回 Error 表示这次调用失败。
 * 同一个函数需要先后返回不同内容时写成数组，按调用顺序取用，最后一个重复使用。
 */
function cloudAnswers(answers: Record<string, unknown>) {
  const merged = { ...DEFAULT_ANSWERS, ...answers };
  const used: Record<string, number> = {};
  mocks.rpc.mockImplementation(async (fn: string) => {
    if (!(fn in merged)) return { data: null, error: new Error(`测试没有安排 ${fn} 的返回`) };
    const list = Array.isArray(merged[fn]) ? merged[fn] as unknown[] : [merged[fn]];
    const data = list[Math.min(used[fn] ?? 0, list.length - 1)];
    used[fn] = (used[fn] ?? 0) + 1;
    return data instanceof Error ? { data: null, error: data } : { data, error: null };
  });
}
/** 打开团队页，并等「管理员有没有管理密码」的查询结束 */
async function openTeamTab() {
  const view = render(<TeamTab />);
  await waitFor(() => expect(callsTo('member_password_status')).toHaveLength(1));
  return view;
}
/** 展开一位成员的详情（在「成员列表」里点名字；页面顶部的当前用户卡片里也有管理员的名字） */
function openMember(name: string) {
  const list = screen.getByText('成员列表').closest('.bg-card') as HTMLElement;
  fireEvent.click(within(list).getByText(name));
}
/** 打开「重置孙静的登录密码」的窗口 */
function openResetDialog() {
  openMember('孙静');
  fireEvent.click(screen.getByTestId('reset-password-sun'));
  return screen.getByTestId('reset-password-dialog');
}
function typeAdminPassword(value: string) { fireEvent.change(screen.getByTestId('reset-admin-password'), { target: { value } }); }
/** 在管理密码界面里填写并保存 */
function saveAdminPassword(newPassword: string, confirmPassword = newPassword, current?: string) {
  if (current !== undefined) fireEvent.change(screen.getByTestId('admin-password-current'), { target: { value: current } });
  fireEvent.change(screen.getByTestId('admin-password-new'), { target: { value: newPassword } });
  fireEvent.change(screen.getByTestId('admin-password-confirm'), { target: { value: confirmPassword } });
  fireEvent.click(screen.getByTestId('admin-password-submit'));
}
const callsTo = (fn: string) => mocks.rpc.mock.calls.filter(c => c[0] === fn);

beforeEach(() => {
  localStorage.clear();
  setMaster(true); setFeature('acpwd', true);
  mocks.dispatch.mockReset();
  mocks.rpc.mockReset();
  cloudAnswers({});
  signIn(ADMIN);
});
afterEach(() => { cleanup(); localStorage.clear(); setMaster(true); setFeature('acpwd', true); });

describe('团队页：重置登录密码', () => {
  it('管理员展开一位非管理员成员，可以点「重置密码」：先打开窗口，这时还没有调用云端', async () => {
    await openTeamTab();
    const dialog = openResetDialog();
    expect(dialog.textContent).toContain('孙静');
    expect(dialog.textContent).toContain('下次登录时需要重新设置密码');
    expect(callsTo('member_password_reset')).toHaveLength(0);
  });

  it('输入管理密码并确认后，才带着管理密码请求云端，成功后提示已重置', async () => {
    // 不再使用浏览器自带的确认框：只凭管理员编号不能重置
    const confirm = vi.spyOn(window, 'confirm');
    try {
      await openTeamTab();
      openResetDialog();
      typeAdminPassword(ADMIN_PASSWORD);
      fireEvent.click(screen.getByTestId('reset-password-confirm'));
      expect(await screen.findByTestId('reset-password-msg')).toHaveTextContent(DONE_TEXT);
      expect(confirm).not.toHaveBeenCalled();
      expect(callsTo('member_password_reset')).toHaveLength(1);
      expect(callsTo('member_password_reset')[0][1]).toEqual({ p_member_id: 'sun', p_admin_id: 'boss', p_admin_password: ADMIN_PASSWORD });
      // 成功后窗口关闭
      expect(screen.queryByTestId('reset-password-dialog')).toBeNull();
    } finally { confirm.mockRestore(); }
  });

  it('在窗口里取消，或者点窗口外面的空白处：不调用云端，也没有提示', async () => {
    await openTeamTab();
    openMember('孙静');
    fireEvent.click(screen.getByTestId('reset-password-sun'));
    typeAdminPassword(ADMIN_PASSWORD);
    fireEvent.click(screen.getByTestId('reset-password-cancel'));
    expect(screen.queryByTestId('reset-password-dialog')).toBeNull();
    expect(screen.queryByTestId('reset-password-msg')).toBeNull();

    // 孙静的详情还展开着：直接再点一次「重置密码」
    fireEvent.click(screen.getByTestId('reset-password-sun'));
    typeAdminPassword(ADMIN_PASSWORD);
    fireEvent.click(screen.getByTestId('reset-password-backdrop')); // 遮住页面的那一层
    expect(screen.queryByTestId('reset-password-dialog')).toBeNull();
    expect(callsTo('member_password_reset')).toHaveLength(0);
  });

  it('没有输入管理密码就点确认：提示输入，不请求云端', async () => {
    await openTeamTab();
    openResetDialog();
    fireEvent.click(screen.getByTestId('reset-password-confirm'));
    expect((await screen.findByTestId('reset-password-error')).textContent).toBe('请输入管理密码');
    expect(callsTo('member_password_reset')).toHaveLength(0);
  });

  it('还没有设置管理密码：拒绝重置，并提示先去设置；窗口保留，不显示「已重置」', async () => {
    cloudAnswers({ member_password_status: false, member_password_reset: { ok: false, error: 'admin_password_required' } });
    await openTeamTab();
    openResetDialog();
    typeAdminPassword(ADMIN_PASSWORD);
    fireEvent.click(screen.getByTestId('reset-password-confirm'));
    expect((await screen.findByTestId('reset-password-error')).textContent).toBe('请先设置管理密码，再来重置成员密码。');
    expect(screen.queryByText(DONE_TEXT)).toBeNull();
    expect(screen.getByTestId('reset-password-dialog')).toBeTruthy();
    expect(callsTo('member_password_reset')[0][1]).toMatchObject({ p_admin_password: ADMIN_PASSWORD });
  });

  it('管理密码不正确：提示「管理密码不正确」，输入框清空，重新输入后可以重置成功', async () => {
    cloudAnswers({ member_password_reset: [{ ok: false, error: 'admin_password_wrong' }, { ok: true }] });
    await openTeamTab();
    openResetDialog();
    typeAdminPassword('错误的密码');
    fireEvent.click(screen.getByTestId('reset-password-confirm'));
    expect((await screen.findByTestId('reset-password-error')).textContent).toBe('管理密码不正确。');
    expect(screen.queryByText(DONE_TEXT)).toBeNull();
    // 输错的密码已经清掉，重新输入
    expect((screen.getByTestId('reset-admin-password') as HTMLInputElement).value).toBe('');
    typeAdminPassword(ADMIN_PASSWORD);
    fireEvent.click(screen.getByTestId('reset-password-confirm'));
    expect(await screen.findByTestId('reset-password-msg')).toHaveTextContent(DONE_TEXT);
  });

  it('管理密码输错次数过多被锁定：提示等待的秒数，不执行重置', async () => {
    cloudAnswers({ member_password_reset: { ok: false, error: 'locked', waitSeconds: 120 } });
    await openTeamTab();
    openResetDialog();
    typeAdminPassword(ADMIN_PASSWORD);
    fireEvent.click(screen.getByTestId('reset-password-confirm'));
    expect((await screen.findByTestId('reset-password-error')).textContent).toBe('管理密码输错次数过多，请 120 秒后再试。');
    expect(screen.queryByText(DONE_TEXT)).toBeNull();
  });

  it('审计记录没有写进去：说明重置没有完成', async () => {
    cloudAnswers({ member_password_reset: { ok: false, error: 'audit_failed' } });
    await openTeamTab();
    openResetDialog();
    typeAdminPassword(ADMIN_PASSWORD);
    fireEvent.click(screen.getByTestId('reset-password-confirm'));
    expect((await screen.findByTestId('reset-password-error')).textContent).toBe('重置没有完成，请稍后再试或联系负责人。');
    expect(screen.queryByText(DONE_TEXT)).toBeNull();
  });

  it('云端说不是管理员、找不到成员，或者返回了空内容：说明原因，不显示「已重置」', async () => {
    cloudAnswers({ member_password_reset: [{ ok: false, error: 'not_admin' }, { ok: false, error: 'no_member' }, null] });
    await openTeamTab();
    openResetDialog();
    typeAdminPassword(ADMIN_PASSWORD);
    fireEvent.click(screen.getByTestId('reset-password-confirm'));
    expect((await screen.findByTestId('reset-password-error')).textContent).toBe('只有管理员可以重置密码');
    // 每次提交后输入的管理密码都会清掉，所以每次都要重新输入
    typeAdminPassword(ADMIN_PASSWORD);
    fireEvent.click(screen.getByTestId('reset-password-confirm'));
    await waitFor(() => expect(screen.getByTestId('reset-password-error').textContent).toBe('没有找到这位成员的信息'));
    typeAdminPassword(ADMIN_PASSWORD);
    fireEvent.click(screen.getByTestId('reset-password-confirm'));
    await waitFor(() => expect(screen.getByTestId('reset-password-error').textContent).toBe('密码功能暂时不可用，请稍后再试'));
    expect(screen.queryByText(DONE_TEXT)).toBeNull();
  });

  it('云端调用失败（网络断开）：说明原因，不显示「已重置」', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: new Error('网络断开') });
    render(<TeamTab />);
    openResetDialog();
    typeAdminPassword(ADMIN_PASSWORD);
    fireEvent.click(screen.getByTestId('reset-password-confirm'));
    expect((await screen.findByTestId('reset-password-error')).textContent).toBe('密码功能暂时不可用，请稍后再试');
    expect(screen.queryByText(DONE_TEXT)).toBeNull();
  });

  it('管理密码不会显示在界面的文字里、地址栏里，也不写进日志；输入框是密码类型', async () => {
    const log = vi.spyOn(console, 'log');
    try {
      await openTeamTab();
      openResetDialog();
      expect((screen.getByTestId('reset-admin-password') as HTMLInputElement).type).toBe('password');
      typeAdminPassword(ADMIN_PASSWORD);
      fireEvent.click(screen.getByTestId('reset-password-confirm'));
      await screen.findByTestId('reset-password-msg');
      expect(document.body.textContent).not.toContain(ADMIN_PASSWORD);
      expect(window.location.href).not.toContain(ADMIN_PASSWORD);
      expect(log).not.toHaveBeenCalled();
      // 成功后窗口关闭，输入的管理密码不会留在界面上
      expect(screen.queryByTestId('reset-admin-password')).toBeNull();
    } finally { log.mockRestore(); }
  });

  it('重置成功后，清掉本机关于这位成员的「已核对过密码」记录', async () => {
    markPasswordChecked('sun');
    expect(hasPasswordChecked('sun')).toBe(true);
    await openTeamTab();
    openResetDialog();
    typeAdminPassword(ADMIN_PASSWORD);
    fireEvent.click(screen.getByTestId('reset-password-confirm'));
    await screen.findByTestId('reset-password-msg');
    expect(hasPasswordChecked('sun')).toBe(false);
  });

  it('管理员成员没有「重置密码」；自己（管理员）也没有', async () => {
    const OTHER_ADMIN: Member = { ...ADMIN, id: 'boss2', name: '李管理', avatar: '李' };
    signIn(ADMIN, [ADMIN, SUN, OTHER_ADMIN]);
    await openTeamTab();
    openMember('李管理');
    expect(screen.queryByTestId('reset-password-boss2')).toBeNull();
    openMember('张明');
    expect(screen.queryByTestId('reset-password-boss')).toBeNull();
    openMember('孙静');
    expect(screen.getByTestId('reset-password-sun')).toBeTruthy();
  });

  it('开关关闭时没有「重置密码」，也没有「设置管理密码」，不查询密码', async () => {
    setFeature('acpwd', false);
    render(<TeamTab />);
    openMember('孙静');
    expect(screen.queryByTestId('reset-password-sun')).toBeNull();
    expect(screen.queryByText('重置密码')).toBeNull();
    expect(screen.queryByTestId('admin-password-entry')).toBeNull();
    expect(screen.queryByTestId('admin-password-hint')).toBeNull();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('只看分项开关：界面总开关关闭时，管理员仍然可以重置密码、设置管理密码', async () => {
    setMaster(false);
    await openTeamTab();
    expect(screen.getByTestId('admin-password-entry')).toBeTruthy();
    openMember('孙静');
    expect(screen.getByTestId('reset-password-sun')).toBeTruthy();
  });

  it('不是管理员时没有「重置密码」，也没有「设置管理密码」', async () => {
    signIn(SUN);
    render(<TeamTab />);
    openMember('张明');
    expect(screen.queryByTestId('reset-password-boss')).toBeNull();
    expect(screen.queryByTestId('admin-password-entry')).toBeNull();
    expect(screen.queryByTestId('admin-password-hint')).toBeNull();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe('团队页：管理员的管理密码', () => {
  it('还没有设置管理密码：入口是「设置管理密码」，入口旁提醒尽快设置并写明原因；保存时不要求旧密码', async () => {
    cloudAnswers({ member_password_status: false });
    await openTeamTab();
    expect(callsTo('member_password_status')[0][1]).toEqual({ p_member_id: 'boss' }); // 查的是管理员自己
    const entry = screen.getByTestId('admin-password-entry');
    expect(entry.textContent).toContain('设置管理密码');
    // 入口旁的提醒：在管理员设置之前，别人可能用管理员的姓名登录并抢先设置
    const hint = screen.getByTestId('admin-password-hint');
    expect(hint.textContent).toContain('请尽快设置');
    expect(hint.textContent).toContain('用你的姓名登录并抢先设置管理密码');
    fireEvent.click(entry);
    const step = await screen.findByTestId('admin-password-step');
    expect(within(step).getByText('设置管理密码')).toBeTruthy();
    expect(step.textContent).toContain(USAGE_TEXT);
    expect(screen.queryByTestId('admin-password-current')).toBeNull(); // 第一次设置：没有旧密码
    saveAdminPassword('boss-1234');
    expect(await screen.findByTestId('admin-password-msg')).toHaveTextContent('管理密码已设置');
    expect(callsTo('member_password_set')[0][1]).toEqual({ p_member_id: 'boss', p_new_password: 'boss-1234' });
    // 保存后回到团队页，入口变成「修改管理密码」，提醒收起
    expect(screen.queryByTestId('admin-password-step')).toBeNull();
    expect(screen.queryByTestId('admin-password-hint')).toBeNull();
    expect(screen.getByTestId('admin-password-entry').textContent).toContain('修改管理密码');
  });

  it('已经设置过管理密码：入口是「修改管理密码」，入口旁不再显示提醒；必须输入当前的管理密码才能修改', async () => {
    await openTeamTab(); // 默认 member_password_status 返回 true
    await waitFor(() => expect(screen.getByTestId('admin-password-entry').textContent).toContain('修改管理密码'));
    expect(screen.queryByTestId('admin-password-hint')).toBeNull();
    fireEvent.click(screen.getByTestId('admin-password-entry'));
    const step = await screen.findByTestId('admin-password-step');
    expect(within(step).getByText('修改管理密码')).toBeTruthy();
    expect(step.textContent).toContain(USAGE_TEXT);

    // 没有输入当前的管理密码：不保存
    saveAdminPassword('boss-5678');
    expect((await screen.findByTestId('admin-password-error')).textContent).toBe('请输入当前的管理密码');
    expect(callsTo('member_password_set')).toHaveLength(0);

    saveAdminPassword('boss-5678', 'boss-5678', 'boss-1234');
    expect(await screen.findByTestId('admin-password-msg')).toHaveTextContent('管理密码已修改');
    expect(callsTo('member_password_set')[0][1]).toEqual({ p_member_id: 'boss', p_new_password: 'boss-5678', p_old_password: 'boss-1234' });
  });

  it('两次输入不一致、或者少于 6 位：不保存，并说明原因', async () => {
    cloudAnswers({ member_password_status: false }); // 第一次设置：不需要旧密码
    await openTeamTab();
    fireEvent.click(screen.getByTestId('admin-password-entry'));
    await screen.findByTestId('admin-password-step');
    saveAdminPassword('boss-1234', 'boss-1235');
    expect((await screen.findByTestId('admin-password-error')).textContent).toBe('两次输入的密码不一致');
    saveAdminPassword('123', '123');
    expect(screen.getByTestId('admin-password-error').textContent).toBe('密码至少 6 位');
    expect(callsTo('member_password_set')).toHaveLength(0);
  });

  it('当前的管理密码不正确：提示原因，不保存', async () => {
    cloudAnswers({ member_password_set: { ok: false, error: 'old_password_wrong' } });
    await openTeamTab();
    await waitFor(() => expect(screen.getByTestId('admin-password-entry').textContent).toContain('修改管理密码'));
    fireEvent.click(screen.getByTestId('admin-password-entry'));
    await screen.findByTestId('admin-password-step');
    saveAdminPassword('boss-5678', 'boss-5678', '不对的旧密码');
    expect((await screen.findByTestId('admin-password-error')).textContent).toBe('当前的管理密码不正确');
    expect(screen.queryByTestId('admin-password-msg')).toBeNull();
  });

  it('因为输错被锁定：提示等待的秒数', async () => {
    cloudAnswers({ member_password_set: { ok: false, error: 'locked', waitSeconds: 60 } });
    await openTeamTab();
    await waitFor(() => expect(screen.getByTestId('admin-password-entry').textContent).toContain('修改管理密码'));
    fireEvent.click(screen.getByTestId('admin-password-entry'));
    await screen.findByTestId('admin-password-step');
    saveAdminPassword('boss-5678', 'boss-5678', '不对的旧密码');
    expect((await screen.findByTestId('admin-password-error')).textContent).toBe('管理密码输错次数过多，请 60 秒后再试');
  });

  it('打开页面时查不到有没有管理密码：点入口时再查一次，查到后正常打开', async () => {
    cloudAnswers({ member_password_status: [new Error('网络断开'), false], member_password_set: { ok: true } });
    await openTeamTab(); // 第一次查询失败
    expect(screen.getByTestId('admin-password-entry').textContent).toContain('设置管理密码');
    fireEvent.click(screen.getByTestId('admin-password-entry'));
    const step = await screen.findByTestId('admin-password-step');
    expect(within(step).getByText('设置管理密码')).toBeTruthy();
    expect(callsTo('member_password_status')).toHaveLength(2);
    saveAdminPassword('boss-1234');
    await screen.findByTestId('admin-password-msg');
  });

  it('打开页面时查不到有没有管理密码：先不显示提醒；点入口重新查到确实没有设置后，提醒出现', async () => {
    cloudAnswers({ member_password_status: [new Error('网络断开'), false] });
    await openTeamTab(); // 第一次查询失败，这时不能确定有没有设置
    expect(screen.queryByTestId('admin-password-hint')).toBeNull();
    fireEvent.click(screen.getByTestId('admin-password-entry'));
    await screen.findByTestId('admin-password-step');
    await waitFor(() => expect(screen.getByTestId('admin-password-hint').textContent).toContain('请尽快设置'));
  });

  it('仍然查不到有没有管理密码：请管理员稍后再试，不显示输入框，也不保存', async () => {
    cloudAnswers({ member_password_status: new Error('网络断开') });
    await openTeamTab();
    fireEvent.click(screen.getByTestId('admin-password-entry'));
    const step = await screen.findByTestId('admin-password-step');
    await waitFor(() => expect(step.textContent).toContain('暂时无法确认'));
    expect(screen.queryByTestId('admin-password-new')).toBeNull();
    expect(screen.queryByTestId('admin-password-submit')).toBeNull();
    expect(callsTo('member_password_status')).toHaveLength(2);
    expect(callsTo('member_password_set')).toHaveLength(0);
    // 可以返回团队页
    fireEvent.click(screen.getByTestId('admin-password-back'));
    expect(screen.queryByTestId('admin-password-step')).toBeNull();
  });

  it('在管理密码界面点「返回」：不保存，回到团队页', async () => {
    await openTeamTab();
    fireEvent.click(screen.getByTestId('admin-password-entry'));
    await screen.findByTestId('admin-password-step');
    fireEvent.click(screen.getByTestId('admin-password-back'));
    expect(screen.queryByTestId('admin-password-step')).toBeNull();
    expect(callsTo('member_password_set')).toHaveLength(0);
  });
});
