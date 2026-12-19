/**
 * 通行凭证：保存与读取、对云端函数的调用、让它生效或失效，以及云端客户端带上请求头。
 * 只把「创建云端客户端」换成模拟实现（记录每次创建时传入的请求头），其余都是真实的代码。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  TICKET_HEADER, TICKET_STORAGE_KEY, TICKET_CALL_TIMEOUT_MS, TICKET_UNAVAILABLE_TEXT,
  loadTicket, saveTicket, ticketSaveFailed, clearTicket, issueTicket, revokeTicket, obtainTicket, discardTicket, refreshSyncKey, type AppTicket,
} from './appTicket';
import { getSupabaseClient, initSupabase, isSupabaseConfigured, resetSupabase, refreshSupabaseHeaders } from '@/supabase/client';

type ClientOptions = { global?: { headers?: Record<string, string> } };
const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  createClient: vi.fn<(url: string, anonKey: string, options?: ClientOptions) => unknown>(),
}));

vi.mock('@supabase/supabase-js', () => ({ createClient: mocks.createClient }));

/** 模拟客户端：每次创建都得到一个新的对象，用来分辨「现在用的是哪一个」 */
function connect(): void {
  mocks.createClient.mockImplementation(() => ({ rpc: mocks.rpc, removeAllChannels: vi.fn() }));
  initSupabase('https://example.supabase.co', 'test-key');
}
/** 第 index 次创建客户端时（从 0 开始）传入的全局请求头 */
function headersOf(index: number): Record<string, string> | undefined {
  return mocks.createClient.mock.calls[index]?.[2]?.global?.headers;
}

const DAY = 24 * 3600 * 1000;
const EXPIRES = '2027-01-10T13:00:00.123456+00:00'; // 云端返回的过期时间：带 6 位小数的时间文字
const ISSUED = { ok: true, ticket: 'tok-1', expiresAt: EXPIRES };
const reply = (data: unknown) => mocks.rpc.mockResolvedValue({ data, error: null });
const fail = () => mocks.rpc.mockResolvedValue({ data: null, error: new Error('云端函数不存在') });

function savedTicket(overrides: Partial<AppTicket> = {}): AppTicket {
  return { ticket: 'abc123', expiresAt: Date.now() + DAY, memberId: 'e1', teamId: 't1', ...overrides };
}
const stored = () => localStorage.getItem(TICKET_STORAGE_KEY);

beforeEach(() => {
  localStorage.clear();
  mocks.rpc.mockReset();
  mocks.createClient.mockReset();
  connect();
  // 下面云端返回的过期时间是写死的（2027-01-10）：把「现在」固定在它之前，这套用例不会从那一天起开始失败
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 20, 9, 0, 0));
});
afterEach(() => { vi.useRealTimers(); resetSupabase(); });

describe('凭证的保存与读取', () => {
  it('默认没有凭证；保存之后可以读到同样的内容，并且记在浏览器的本地存储里', () => {
    expect(loadTicket()).toBeNull();
    const ticket = savedTicket();
    saveTicket(ticket);
    expect(loadTicket()).toEqual(ticket);
    expect(JSON.parse(stored() ?? 'null')).toEqual({ ticket: 'abc123', expiresAt: ticket.expiresAt, memberId: 'e1', teamId: 't1' });
  });

  it('还没有团队的成员：团队编号是空字符串，同样是一张有效的凭证', () => {
    saveTicket(savedTicket({ teamId: '' }));
    expect(loadTicket()?.teamId).toBe('');
  });

  it('过期之后读取为空，并清掉这条存储', () => {
    saveTicket(savedTicket({ expiresAt: 5000 }));
    expect(loadTicket(4999)?.ticket).toBe('abc123'); // 过期前仍然有效
    expect(loadTicket(5000)).toBeNull(); // 到期的那一刻起无效
    expect(stored()).toBeNull();
    expect(loadTicket()).toBeNull(); // 之后再读取也不出错
  });

  it('内容损坏时按没有凭证处理，并清掉这条存储，不抛出异常', () => {
    const broken = [
      '不是 JSON',
      'null',
      '[]',
      '["abc123"]',
      '{}',
      JSON.stringify({ ticket: 'abc123' }), // 缺少过期时间、成员编号、团队编号
      JSON.stringify({ ...savedTicket(), ticket: 123 }),
      JSON.stringify({ ...savedTicket(), ticket: '' }),
      JSON.stringify({ ...savedTicket(), ticket: '里面 有空格' }),
      JSON.stringify({ ...savedTicket(), ticket: '里面\n有换行' }),
      JSON.stringify({ ...savedTicket(), expiresAt: '明天' }),
      JSON.stringify({ ...savedTicket(), expiresAt: null }),
      JSON.stringify({ ...savedTicket(), memberId: '' }),
      JSON.stringify({ ...savedTicket(), memberId: 5 }),
      JSON.stringify({ ...savedTicket(), teamId: null }),
    ];
    for (const raw of broken) {
      localStorage.setItem(TICKET_STORAGE_KEY, raw);
      expect(loadTicket()).toBeNull();
      expect(stored()).toBeNull();
    }
  });

  it('本地存储不能使用时：读取按没有凭证处理，保存和清除都不抛出异常', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('存储不可用'); });
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('存储不可用'); });
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('存储不可用'); });
    try {
      expect(loadTicket()).toBeNull();
      expect(() => saveTicket(savedTicket())).not.toThrow();
      expect(() => clearTicket()).not.toThrow();
    } finally {
      getItem.mockRestore(); setItem.mockRestore(); removeItem.mockRestore();
    }
  });

  it('可以清除；本来就没有凭证时清除也不出错', () => {
    expect(() => clearTicket()).not.toThrow();
    saveTicket(savedTicket());
    clearTicket();
    expect(loadTicket()).toBeNull();
    expect(stored()).toBeNull();
  });

  it('保存时只写入凭证的四项内容', () => {
    const withExtra = { ...savedTicket(), extra: '不需要的内容' };
    saveTicket(withExtra);
    expect(JSON.parse(stored() ?? 'null')).toEqual({ ticket: 'abc123', expiresAt: withExtra.expiresAt, memberId: 'e1', teamId: 't1' });
  });
});

describe('凭证里的团队通知通道密钥', () => {
  it('凭证带有团队密钥时，保存之后可以读到同样的内容，本机存储里也带着它', () => {
    const ticket = savedTicket({ syncKey: 'team-key-1' });
    saveTicket(ticket);
    expect(loadTicket()).toEqual(ticket);
    expect(JSON.parse(stored() ?? 'null')).toEqual({ ticket: 'abc123', expiresAt: ticket.expiresAt, memberId: 'e1', teamId: 't1', syncKey: 'team-key-1' });
  });

  it('保存的内容里团队密钥不是文字时按没有处理', () => {
    const ticket = savedTicket();
    saveTicket({ ...ticket, syncKey: 123 as unknown as string });
    expect(loadTicket()).toEqual(ticket);
  });

  it('本机存储里的团队密钥不是文字时忽略它，凭证本身仍然有效', () => {
    for (const syncKey of [null, 5, '', {}, ['a']]) {
      const ticket = savedTicket();
      localStorage.setItem(TICKET_STORAGE_KEY, JSON.stringify({ ...ticket, syncKey }));
      expect(loadTicket()).toEqual(ticket);
      expect(stored()).not.toBeNull(); // 凭证没有被清掉
    }
  });
});

describe('向云端取得凭证', () => {
  it('参数名与云端函数一致；没有密码时不传密码', async () => {
    reply(ISSUED);
    await issueTicket('e1', 't1');
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith('app_issue_ticket', { p_member_id: 'e1', p_team_id: 't1' });
  });

  it('有密码时把密码交给云端核对；还没有团队时团队编号传空字符串', async () => {
    reply(ISSUED);
    await issueTicket('e1', '', 'abc123');
    expect(mocks.rpc).toHaveBeenCalledWith('app_issue_ticket', { p_member_id: 'e1', p_team_id: '', p_password: 'abc123' });
  });

  it('云端正常返回：得到一张凭证，过期时间换算成毫秒数', async () => {
    reply(ISSUED);
    expect(await issueTicket('e1', 't1')).toEqual({
      ok: true,
      ticket: { ticket: 'tok-1', expiresAt: Date.parse('2027-01-10T13:00:00.123Z'), memberId: 'e1', teamId: 't1' },
    });
  });

  it('过期时间也可能是秒数或者毫秒数', async () => {
    reply({ ok: true, ticket: 'tok-1', expiresAt: 1799586000 }); // 秒数
    expect((await issueTicket('e1', 't1', '', 1000))).toMatchObject({ ok: true, ticket: { expiresAt: 1799586000000 } });
    reply({ ok: true, ticket: 'tok-2', expiresAt: 1799586000123 }); // 毫秒数
    expect((await issueTicket('e1', 't1'))).toMatchObject({ ok: true, ticket: { expiresAt: 1799586000123 } });
  });

  it('云端返回团队的通知通道密钥时，凭证带上它', async () => {
    reply({ ok: true, ticket: 'tok-1', expiresAt: EXPIRES, syncKey: 'team-key-1' });
    expect(await issueTicket('e1', 't1')).toEqual({
      ok: true,
      ticket: { ticket: 'tok-1', expiresAt: Date.parse('2027-01-10T13:00:00.123Z'), memberId: 'e1', teamId: 't1', syncKey: 'team-key-1' },
    });
  });

  it('云端返回的团队密钥不是文字、或者没有内容时，凭证里没有这一项', async () => {
    for (const syncKey of [undefined, null, 123, '']) {
      reply({ ok: true, ticket: 'tok-1', expiresAt: EXPIRES, syncKey });
      expect(await issueTicket('e1', 't1')).toEqual({
        ok: true,
        ticket: { ticket: 'tok-1', expiresAt: Date.parse('2027-01-10T13:00:00.123Z'), memberId: 'e1', teamId: 't1' },
      });
    }
  });

  it('云端的各种拒绝：需要密码、密码不正确、找不到成员、不是这个团队的成员', async () => {
    for (const [error, failure] of [['password_required', 'password_required'], ['password', 'password'], ['no_member', 'no_member'], ['not_team_member', 'not_team_member']] as const) {
      reply({ ok: false, error });
      expect(await issueTicket('e1', 't1')).toEqual({ ok: false, failure });
    }
  });

  it('返回的内容对不上时按不可用处理', async () => {
    for (const data of [
      null, 'ok', {}, { ok: 'yes' },
      { ok: true }, // 没有凭证
      { ok: true, ticket: '', expiresAt: EXPIRES },
      { ok: true, ticket: '里面 有空格', expiresAt: EXPIRES },
      { ok: true, ticket: 'tok-1' }, // 没有过期时间
      { ok: true, ticket: 'tok-1', expiresAt: '看不懂的时间' },
      { ok: false }, // 没有说明原因
      { ok: false, error: '不认识的原因' },
    ]) {
      reply(data);
      expect(await issueTicket('e1', 't1')).toEqual({ ok: false, failure: 'unavailable' });
    }
  });

  it('没有连接云端、调用出错、等待超时，都按不可用处理，不抛出异常', async () => {
    resetSupabase(); // 没有连接云端
    expect(await issueTicket('e1', 't1')).toEqual({ ok: false, failure: 'unavailable' });
    connect();
    fail();
    expect(await issueTicket('e1', 't1')).toEqual({ ok: false, failure: 'unavailable' });
    mocks.rpc.mockRejectedValue(new Error('网络断开'));
    expect(await issueTicket('e1', 't1')).toEqual({ ok: false, failure: 'unavailable' });
    mocks.rpc.mockReturnValue(new Promise(() => {})); // 一直没有响应
    expect(await issueTicket('e1', 't1', '', 10)).toEqual({ ok: false, failure: 'unavailable' });
  });

  it('没有成员编号时不请求云端，直接按找不到成员处理', async () => {
    reply(ISSUED);
    expect(await issueTicket('', 't1')).toEqual({ ok: false, failure: 'no_member' });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('默认最多等待 6 秒', () => { expect(TICKET_CALL_TIMEOUT_MS).toBe(6000); });
});

describe('作废凭证', () => {
  it('参数名与云端函数一致；作废之后这张凭证不能再使用，成功时返回 true', async () => {
    reply(null); // 这个函数没有返回内容
    expect(await revokeTicket('tok-1')).toBe(true);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith('app_revoke_ticket', { p_ticket: 'tok-1' });
  });

  it('调用失败时返回 false，不抛出异常', async () => {
    fail();
    expect(await revokeTicket('tok-1')).toBe(false);
    mocks.rpc.mockRejectedValue(new Error('网络断开'));
    expect(await revokeTicket('tok-1')).toBe(false);
  });

  it('没有凭证时不请求云端', async () => {
    expect(await revokeTicket('')).toBe(false);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe('取得凭证后保存到本机', () => {
  it('取得之后保存在本机；调用方接着让云端客户端重新创建，新的客户端立即带上它', async () => {
    reply(ISSUED);
    expect(await obtainTicket('e1', 't1')).toMatchObject({ ok: true });
    expect(loadTicket()).toEqual({ ticket: 'tok-1', expiresAt: Date.parse('2027-01-10T13:00:00.123Z'), memberId: 'e1', teamId: 't1' });
    // 连接云端时创建过一次；取得凭证后调用 refreshSupabaseHeaders()，又创建了一次
    refreshSupabaseHeaders();
    expect(mocks.createClient).toHaveBeenCalledTimes(2);
    expect(headersOf(0)).toEqual({});
    expect(headersOf(1)).toEqual({ [TICKET_HEADER]: 'tok-1' });
    expect(getSupabaseClient()).toBe(mocks.createClient.mock.results[1].value);
  });

  it('取不到凭证时：本机原来保存的凭证保持不变', async () => {
    saveTicket(savedTicket());
    fail();
    expect(await obtainTicket('e2', 't2')).toEqual({ ok: false, failure: 'unavailable' });
    expect(loadTicket()?.ticket).toBe('abc123');
    reply({ ok: false, error: 'password_required' });
    expect(await obtainTicket('e2', 't2')).toEqual({ ok: false, failure: 'password_required' });
    expect(loadTicket()?.ticket).toBe('abc123');
  });

  it('不能进入应用时显示的提示', () => { expect(TICKET_UNAVAILABLE_TEXT).toBe('暂时无法登录，请稍后重试'); });
});

describe('退出登录', () => {
  /** 先登录并让云端客户端带上凭证（共创建两次客户端） */
  async function signedIn() {
    reply(ISSUED);
    await obtainTicket('e1', 't1');
    refreshSupabaseHeaders();
    mocks.rpc.mockClear();
  }

  it('作废本机的凭证、清除本机保存的凭证，云端客户端去掉请求头', async () => {
    await signedIn();
    reply(null);
    discardTicket();
    refreshSupabaseHeaders();

    expect(loadTicket()).toBeNull(); // 本机的凭证立即清除
    expect(stored()).toBeNull();
    await vi.waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('app_revoke_ticket', { p_ticket: 'tok-1' }));
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.createClient).toHaveBeenCalledTimes(3);
    expect(headersOf(2)).toEqual({});
    expect(getSupabaseClient()).toBe(mocks.createClient.mock.results[2].value);
  });

  it('作废没有成功也没有关系：本机的凭证照样清除，云端客户端照样去掉请求头', async () => {
    await signedIn();
    mocks.rpc.mockRejectedValue(new Error('网络断开'));
    expect(() => { discardTicket(); refreshSupabaseHeaders(); }).not.toThrow();

    expect(loadTicket()).toBeNull();
    expect(stored()).toBeNull();
    await vi.waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(1)); // 仍然尝试过作废
    expect(headersOf(2)).toEqual({});
  });

  it('本机没有凭证时：不作废，云端客户端按本机的情况刷新请求头', async () => {
    reply(null);
    discardTicket();
    refreshSupabaseHeaders();
    expect(loadTicket()).toBeNull();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(headersOf(1)).toEqual({});
  });
});

describe('创建云端客户端时带上请求头', () => {
  it('本机没有有效凭证：创建客户端时不带请求头', () => {
    resetSupabase();
    connect(); // 准备测试时已经创建过一次（第 0 次），这里重新创建的是第 1 次
    expect(headersOf(1)).toEqual({});
    expect(getSupabaseClient()).toBe(mocks.createClient.mock.results[1].value);
  });

  it('本机保存着有效的凭证：创建客户端时就带上', () => {
    saveTicket(savedTicket());
    resetSupabase();
    connect();
    expect(headersOf(1)).toEqual({ [TICKET_HEADER]: 'abc123' });
  });

  it('凭证已经过期或者内容损坏：不带请求头，并清掉这条存储', () => {
    saveTicket(savedTicket({ expiresAt: Date.now() - 1 }));
    resetSupabase();
    connect(); // 第 1 次创建
    expect(headersOf(1)).toEqual({});
    expect(stored()).toBeNull();

    localStorage.setItem(TICKET_STORAGE_KEY, '不是 JSON');
    resetSupabase();
    connect(); // 第 2 次创建
    expect(headersOf(2)).toEqual({});
    expect(stored()).toBeNull();
  });

  it('凭证变化后重新创建客户端：取得凭证后带上，清除凭证后去掉', async () => {
    reply(ISSUED);
    await obtainTicket('e1', 't1');
    refreshSupabaseHeaders(); // 登录流程在取得凭证后调用
    expect(headersOf(1)).toEqual({ [TICKET_HEADER]: 'tok-1' });

    clearTicket();
    refreshSupabaseHeaders();
    expect(mocks.createClient).toHaveBeenCalledTimes(3);
    expect(headersOf(2)).toEqual({});
    // 地址和公钥与第一次创建时相同
    expect(mocks.createClient.mock.calls[2].slice(0, 2)).toEqual(mocks.createClient.mock.calls[0].slice(0, 2));
  });

  it('还没有创建过客户端时调用：不创建，返回空', () => {
    saveTicket(savedTicket());
    resetSupabase();
    expect(refreshSupabaseHeaders()).toBeNull();
    expect(mocks.createClient).toHaveBeenCalledTimes(1); // 只有准备测试时的那一次
    expect(isSupabaseConfigured()).toBe(false);
  });
});

describe('补取团队的通知通道密钥', () => {
  /** 云端签发的一张带团队密钥的新凭证 */
  const ISSUED_WITH_KEY = { ok: true, ticket: 'tok-2', expiresAt: EXPIRES, syncKey: 'team-key-1' };
  const newTicket = (): AppTicket => ({ ticket: 'tok-2', expiresAt: Date.parse('2027-01-10T13:00:00.123Z'), memberId: 'e1', teamId: 't1', syncKey: 'team-key-1' });
  /** 本机保存着一张较早的凭证（那时云端还没有返回团队密钥） */
  function savedEarlier(): AppTicket {
    const ticket = savedTicket();
    saveTicket(ticket);
    return ticket;
  }

  it('凭证里已经有团队密钥时：不请求云端，直接返回这张凭证', async () => {
    const ticket = savedTicket({ syncKey: 'team-key-1' });
    saveTicket(ticket);
    expect(await refreshSyncKey()).toEqual({ ok: true, ticket });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('补取成功：用凭证对应的成员和团队向云端索取一张带团队密钥的新凭证，不传密码，并保存到本机替换原来的', async () => {
    savedEarlier();
    reply(ISSUED_WITH_KEY);
    expect(await refreshSyncKey()).toEqual({ ok: true, ticket: newTicket() });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith('app_issue_ticket', { p_member_id: 'e1', p_team_id: 't1' });
    expect(loadTicket()).toEqual(newTicket());
    expect(JSON.parse(stored() ?? 'null')).toEqual({ ...newTicket() });
  });

  it('云端要求密码：返回需要重新登录，本机原来保存的凭证保持不变', async () => {
    const before = savedEarlier();
    reply({ ok: false, error: 'password_required' });
    expect(await refreshSyncKey()).toEqual({ ok: false, failure: 'password_required' });
    expect(loadTicket()).toEqual(before);
  });

  it('调用失败：按不可用处理，本机原来保存的凭证保持不变，不抛出异常', async () => {
    const before = savedEarlier();
    const failures: Array<() => void> = [
      () => fail(), // 云端返回错误
      () => mocks.rpc.mockRejectedValue(new Error('网络断开')),
      () => mocks.rpc.mockReturnValue(new Promise(() => {})), // 一直没有响应
      () => reply({ ok: false, error: 'no_member' }),
      () => reply({ ok: false, error: 'not_team_member' }),
      () => reply({ ok: false }),
      () => reply({ ok: true }), // 没有凭证
    ];
    for (const arrange of failures) {
      arrange();
      expect(await refreshSyncKey(20)).toEqual({ ok: false, failure: 'unavailable' });
      expect(loadTicket()).toEqual(before);
    }
    resetSupabase(); // 没有连接云端
    expect(await refreshSyncKey()).toEqual({ ok: false, failure: 'unavailable' });
    expect(loadTicket()).toEqual(before);
  });

  it('云端返回的内容里没有团队密钥：按不可用处理，不用这张新凭证替换原来的', async () => {
    const before = savedEarlier();
    reply({ ok: true, ticket: 'tok-2', expiresAt: EXPIRES });
    expect(await refreshSyncKey()).toEqual({ ok: false, failure: 'unavailable' });
    expect(loadTicket()).toEqual(before);
  });

  it('本机没有有效的凭证：按不可用处理，不请求云端', async () => {
    reply(ISSUED_WITH_KEY);
    expect(await refreshSyncKey()).toEqual({ ok: false, failure: 'unavailable' });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('调用期间退出了登录（本机的凭证被清除）：不保存索取到的凭证', async () => {
    savedEarlier();
    let answer: (data: unknown) => void = () => {};
    mocks.rpc.mockImplementation(() => new Promise(resolve => { answer = (data: unknown) => resolve({ data, error: null }); }));
    const pending = refreshSyncKey();
    await vi.waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(1)); // 等它真正向云端发起请求
    clearTicket(); // 退出登录
    answer(ISSUED_WITH_KEY);
    expect(await pending).toEqual({ ok: false, failure: 'unavailable' });
    expect(loadTicket()).toBeNull();
    expect(stored()).toBeNull();
  });

  it('调用期间换了成员登录：索取到的凭证不属于现在的登录状态，不保存', async () => {
    savedEarlier();
    let answer: (data: unknown) => void = () => {};
    mocks.rpc.mockImplementation(() => new Promise(resolve => { answer = (data: unknown) => resolve({ data, error: null }); }));
    const pending = refreshSyncKey();
    await vi.waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(1)); // 等它真正向云端发起请求
    const other = savedTicket({ ticket: 'ticket-of-other', memberId: 'e2', teamId: 't2' });
    saveTicket(other);
    answer(ISSUED_WITH_KEY);
    expect(await pending).toEqual({ ok: false, failure: 'unavailable' });
    expect(loadTicket()).toEqual(other);
  });
});

describe('保存凭证的结果（2026-12-19：登录状态保存失败时要提示本人）', () => {
  beforeEach(() => localStorage.clear());

  it('保存成功返回 true，ticketSaveFailed 为 false；存储不可写时返回 false，ticketSaveFailed 为 true', () => {
    expect(saveTicket(savedTicket())).toBe(true);
    expect(ticketSaveFailed()).toBe(false);
    const setItem = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === TICKET_STORAGE_KEY) throw new Error('QuotaExceededError');
      setItem.call(this, key, value);
    });
    try {
      localStorage.removeItem(TICKET_STORAGE_KEY);
      expect(saveTicket(savedTicket())).toBe(false);
      expect(ticketSaveFailed()).toBe(true);
      expect(loadTicket()).toBeNull();
    } finally { spy.mockRestore(); }
    // 之后保存成功时恢复为 false
    expect(saveTicket(savedTicket())).toBe(true);
    expect(ticketSaveFailed()).toBe(false);
  });
});
