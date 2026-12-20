/** 个人设置跟随账号（2026-12-19 用户确认）：界面偏好保存到团队云端，换设备或换入口后登录即恢复 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { setFeature, setMaster, FEATURE_LABELS, isFeatureOn } from './core';

const mocks = vi.hoisted(() => ({ rows: {} as Record<string, { data: unknown; updated_at?: string } | undefined>, calls: [] as unknown[], client: null as unknown, memberId: 'm1' as string | null, now: Date.parse('2026-12-19T10:00:00Z'), failRead: false }));
vi.mock('@/supabase/client', () => ({ getSupabaseClient: () => mocks.client }));
vi.mock('@/lib/appTicket', () => ({ loadTicket: () => (mocks.memberId ? { ticket: 't', expiresAt: Date.now() + 86400000, memberId: mocks.memberId, teamId: 'team1' } : null) }));

import { collectPrefs, hasUnsyncedPrefs, pullPrefs, pushPrefs, schedulePrefsPush, setPrefsReloaderForTest, PREFS_KEYS } from './prefsCloud';

/** 云端的简化模拟：记录 upsert，select 按 member_id 返回 */
function fakeClient() {
  mocks.client = {
    from(table: string) {
      const q: Record<string, unknown> = {};
      let member = '';
      q.select = () => q;
      q.eq = (_col: string, value: string) => { member = value; return q; };
      q.maybeSingle = async () => (mocks.failRead ? { data: null, error: new Error('读取失败') } : { data: mocks.rows[member] ?? null, error: null });
      // 与真实接口一致：upsert 本身不返回 Promise，select() 才返回
      q.upsert = (row: { member_id: string; data: unknown }) => {
        mocks.calls.push({ table, ...row });
        member = row.member_id;
        mocks.rows[row.member_id] = { data: row.data, updated_at: new Date(mocks.now).toISOString() };
        // 上传之后接口返回数据库里的更新时间
        return { error: null, select: async () => ({ data: [{ updated_at: mocks.rows[row.member_id]?.updated_at }], error: null }) };
      };
      return q;
    },
  };
}

beforeEach(() => {
  setMaster(true); setFeature('prefsCloud', true);
  // 开关本身也保存在本机：先设置好开关，再清空本机存储，测试里只保留用例自己写入的设置
  localStorage.clear();
  mocks.rows = {}; mocks.calls = []; mocks.client = null; mocks.memberId = 'm1'; mocks.now = Date.parse('2026-12-19T10:00:00Z'); mocks.failRead = false;
});
afterEach(() => { vi.useRealTimers(); });

describe('个人设置跟随账号', () => {
  it('开关默认打开，说明里写明保存的是什么、不包含什么', () => {
    expect(isFeatureOn('prefsCloud')).toBe(true);
    expect(FEATURE_LABELS.prefsCloud).toContain('界面偏好');
    expect(FEATURE_LABELS.prefsCloud).toContain('不含密码和密钥');
  });

  it('只收集界面偏好的键，不包含登录状态、凭证、密码、密钥', () => {
    localStorage.setItem('tbh-theme', 'se2027');
    localStorage.setItem('tbh-current-user', 'm1');
    localStorage.setItem('tbh-app-ticket', '{}');
    localStorage.setItem('tbh-ai-config', '{}');
    expect(collectPrefs()).toEqual({ 'tbh-theme': 'se2027' });
    for (const forbidden of ['tbh-current-user', 'tbh-login-time', 'tbh-app-ticket', 'tbh-ai-config', 'tbh-email-config']) expect(PREFS_KEYS).not.toContain(forbidden);
  });

  it('设置改动后：稍等片刻上传一次（连续改动只传最后一次），传完不再是「还没传」', async () => {
    vi.useFakeTimers();
    fakeClient();
    localStorage.setItem('tbh-theme', 'se2027');
    schedulePrefsPush();
    localStorage.setItem('tbh-ui-density', 'comfortable');
    schedulePrefsPush();
    expect(hasUnsyncedPrefs()).toBe(true);
    await vi.advanceTimersByTimeAsync(2500);
    expect(mocks.calls).toHaveLength(1);
    expect(mocks.calls[0]).toMatchObject({ table: 'member_preferences', member_id: 'm1', team_id: 'team1', data: { 'tbh-theme': 'se2027', 'tbh-ui-density': 'comfortable' } });
    expect(hasUnsyncedPrefs()).toBe(false);
  });

  it('新设备（本机没有保存过）登录：从云端恢复设置，然后重新加载页面', async () => {
    fakeClient();
    const reload = vi.fn();
    setPrefsReloaderForTest(reload);
    mocks.rows.m1 = { data: { 'tbh-theme': 'se2027', 'tbh-nav-layout': 'optimized' }, updated_at: '2026-12-19T08:00:00.000Z' };
    expect(await pullPrefs()).toBe('applied');
    expect(localStorage.getItem('tbh-theme')).toBe('se2027');
    expect(localStorage.getItem('tbh-nav-layout')).toBe('optimized');
    expect(reload).toHaveBeenCalledTimes(1);
    // 再比较一次：两边已经相同，不再重新加载
    expect(await pullPrefs()).toBe('none');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('本机有改动还没传上去：以本机为准，把它们传上去，不从云端恢复', async () => {
    fakeClient();
    const reload = vi.fn();
    setPrefsReloaderForTest(reload);
    mocks.rows.m1 = { data: { 'tbh-theme': 'light' }, updated_at: new Date().toISOString() };
    localStorage.setItem('tbh-theme', 'se2027');
    localStorage.setItem('tbh-prefs-unsynced', '1');
    expect(await pullPrefs()).toBe('pushed');
    expect((mocks.rows.m1?.data as Record<string, string>)['tbh-theme']).toBe('se2027');
    expect(reload).not.toHaveBeenCalled();
  });

  it('云端还没有这份设置、本机保存过：把本机的传上去', async () => {
    fakeClient();
    localStorage.setItem('tbh-theme', 'schneider');
    expect(await pullPrefs()).toBe('pushed');
    expect((mocks.rows.m1?.data as Record<string, string>)['tbh-theme']).toBe('schneider');
  });

  it('开关关闭的设备：不上传，也不从云端恢复', async () => {
    fakeClient();
    setFeature('prefsCloud', false);
    const reload = vi.fn();
    setPrefsReloaderForTest(reload);
    localStorage.setItem('tbh-theme', 'light');
    mocks.rows.m1 = { data: { 'tbh-theme': 'se2027' }, updated_at: new Date().toISOString() };
    schedulePrefsPush();
    expect(await pushPrefs()).toBe(false);
    expect(await pullPrefs()).toBe('none');
    expect(mocks.calls).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
    expect(localStorage.getItem('tbh-theme')).toBe('light');
  });

  it('云端读取失败：什么都不改，也不重新加载页面', async () => {
    fakeClient();
    mocks.failRead = true;
    const reload = vi.fn();
    setPrefsReloaderForTest(reload);
    localStorage.setItem('tbh-theme', 'light');
    expect(await pullPrefs()).toBe('none');
    expect(mocks.calls).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
    expect(localStorage.getItem('tbh-theme')).toBe('light');
  });

  it('保存时间用数据库返回的时间：即使本机时钟偏快，之后也能正确地与云端比较', async () => {
    fakeClient();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-19T18:00:00Z')); // 本机时钟比数据库快 8 小时
    localStorage.setItem('tbh-theme', 'se2027');
    schedulePrefsPush();
    await vi.advanceTimersByTimeAsync(2500);
    expect(localStorage.getItem('tbh-prefs-saved-at')).toBe(String(mocks.now));
    // 另一台设备稍后改了主题：云端比本机记录的保存时间新，从云端恢复
    vi.setSystemTime(new Date('2026-12-19T18:10:00Z'));
    mocks.rows.m1 = { data: { 'tbh-theme': 'schneider' }, updated_at: '2026-12-19T10:05:00.000Z' };
    const reload = vi.fn();
    setPrefsReloaderForTest(reload);
    expect(await pullPrefs()).toBe('applied');
    expect(localStorage.getItem('tbh-theme')).toBe('schneider');
  });

  it('几个人共用一台设备：换人登录后，不把上一位成员留在本机的设置传到新成员的云端', async () => {
    fakeClient();
    const reload = vi.fn();
    setPrefsReloaderForTest(reload);
    // 本机是成员 m1 的设置
    localStorage.setItem('tbh-theme', 'se2027');
    localStorage.setItem('tbh-prefs-owner', 'm1');
    mocks.memberId = 'm2';
    // m2 在云端还没有设置：本机恢复为默认值并重新加载页面，不上传
    expect(await pullPrefs()).toBe('applied');
    expect(localStorage.getItem('tbh-theme')).toBeNull();
    expect(mocks.calls).toEqual([]);
    expect(reload).toHaveBeenCalledTimes(1);
    // m2 改了主题：这时才作为 m2 的设置上传
    localStorage.setItem('tbh-theme', 'schneider');
    schedulePrefsPush();
    expect(await pushPrefs()).toBe(true);
    expect(mocks.calls).toHaveLength(1);
    expect(mocks.calls[0]).toMatchObject({ member_id: 'm2', data: { 'tbh-theme': 'schneider' } });
  });

  it('几个人共用一台设备：新成员在云端已有设置时，直接从云端恢复', async () => {
    fakeClient();
    const reload = vi.fn();
    setPrefsReloaderForTest(reload);
    localStorage.setItem('tbh-theme', 'se2027');
    localStorage.setItem('tbh-prefs-owner', 'm1');
    mocks.memberId = 'm2';
    mocks.rows.m2 = { data: { 'tbh-theme': 'light' }, updated_at: '2026-12-19T09:00:00.000Z' };
    expect(await pullPrefs()).toBe('applied');
    expect(localStorage.getItem('tbh-theme')).toBe('light');
    expect(localStorage.getItem('tbh-prefs-owner')).toBe('m2');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(mocks.calls).toEqual([]);
  });
});
