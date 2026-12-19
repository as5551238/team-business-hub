/** 登录自主：保持登录、本机密码 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  getKeepChoice, setKeepChoice, applyKeepChoice, sessionTtlMs, isLoginValid, readLoginState, persistLogin, clearLoginState,
  hasDevicePassword, setDevicePassword, clearDevicePassword, verifyDevicePassword, lockState, passwordProblem, MAX_ATTEMPTS, LOCKOUT_MS,
  recordLogoutReason, lastLogoutNotice, noLoginStateNotice,
} from './loginPrefs';

const cryptoOk = typeof crypto !== 'undefined' && !!crypto.subtle;
const DAY = 86400000;
const NOW = new Date('2026-12-05T10:00:00').getTime();

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

describe('保持登录由本人选择', () => {
  it('默认保持 7 天；不合法的保存内容回到默认', () => {
    expect(getKeepChoice()).toBe('7');
    localStorage.setItem('tbh-login-prefs', '{坏');
    expect(getKeepChoice()).toBe('7');
    localStorage.setItem('tbh-login-prefs', JSON.stringify({ keep: '不存在的选项' }));
    expect(getKeepChoice()).toBe('7');
    setKeepChoice('30'); expect(getKeepChoice()).toBe('30');
  });
  it('有效期：不保持为 0，其余分别为 1、7、30 天', () => {
    expect(sessionTtlMs('none')).toBe(0);
    expect(sessionTtlMs('1')).toBe(DAY); expect(sessionTtlMs('7')).toBe(7 * DAY); expect(sessionTtlMs('30')).toBe(30 * DAY);
  });
  it('功能开启时按本人选择判断；关闭时沿用固定 8 小时', () => {
    const st = { userId: 'u1', loginTime: NOW };
    expect(isLoginValid(st, true, NOW + 7 * DAY - 1)).toBe(true);
    expect(isLoginValid(st, true, NOW + 7 * DAY)).toBe(false);
    expect(isLoginValid(st, false, NOW + 8 * 3600000 - 1)).toBe(true);
    expect(isLoginValid(st, false, NOW + 8 * 3600000)).toBe(false);
    expect(isLoginValid(null, true)).toBe(false);
    // 「不保持」：只要会话存储里的登录状态还在就有效，关闭浏览器后随会话消失
    setKeepChoice('none');
    expect(isLoginValid(st, true, NOW + 1)).toBe(true);
    expect(isLoginValid(null, true)).toBe(false);
  });
  it('选择「不保持」时登录状态只存在会话存储里，关闭浏览器后即失效', () => {
    persistLogin('u1', 't1', 'none', NOW);
    expect(localStorage.getItem('tbh-current-user')).toBeNull();
    expect(readLoginState()).toEqual({ userId: 'u1', loginTime: NOW });
    sessionStorage.clear(); // 模拟关闭浏览器
    expect(readLoginState()).toBeNull();
  });
  it('选择保持时存在本地存储；功能关闭时保持原来的做法', () => {
    persistLogin('u1', 't1', '7', NOW);
    expect(localStorage.getItem('tbh-current-user')).toBe('u1');
    expect(localStorage.getItem('tbh-current-team')).toBe('t1');
    persistLogin('u2', 't2', null, NOW);
    expect(localStorage.getItem('tbh-current-user')).toBe('u2');
    clearLoginState();
    expect(readLoginState()).toBeNull();
  });
});

describe('本机密码', () => {
  it('密码长度要求', () => {
    expect(passwordProblem('')).toContain('至少');
    expect(passwordProblem('123')).toContain('至少');
    expect(passwordProblem('a'.repeat(65))).toContain('最多');
    expect(passwordProblem('abcd')).toBe('');
  });
  it.skipIf(!cryptoOk)('设置后需要密码才能通过；保存的不是明文', async () => {
    expect(hasDevicePassword('u1')).toBe(false);
    expect(await verifyDevicePassword('u1', 'abcd')).toBe('none');
    await setDevicePassword('u1', 'abcd');
    expect(hasDevicePassword('u1')).toBe(true);
    expect(await verifyDevicePassword('u1', 'abcd')).toBe('ok');
    expect(await verifyDevicePassword('u1', 'abce')).toBe('wrong');
    expect(localStorage.getItem('tbh-device-lock') || '').not.toContain('abcd');
    await expect(setDevicePassword('u1', '12')).rejects.toThrow('至少');
  });
  it.skipIf(!cryptoOk)('取消后恢复免密', async () => {
    await setDevicePassword('u1', 'abcd');
    clearDevicePassword('u1');
    expect(hasDevicePassword('u1')).toBe(false);
    expect(await verifyDevicePassword('u1', 'abcd')).toBe('none');
  });
  it.skipIf(!cryptoOk)('连续输错达到上限后暂停 1 分钟，之后可以再试', async () => {
    await setDevicePassword('u1', 'abcd');
    for (let i = 0; i < MAX_ATTEMPTS; i++) expect(await verifyDevicePassword('u1', '错误', NOW)).toBe('wrong');
    expect(lockState('u1', NOW)).toEqual({ locked: true, remainingMs: LOCKOUT_MS });
    expect(await verifyDevicePassword('u1', 'abcd', NOW)).toBe('locked');
    expect(lockState('u1', NOW + LOCKOUT_MS).locked).toBe(false);
    expect(await verifyDevicePassword('u1', 'abcd', NOW + LOCKOUT_MS)).toBe('ok');
  });
  it.skipIf(!cryptoOk)('同时发起多次输错，次数不会被漏计，仍会触发暂停', async () => {
    await setDevicePassword('u1', 'abcd');
    const results = await Promise.all(Array.from({ length: 8 }, () => verifyDevicePassword('u1', '错误', NOW)));
    expect(results.filter(r => r === 'wrong').length).toBeGreaterThanOrEqual(MAX_ATTEMPTS);
    expect(results.filter(r => r === 'locked').length).toBe(8 - MAX_ATTEMPTS);
  });
  it('在设置里修改「自动登录」会立即对当前登录生效，登录时间保持不变', () => {
    persistLogin('u1', 't1', '7', NOW);
    applyKeepChoice('none');
    expect(localStorage.getItem('tbh-current-user')).toBeNull();
    expect(sessionStorage.getItem('tbh-current-user')).toBe('u1');
    expect(sessionStorage.getItem('tbh-login-time')).toBe(String(NOW));
    expect(sessionStorage.getItem('tbh-current-team')).toBe('t1');
    expect(getKeepChoice()).toBe('none');
    expect(isLoginValid(readLoginState(), true, NOW + 30 * DAY)).toBe(true);
    applyKeepChoice('1');
    expect(sessionStorage.getItem('tbh-current-user')).toBeNull();
    expect(readLoginState()).toEqual({ userId: 'u1', loginTime: NOW });
    expect(isLoginValid(readLoginState(), true, NOW + 2 * DAY)).toBe(false);
    clearLoginState({ team: true });
    applyKeepChoice('30'); // 没有登录状态时只保存选择
    expect(readLoginState()).toBeNull();
    expect(getKeepChoice()).toBe('30');
  });
  it('退出登录时默认不改动团队标识', () => {
    persistLogin('u1', 't1', '7', NOW);
    clearLoginState();
    expect(readLoginState()).toBeNull();
    expect(localStorage.getItem('tbh-current-team')).toBe('t1');
  });
  it('存储内容损坏时安全读取', () => {
    localStorage.setItem('tbh-device-lock', JSON.stringify({ u1: { salt: 1 } }));
    expect(hasDevicePassword('u1')).toBe(false);
    localStorage.setItem('tbh-device-lock', '"坏"');
    expect(hasDevicePassword('u1')).toBe(false);
    localStorage.setItem('tbh-device-lock-attempts', JSON.stringify({ u1: null }));
    expect(lockState('u1', NOW).locked).toBe(false);
  });
});

describe('登录状态的保存结果与登录页上的说明（2026-12-19）', () => {
  it('保存登录状态：成功时返回 true；存储不可写时返回 false，不抛出异常', () => {
    expect(persistLogin('u1', 't1', '7', NOW)).toBe(true);
    expect(readLoginState()).toEqual({ userId: 'u1', loginTime: NOW });
    const setItem = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === 'tbh-current-user') throw new Error('QuotaExceededError');
      setItem.call(this, key, value);
    });
    try {
      expect(persistLogin('u2', 't1', '7', NOW)).toBe(false);
      expect(readLoginState()).toBeNull();
    } finally { spy.mockRestore(); }
  });

  it('登录页上的说明：写出原因和时间；本人主动退出的不显示', () => {
    expect(lastLogoutNotice(NOW)).toBeNull();
    recordLogoutReason('user_missing', NOW - 60000);
    expect(lastLogoutNotice(NOW)).toContain('成员名单里暂时找不到');
    expect(lastLogoutNotice(NOW)).toContain('今天');
    recordLogoutReason('expired', new Date('2026-12-01T08:05:00').getTime());
    expect(lastLogoutNotice(NOW)).toBe('上次回到登录页（12月1日 08:05）：距离上次登录已经超过保持登录的时长。');
    recordLogoutReason('explicit', NOW);
    expect(lastLogoutNotice(NOW)).toBeNull();
  });

  it('用过这台设备却没有登录状态：说明常见原因；第一次使用的设备不说明', () => {
    expect(noLoginStateNotice()).toBeNull();
    localStorage.setItem('tbh-privacy-consented', '1');
    expect(noLoginStateNotice()).toContain('没有保留登录状态');
  });
});
