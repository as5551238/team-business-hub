/** 账号密码（所有设备一致）：规则和对云端函数的调用 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { setFeature, setMaster } from './assistant/core';
import {
  PASSWORD_ENFORCE_FROM, PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH, PASSWORD_CALL_TIMEOUT_MS, LOCKED_WAIT_FALLBACK_SECONDS,
  PASSWORD_SAVE_FAILED_NOTICE, PASSWORD_UNAVAILABLE_NOTICE,
  passwordRequired, passwordProblem, fetchPasswordStatus, savePassword, checkPassword, resetPasswordByAdmin,
  hasPasswordChecked, markPasswordChecked, clearPasswordChecked,
} from './accountPassword';

// 云端调用一律模拟；这里只验证「调用了哪个函数、传了什么参数、各种返回值怎样对应」
const mocks = vi.hoisted(() => {
  const rpc = vi.fn();
  return { rpc, getSupabaseClient: vi.fn() };
});
vi.mock('@/supabase/client', () => ({ getSupabaseClient: mocks.getSupabaseClient }));

const MEMBER = { id: 'e1', role: 'member' };
const AFTER = '2026-12-15';
const reply = (data: unknown) => mocks.rpc.mockResolvedValue({ data, error: null });
const fail = () => mocks.rpc.mockResolvedValue({ data: null, error: new Error('云端函数不存在') });

beforeEach(() => {
  localStorage.clear();
  setMaster(true); setFeature('acpwd', true);
  mocks.rpc.mockReset();
  mocks.getSupabaseClient.mockReset().mockReturnValue({ rpc: mocks.rpc });
});
afterEach(() => { setMaster(true); setFeature('acpwd', true); });

describe('什么时候必须用密码登录', () => {
  it('12 月 13 日还不生效，14 日当天开始生效，之后一直生效', () => {
    expect(PASSWORD_ENFORCE_FROM).toBe('2026-12-14');
    expect(passwordRequired(MEMBER, '2026-12-13')).toBe(false);
    expect(passwordRequired(MEMBER, '2026-12-14')).toBe(true);
    expect(passwordRequired(MEMBER, '2026-12-15')).toBe(true);
    expect(passwordRequired(MEMBER, '2027-01-05')).toBe(true);
  });

  it('管理员不在此列；负责人、组长、成员都需要', () => {
    expect(passwordRequired({ role: 'admin' }, AFTER)).toBe(false);
    for (const role of ['manager', 'leader', 'member']) expect(passwordRequired({ role }, AFTER)).toBe(true);
  });

  it('没有成员信息时按不需要处理', () => {
    expect(passwordRequired(null, AFTER)).toBe(false);
    expect(passwordRequired(undefined, AFTER)).toBe(false);
  });

  it('开关关闭时不生效', () => {
    setFeature('acpwd', false);
    expect(passwordRequired(MEMBER, AFTER)).toBe(false);
  });

  it('只看「账号密码」分项开关：界面总开关关闭时照样生效', () => {
    setMaster(false);
    expect(passwordRequired(MEMBER, AFTER)).toBe(true);
    setMaster(true);
    setFeature('acpwd', false);
    expect(passwordRequired(MEMBER, AFTER)).toBe(false);
  });

  it('不传日期时使用当天的本地日期', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 13, 23, 59, 0));
      expect(passwordRequired(MEMBER)).toBe(false);
      vi.setSystemTime(new Date(2026, 11, 14, 0, 0, 0));
      expect(passwordRequired(MEMBER)).toBe(true);
    } finally { vi.useRealTimers(); }
  });
});

describe('密码长度要求', () => {
  it('6 到 64 位都可以，少于 6 位或多于 64 位有说明', () => {
    expect(passwordProblem('')).toBe(`密码至少 ${PASSWORD_MIN_LENGTH} 位`);
    expect(passwordProblem('12345')).toContain('至少');
    expect(passwordProblem('123456')).toBe('');
    expect(passwordProblem('a'.repeat(64))).toBe('');
    expect(passwordProblem('a'.repeat(65))).toContain('最多');
    expect(PASSWORD_MIN_LENGTH).toBe(6); expect(PASSWORD_MAX_LENGTH).toBe(64);
  });

  it('按字符数计算：中文和表情都算一个字符', () => {
    expect(passwordProblem('密码'.repeat(3))).toBe(''); // 6 个字
    expect(passwordProblem('密码'.repeat(2) + '密')).toContain('至少'); // 5 个字
    expect(passwordProblem('密码'.repeat(32))).toBe(''); // 64 个字
    expect(passwordProblem('密码'.repeat(32) + '密')).toContain('最多'); // 65 个字
    expect(passwordProblem('😀'.repeat(6))).toBe(''); // 表情在浏览器里占两个长度单位，这里仍按 1 个字符计
    expect(passwordProblem('😀'.repeat(65))).toContain('最多');
  });
});

describe('查询是否已设置密码', () => {
  it('已设置、未设置、调用不可用三种结果', async () => {
    reply(true); expect(await fetchPasswordStatus('e1')).toEqual({ kind: 'set' });
    reply(false); expect(await fetchPasswordStatus('e1')).toEqual({ kind: 'none' });
    fail(); expect(await fetchPasswordStatus('e1')).toEqual({ kind: 'unavailable' });
  });

  it('参数名与云端函数一致', async () => {
    reply(true); await fetchPasswordStatus('e1');
    expect(mocks.rpc).toHaveBeenCalledWith('member_password_status', { p_member_id: 'e1' });
  });

  it('返回的内容不是 true 或 false 时按不可用处理', async () => {
    for (const data of [null, undefined, 'yes', 1, {}]) {
      reply(data);
      expect(await fetchPasswordStatus('e1')).toEqual({ kind: 'unavailable' });
    }
  });

  it('没有连接云端、调用出错、等待超时，都返回不可用而不抛出异常', async () => {
    mocks.getSupabaseClient.mockReturnValue(null);
    expect(await fetchPasswordStatus('e1')).toEqual({ kind: 'unavailable' });
    mocks.getSupabaseClient.mockReturnValue({ rpc: mocks.rpc });
    mocks.rpc.mockRejectedValue(new Error('网络断开'));
    expect(await fetchPasswordStatus('e1')).toEqual({ kind: 'unavailable' });
    mocks.rpc.mockReturnValue(new Promise(() => {})); // 一直没有响应
    expect(await fetchPasswordStatus('e1', 10)).toEqual({ kind: 'unavailable' });
  });
});

describe('设置密码', () => {
  it('云端返回的各种结果', async () => {
    reply({ ok: true }); expect(await savePassword('e1', 'abc123')).toEqual({ kind: 'ok' });
    reply({ ok: false, error: 'bad_password' }); expect(await savePassword('e1', 'abc123')).toEqual({ kind: 'bad_password' });
    reply({ ok: false, error: 'no_member' }); expect(await savePassword('e1', 'abc123')).toEqual({ kind: 'no_member' });
    reply({ ok: false, error: 'old_password_wrong' }); expect(await savePassword('e1', 'abc123', '旧密码')).toEqual({ kind: 'old_password_wrong' });
  });

  it('返回的内容对不上、调用失败时按不可用处理', async () => {
    for (const data of [null, 'ok', {}, { ok: 'yes' }, { ok: false }, { ok: false, error: '不认识的错误' }]) {
      reply(data);
      expect(await savePassword('e1', 'abc123')).toEqual({ kind: 'unavailable' });
    }
    fail(); expect(await savePassword('e1', 'abc123')).toEqual({ kind: 'unavailable' });
    mocks.rpc.mockRejectedValue(new Error('网络断开'));
    expect(await savePassword('e1', 'abc123')).toEqual({ kind: 'unavailable' });
  });

  it('参数名与云端函数一致；没有旧密码时不传旧密码', async () => {
    reply({ ok: true });
    await savePassword('e1', 'abc123');
    expect(mocks.rpc).toHaveBeenCalledWith('member_password_set', { p_member_id: 'e1', p_new_password: 'abc123' });
    await savePassword('e1', 'new123', 'old123');
    expect(mocks.rpc).toHaveBeenLastCalledWith('member_password_set', { p_member_id: 'e1', p_new_password: 'new123', p_old_password: 'old123' });
  });

  it('新密码不符合长度要求时直接拒绝，不请求云端', async () => {
    expect(await savePassword('e1', '123')).toEqual({ kind: 'bad_password' });
    expect(await savePassword('e1', 'a'.repeat(65))).toEqual({ kind: 'bad_password' });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('因为旧密码连续输错被云端锁定：返回锁定和等待的秒数（与核对密码的算法一致）', async () => {
    reply({ ok: false, error: 'locked', waitSeconds: 59.2 });
    expect(await savePassword('e1', 'abc123', '旧密码')).toEqual({ kind: 'locked', waitSeconds: 60 });
    reply({ ok: false, error: 'locked' });
    expect(await savePassword('e1', 'abc123', '旧密码')).toEqual({ kind: 'locked', waitSeconds: LOCKED_WAIT_FALLBACK_SECONDS });
  });
});

describe('核对密码', () => {
  it('正确、不正确、没有密码、已锁定四种结果', async () => {
    reply({ result: 'ok' }); expect(await checkPassword('e1', 'abc123')).toEqual({ kind: 'ok' });
    reply({ result: 'wrong' }); expect(await checkPassword('e1', 'abc123')).toEqual({ kind: 'wrong' });
    reply({ result: 'none' }); expect(await checkPassword('e1', 'abc123')).toEqual({ kind: 'none' });
    reply({ result: 'locked', waitSeconds: 120 }); expect(await checkPassword('e1', 'abc123')).toEqual({ kind: 'locked', waitSeconds: 120 });
  });

  it('锁定时：等待时间向上取整、最小为 1 秒；云端没有给出时使用默认值', async () => {
    reply({ result: 'locked', waitSeconds: 59.2 }); expect(await checkPassword('e1', 'x')).toEqual({ kind: 'locked', waitSeconds: 60 });
    reply({ result: 'locked', waitSeconds: 0 }); expect(await checkPassword('e1', 'x')).toEqual({ kind: 'locked', waitSeconds: 1 });
    for (const waitSeconds of [undefined, null, '120', -5, Number.NaN]) {
      reply({ result: 'locked', waitSeconds });
      expect(await checkPassword('e1', 'x')).toEqual({ kind: 'locked', waitSeconds: LOCKED_WAIT_FALLBACK_SECONDS });
    }
    reply({ result: 'locked' });
    expect(await checkPassword('e1', 'x')).toEqual({ kind: 'locked', waitSeconds: LOCKED_WAIT_FALLBACK_SECONDS });
  });

  it('返回的内容对不上、调用失败时按不可用处理', async () => {
    for (const data of [null, 'ok', {}, { result: '别的' }]) {
      reply(data);
      expect(await checkPassword('e1', 'abc123')).toEqual({ kind: 'unavailable' });
    }
    fail(); expect(await checkPassword('e1', 'abc123')).toEqual({ kind: 'unavailable' });
    mocks.rpc.mockRejectedValue(new Error('网络断开'));
    expect(await checkPassword('e1', 'abc123')).toEqual({ kind: 'unavailable' });
  });

  it('参数名与云端函数一致；没有输入密码时直接按不正确处理，不请求云端', async () => {
    reply({ result: 'ok' });
    await checkPassword('e1', 'abc123');
    expect(mocks.rpc).toHaveBeenCalledWith('member_password_verify', { p_member_id: 'e1', p_password: 'abc123' });
    mocks.rpc.mockClear();
    expect(await checkPassword('e1', '')).toEqual({ kind: 'wrong' });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe('管理员重置密码', () => {
  it('云端返回的各种结果', async () => {
    const ADMIN_PASSWORD = 'boss123';
    reply({ ok: true }); expect(await resetPasswordByAdmin('e1', 'a1', ADMIN_PASSWORD)).toEqual({ kind: 'ok' });
    reply({ ok: false, error: 'not_admin' }); expect(await resetPasswordByAdmin('e1', 'a1', ADMIN_PASSWORD)).toEqual({ kind: 'not_admin' });
    reply({ ok: false, error: 'no_member' }); expect(await resetPasswordByAdmin('e1', 'a1', ADMIN_PASSWORD)).toEqual({ kind: 'no_member' });
    reply({ ok: false, error: 'admin_password_required' }); expect(await resetPasswordByAdmin('e1', 'a1', ADMIN_PASSWORD)).toEqual({ kind: 'admin_password_required' });
    reply({ ok: false, error: 'admin_password_wrong' }); expect(await resetPasswordByAdmin('e1', 'a1', ADMIN_PASSWORD)).toEqual({ kind: 'admin_password_wrong' });
    reply({ ok: false, error: 'audit_failed' }); expect(await resetPasswordByAdmin('e1', 'a1', ADMIN_PASSWORD)).toEqual({ kind: 'audit_failed' });
    reply({ ok: false, error: 'locked', waitSeconds: 120 }); expect(await resetPasswordByAdmin('e1', 'a1', ADMIN_PASSWORD)).toEqual({ kind: 'locked', waitSeconds: 120 });
    reply({ ok: false, error: 'locked' }); expect(await resetPasswordByAdmin('e1', 'a1', ADMIN_PASSWORD)).toEqual({ kind: 'locked', waitSeconds: LOCKED_WAIT_FALLBACK_SECONDS });
    reply({ ok: false, error: '别的' }); expect(await resetPasswordByAdmin('e1', 'a1', ADMIN_PASSWORD)).toEqual({ kind: 'unavailable' });
    fail(); expect(await resetPasswordByAdmin('e1', 'a1', ADMIN_PASSWORD)).toEqual({ kind: 'unavailable' });
  });

  it('参数名与云端函数一致：必须带上管理员自己的管理密码', async () => {
    reply({ ok: true });
    await resetPasswordByAdmin('e1', 'a1', 'boss123');
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith('member_password_reset', { p_member_id: 'e1', p_admin_id: 'a1', p_admin_password: 'boss123' });
  });

  it('没有输入管理密码时直接按不正确处理，不请求云端（否则会计一次输错）', async () => {
    expect(await resetPasswordByAdmin('e1', 'a1', '')).toEqual({ kind: 'admin_password_wrong' });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe('本机记录：这位成员已经核对过密码', () => {
  it('默认没有记录；记下之后按成员编号区分', () => {
    expect(hasPasswordChecked('e1')).toBe(false);
    markPasswordChecked('e1');
    expect(hasPasswordChecked('e1')).toBe(true);
    expect(hasPasswordChecked('e2')).toBe(false); // 换了一位成员，仍然没有记录
  });

  it('记在本机的浏览器存储里，刷新页面后仍然有效', () => {
    markPasswordChecked('e1');
    // 记录只存在浏览器存储里：换一个「页面实例」读取，结果相同
    expect(localStorage.getItem('tbh-acct-password-checked')).toBe('["e1"]');
  });

  it('可以清除；清除后又要重新查询', () => {
    markPasswordChecked('e1');
    markPasswordChecked('e2');
    clearPasswordChecked('e1');
    expect(hasPasswordChecked('e1')).toBe(false);
    expect(hasPasswordChecked('e2')).toBe(true);
    clearPasswordChecked('e1'); // 本来就没有记录：不出错
    expect(hasPasswordChecked('e2')).toBe(true);
  });

  it('重复记录不会产生重复项；没有成员编号时不记录', () => {
    markPasswordChecked('e1');
    markPasswordChecked('e1');
    markPasswordChecked('');
    expect(localStorage.getItem('tbh-acct-password-checked')).toBe('["e1"]');
  });

  it('存储里的内容损坏时按没有记录处理，不抛出异常', () => {
    localStorage.setItem('tbh-acct-password-checked', '不是 JSON');
    expect(hasPasswordChecked('e1')).toBe(false);
    localStorage.setItem('tbh-acct-password-checked', '{"e1":true}');
    expect(hasPasswordChecked('e1')).toBe(false);
    localStorage.setItem('tbh-acct-password-checked', '[1,null,"e2"]');
    expect(hasPasswordChecked('e2')).toBe(true);
    expect(hasPasswordChecked('e1')).toBe(false);
  });
});

describe('给人看的提示', () => {
  it('两种提示分别说清楚发生了什么，不会互相混淆', () => {
    expect(PASSWORD_UNAVAILABLE_NOTICE).toBe('密码功能暂时不可用，已按原方式登录');
    expect(PASSWORD_SAVE_FAILED_NOTICE).toContain('暂时无法保存密码');
    expect(PASSWORD_SAVE_FAILED_NOTICE).toContain('已按原方式登录');
    expect(PASSWORD_SAVE_FAILED_NOTICE).toContain('下次登录时会再次提示');
    expect(PASSWORD_SAVE_FAILED_NOTICE).not.toContain('暂时不可用');
  });
});

describe('等待云端的上限', () => {
  it('默认最多等待 6 秒', () => { expect(PASSWORD_CALL_TIMEOUT_MS).toBe(6000); });
});
