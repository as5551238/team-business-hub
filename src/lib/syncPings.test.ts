/**
 * 设备之间的数据同步通知
 * - 通道名称怎么组成
 * - 收到的消息是否合法
 * - 发送端的合并规则：同一条数据 300 毫秒内只发最后一次；通道没准备好时暂存，最多 200 条
 * - 接收端的合并规则：通知是否多到应当改为一次整体刷新
 * 通道和客户端换成模拟实现（记录加入、发送、离开的调用），其余都是真实的代码。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  SYNC_CHANNEL_PREFIX, SYNC_PING_EVENT, ANNOUNCE_WINDOW_MS, MAX_PENDING_PINGS,
  PING_BURST_LIMIT, PING_BURST_WINDOW_MS,
  syncChannelName, parseSyncPing, mergePendingPing, takeDuePings, keepRecentTimes, isPingBurst,
  startSyncPings, announceChange, getSyncHealth, isSyncLive, recordSyncPoll, SEND_RETRY_DELAYS_MS, nextPollAction, FULL_POLL_MS, QUICK_POLL_MS,
  type SyncPing, type PendingPing, type SyncPingEventType,
} from './syncPings';

const KEY = '0123456789abcdef0123456789abcdef';
const AT = 1700000000000;

/** 模拟的通道和客户端：记录加入、发送、离开的调用，测试里决定什么时候确认加入 */
function fakeClient() {
  const state = {
    channels: [] as Array<{ name: string; options: unknown }>,
    listeners: [] as Array<(message: unknown) => void>,
    onSubscribe: null as ((status: unknown) => void) | null,
    sends: [] as Array<{ type: string; event: string; payload: SyncPing }>,
    unsubscribed: 0,
    /** 发送时的表现，默认成功 */
    sendImpl: (): unknown => Promise.resolve('ok'),
    unsubscribeImpl: (): unknown => Promise.resolve('ok'),
  };
  const channel = {
    on(type: string, filter: { event: string }, callback: (message: unknown) => void) {
      if (type === 'broadcast' && filter.event === SYNC_PING_EVENT) state.listeners.push(callback);
      return channel;
    },
    subscribe(callback?: (status: unknown) => void) { state.onSubscribe = callback ?? null; return channel; },
    send(args: { type: string; event: string; payload: SyncPing }) { state.sends.push(args); return state.sendImpl(); },
    unsubscribe() { state.unsubscribed++; return state.unsubscribeImpl(); },
  };
  return {
    state,
    channel(name: string, options?: unknown) { state.channels.push({ name, options }); return channel; },
    /** 云端确认已经加入通道 */
    confirmJoined() { state.onSubscribe?.('SUBSCRIBED'); },
    /** 收到一条广播消息 */
    receive(message: unknown) { state.listeners.forEach(listener => listener(message)); },
  };
}
type FakeClient = ReturnType<typeof fakeClient>;

/** 已发出的通知的内容 */
const sentPings = (client: FakeClient): SyncPing[] => client.state.sends.map(sent => sent.payload);
/** 一条通知的内容。at 是它发出时的时间，默认是测试开始的时间 */
const pingOf = (table: string, id: string, eventType: SyncPingEventType = 'UPSERT', at = AT): SyncPing => ({ table, eventType, id, at });
/** 只比较表、变化类型、编号三项 */
const kindsOf = (client: FakeClient) => sentPings(client).map(ping => [ping.table, ping.eventType, ping.id]);
const waiting = (table: string, id: string, firstAt: number): PendingPing => ({ ping: pingOf(table, id), firstAt });
const messageOf = (payload: unknown) => ({ type: 'broadcast', event: SYNC_PING_EVENT, payload });

/** 测试里启动过的监听，结束时逐个停止，避免暂存的通知留到下一个测试 */
let stops: Array<() => void> = [];
/** 加入通道并让云端确认已经加入（通道准备好） */
function listen(client: FakeClient, onPing: (ping: SyncPing) => void = () => {}) {
  const stop = startSyncPings(client, KEY, onPing);
  stops.push(stop);
  client.confirmJoined();
  return stop;
}
/** 只加入通道，云端还没有确认（通道没准备好） */
function listenUnconfirmed(client: FakeClient) {
  const stop = startSyncPings(client, KEY, () => {});
  stops.push(stop);
  return stop;
}

/** 清掉上一次留下的监听和暂存的通知 */
function resetModule() { startSyncPings(fakeClient(), KEY, () => {})(); }

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(AT); resetModule(); stops = []; });
afterEach(() => { stops.forEach(stop => stop()); stops = []; resetModule(); vi.useRealTimers(); });

describe('通道名称', () => {
  it('通道名称是 app-sync- 加上团队密钥', () => {
    expect(syncChannelName(KEY)).toBe(`${SYNC_CHANNEL_PREFIX}${KEY}`);
    expect(SYNC_CHANNEL_PREFIX).toBe('app-sync-');
  });

  it('密钥里可以有字母、数字和 . _ -，最长 200 个字符', () => {
    expect(syncChannelName('Ab9._-')).toBe('app-sync-Ab9._-');
    expect(syncChannelName('k'.repeat(200))).toBe(`app-sync-${'k'.repeat(200)}`);
  });

  it('密钥不能用来组成通道名称时返回空：没有内容、不是文字、含有别的字符、太长', () => {
    for (const bad of ['', undefined, null, 123, {}, '里面有 空格', '里面有\n换行', 'a/b', 'a:b', '密钥', 'k'.repeat(201)]) {
      expect(syncChannelName(bad)).toBeNull();
    }
  });
});

describe('消息是否合法', () => {
  it('合法的通知返回四项内容', () => {
    expect(parseSyncPing(messageOf({ table: 'tasks', eventType: 'UPSERT', id: 't1', at: AT }))).toEqual({ table: 'tasks', eventType: 'UPSERT', id: 't1', at: AT });
  });

  it('变化类型可以是 INSERT、UPDATE、UPSERT、DELETE', () => {
    for (const eventType of ['INSERT', 'UPDATE', 'UPSERT', 'DELETE'] as const) {
      expect(parseSyncPing(messageOf({ table: 'goals', eventType, id: 'g1', at: AT }))?.eventType).toBe(eventType);
    }
  });

  it('消息里多出来的内容不传出去', () => {
    const parsed = parseSyncPing(messageOf({ table: 'tasks', eventType: 'UPDATE', id: 't1', at: AT, title: '不应该出现的内容', data: { content: '秘密' } }));
    expect(parsed).toEqual({ table: 'tasks', eventType: 'UPDATE', id: 't1', at: AT });
  });

  it('表名可以带下划线和数字，编号是任意有内容的文字', () => {
    expect(parseSyncPing(messageOf({ table: 'schedule_events', eventType: 'INSERT', id: 'lnk_1700000000000-a', at: 0 }))?.table).toBe('schedule_events');
    expect(parseSyncPing(messageOf({ table: 'sprints', eventType: 'DELETE', id: 'x'.repeat(512), at: 0 }))).not.toBeNull();
  });

  it('不是一条消息、或者里面没有内容时忽略', () => {
    for (const bad of [undefined, null, 'tasks', 123, [], {}, { payload: null }, { payload: 'tasks' }, { payload: [] }, messageOf(null), messageOf('tasks')]) {
      expect(parseSyncPing(bad)).toBeNull();
    }
  });

  it('表名不合格时忽略', () => {
    for (const table of [undefined, null, '', 'Tasks', 'task-items', '任务', '1tasks', 'tasks\n', 't'.repeat(64)]) {
      expect(parseSyncPing(messageOf({ table, eventType: 'INSERT', id: 't1', at: AT }))).toBeNull();
    }
  });

  it('变化类型不是四种之一时忽略', () => {
    for (const eventType of [undefined, null, '', 'insert', 'upsert', 'MERGE', 'INSERT ', 1]) {
      expect(parseSyncPing(messageOf({ table: 'tasks', eventType, id: 't1', at: AT }))).toBeNull();
    }
  });

  it('没有编号、编号不是文字或者太长时忽略', () => {
    for (const id of [undefined, null, '', 123, 'x'.repeat(513)]) {
      expect(parseSyncPing(messageOf({ table: 'tasks', eventType: 'INSERT', id, at: AT }))).toBeNull();
    }
  });

  it('发出时间不是非负的有限数字时忽略', () => {
    for (const at of [undefined, null, '1700000000000', -1, NaN, Infinity]) {
      expect(parseSyncPing(messageOf({ table: 'tasks', eventType: 'INSERT', id: 't1', at }))).toBeNull();
    }
  });
});

describe('发送端的合并规则', () => {
  it('同一张表同一条数据只保留最后一次，等待时间仍从第一次算起', () => {
    const merged = mergePendingPing([waiting('tasks', 't1', 1000), waiting('tasks', 't2', 1000)], waiting('tasks', 't1', 1200));
    expect(merged).toHaveLength(2);
    expect(merged.find(item => item.ping.id === 't1')).toEqual({ ping: pingOf('tasks', 't1'), firstAt: 1000 });
    expect(merged.find(item => item.ping.id === 't2')).toEqual({ ping: pingOf('tasks', 't2'), firstAt: 1000 });
  });

  it('不同表里的同一条编号、同一张表里的不同数据，各算各的', () => {
    const merged = mergePendingPing([waiting('goals', '1', 1000)], waiting('tasks', '1', 1100));
    expect(merged).toHaveLength(2);
  });

  it('最多保留 200 条，超出时去掉等待最久的那条', () => {
    expect(MAX_PENDING_PINGS).toBe(200);
    let list: PendingPing[] = [];
    for (let i = 0; i < 200; i++) list = mergePendingPing(list, waiting('tasks', `t${i}`, 1000 + i));
    expect(list).toHaveLength(200);
    list = mergePendingPing(list, waiting('tasks', 't-new', 5000));
    expect(list).toHaveLength(200);
    expect(list.some(item => item.ping.id === 't0')).toBe(false); // 等待最久的那条
    expect(list.some(item => item.ping.id === 't1')).toBe(true);
    expect(list.some(item => item.ping.id === 't-new')).toBe(true);
  });

  it('到了发出时间的通知被取出来，还没到时间的继续等待', () => {
    const { due, rest } = takeDuePings([waiting('tasks', 't1', 1000), waiting('tasks', 't2', 1200), waiting('tasks', 't3', 1300)], 1500);
    expect(due.map(item => item.ping.id)).toEqual(['t1', 't2']); // 1000、1200 加上 300 毫秒都不晚于 1500
    expect(rest.map(item => item.ping.id)).toEqual(['t3']); // 1300 加上 300 毫秒晚于 1500
    expect(ANNOUNCE_WINDOW_MS).toBe(300);
  });
});

describe('接收端的合并规则', () => {
  it('只保留最近 2 秒内的通知', () => {
    expect(PING_BURST_WINDOW_MS).toBe(2000);
    expect(keepRecentTimes([1000, 3001, 3002, 4000, 5000], 5000)).toEqual([3001, 3002, 4000, 5000]);
  });

  it('2 秒内超过 30 条通知时算作特别多', () => {
    expect(PING_BURST_LIMIT).toBe(30);
    const thirty = Array.from({ length: 30 }, (_, i) => i);
    expect(isPingBurst(thirty)).toBe(false);
    expect(isPingBurst([...thirty, 30])).toBe(true);
  });
});

describe('加入通知通道', () => {
  it('用团队密钥组成通道名称加入，不接收自己发出的通知，监听 db-change', () => {
    const client = fakeClient();
    listen(client);
    expect(client.state.channels).toEqual([{ name: `app-sync-${KEY}`, options: { config: { broadcast: { self: false } } } }]);
    expect(client.state.listeners).toHaveLength(1);
  });

  it('收到合法的通知时交给处理函数', () => {
    const client = fakeClient();
    const onPing = vi.fn();
    listen(client, onPing);
    client.receive(messageOf({ table: 'tasks', eventType: 'INSERT', id: 't1', at: AT }));
    client.receive(messageOf({ table: 'notes', eventType: 'DELETE', id: 'n1', at: AT }));
    expect(onPing.mock.calls).toEqual([[pingOf('tasks', 't1', 'INSERT')], [pingOf('notes', 'n1', 'DELETE')]]);
  });

  it('不合法的消息忽略，不交给处理函数', () => {
    const client = fakeClient();
    const onPing = vi.fn();
    listen(client, onPing);
    for (const bad of [null, 'tasks', {}, { payload: null }, { payload: { table: 'tasks', eventType: 'UPSERT', id: '' } }, { payload: { table: 'Tasks', eventType: 'UPSERT', id: 't1' } }, { payload: { table: 'tasks', eventType: 'MERGE', id: 't1' } }, { payload: { table: 'tasks', eventType: 'UPSERT', id: 't1', at: '昨天' } }]) {
      client.receive(bad);
    }
    expect(onPing).not.toHaveBeenCalled();
  });

  it('一条通知处理出错，不影响后面的通知', () => {
    const client = fakeClient();
    const seen: string[] = [];
    listen(client, (ping) => { if (ping.id === 't1') throw new Error('处理出错'); seen.push(ping.id); });
    client.receive(messageOf({ table: 'tasks', eventType: 'UPDATE', id: 't1', at: AT }));
    client.receive(messageOf({ table: 'tasks', eventType: 'UPDATE', id: 't2', at: AT }));
    expect(seen).toEqual(['t2']);
  });

  it('停止之后不再接收通知，并离开通道', () => {
    const client = fakeClient();
    const onPing = vi.fn();
    const stop = listen(client, onPing);
    stop();
    stop(); // 重复停止也不出错
    client.receive(messageOf({ table: 'tasks', eventType: 'UPDATE', id: 't1', at: AT }));
    expect(onPing).not.toHaveBeenCalled();
    expect(client.state.unsubscribed).toBe(1);
  });

  it('密钥不能用来组成通道名称、或者没有云端客户端时：不加入通道，停止函数是空操作', () => {
    for (const key of ['', 'a b', null, undefined]) {
      const client = fakeClient();
      const stop = startSyncPings(client, key, () => {});
      expect(client.state.channels).toHaveLength(0);
      expect(() => stop()).not.toThrow();
    }
    const client = fakeClient();
    const stop = startSyncPings(null, KEY, () => {});
    expect(client.state.channels).toHaveLength(0);
    expect(() => stop()).not.toThrow();
  });

  it('云端客户端可以直接传给 startSyncPings', () => {
    // 只在类型检查时起作用：云端客户端满足 startSyncPings 对客户端的要求
    const acceptClient = (client: SupabaseClient) => startSyncPings(client, KEY, () => {});
    expect(typeof acceptClient).toBe('function');
  });
});

describe('兜底刷新的间隔', () => {
  it('通道畅通时：每 120 秒整体刷新一次，不做快速刷新', () => {
    expect(nextPollAction(0, 0, 0, true)).toBe('none');
    expect(nextPollAction(FULL_POLL_MS - 1, 0, 0, true)).toBe('none');
    expect(nextPollAction(FULL_POLL_MS, 0, 0, true)).toBe('full');
  });
  it('通道不畅通时：整体刷新照旧，中间每 30 秒先刷新最常用的几张表', () => {
    expect(nextPollAction(1000, 0, 0, false)).toBe('none');
    expect(nextPollAction(QUICK_POLL_MS, 0, 0, false)).toBe('quick');
    expect(nextPollAction(QUICK_POLL_MS * 2, 0, QUICK_POLL_MS, false)).toBe('quick');
    expect(nextPollAction(FULL_POLL_MS, 0, QUICK_POLL_MS, false)).toBe('full');
  });
});

describe('发出通知', () => {
  it('通道准备好之后，通知等到 300 毫秒才发出，内容只有四项', async () => {
    const client = fakeClient();
    listen(client);
    announceChange('tasks', 'UPSERT', 't1');
    await vi.advanceTimersByTimeAsync(ANNOUNCE_WINDOW_MS - 1);
    expect(client.state.sends).toHaveLength(0); // 还没到时间
    await vi.advanceTimersByTimeAsync(1);
    expect(client.state.sends).toEqual([{ type: 'broadcast', event: SYNC_PING_EVENT, payload: { table: 'tasks', eventType: 'UPSERT', id: 't1', at: AT } }]);
  });

  it('同一张表同一条数据在 300 毫秒内的多次通知只发最后一次', async () => {
    const client = fakeClient();
    listen(client);
    announceChange('tasks', 'UPSERT', 't1');
    await vi.advanceTimersByTimeAsync(200);
    announceChange('tasks', 'UPDATE', 't1');
    await vi.advanceTimersByTimeAsync(99);
    expect(client.state.sends).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1); // 第一次通知之后 300 毫秒
    expect(sentPings(client)).toEqual([pingOf('tasks', 't1', 'UPDATE', AT + 200)]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(client.state.sends).toHaveLength(1); // 没有再发第二条
  });

  it('过了 300 毫秒再次通知同一条数据时，会再发一条', async () => {
    const client = fakeClient();
    listen(client);
    announceChange('tasks', 'UPSERT', 't1');
    await vi.advanceTimersByTimeAsync(300);
    announceChange('tasks', 'DELETE', 't1');
    await vi.advanceTimersByTimeAsync(299);
    expect(client.state.sends).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sentPings(client)).toEqual([pingOf('tasks', 't1', 'UPSERT', AT), pingOf('tasks', 't1', 'DELETE', AT + 300)]);
  });

  it('不同的数据各发一条', async () => {
    const client = fakeClient();
    listen(client);
    announceChange('tasks', 'UPSERT', 't1');
    announceChange('tasks', 'UPSERT', 't2');
    announceChange('goals', 'INSERT', 'g1');
    await vi.advanceTimersByTimeAsync(300);
    expect(sentPings(client)).toEqual([pingOf('tasks', 't1'), pingOf('tasks', 't2'), pingOf('goals', 'g1', 'INSERT')]);
  });

  it('通道还没准备好时先暂存，准备好之后一起发出', async () => {
    const client = fakeClient();
    listenUnconfirmed(client); // 云端还没有确认加入
    announceChange('tasks', 'UPSERT', 't1');
    announceChange('tasks', 'UPSERT', 't2');
    await vi.advanceTimersByTimeAsync(5000);
    expect(client.state.sends).toHaveLength(0);
    client.confirmJoined();
    expect(sentPings(client)).toEqual([pingOf('tasks', 't1'), pingOf('tasks', 't2')]);
  });

  it('通道还没准备好时最多暂存 200 条', () => {
    const client = fakeClient();
    listenUnconfirmed(client);
    for (let i = 0; i < 201; i++) announceChange('tasks', 'UPSERT', `t${i}`);
    client.confirmJoined();
    expect(client.state.sends).toHaveLength(200);
    const ids = sentPings(client).map(ping => ping.id);
    expect(ids).not.toContain('t0'); // 超出时去掉最早的那条
    expect(ids).toContain('t200');
  });

  it('还没有加入通道时调用不会出错', () => {
    expect(() => announceChange('tasks', 'UPSERT', 't1')).not.toThrow();
  });

  it('参数不合格时什么都不发', async () => {
    const client = fakeClient();
    listen(client);
    announceChange('Tasks', 'UPSERT', 't1');
    announceChange('tasks', 'MERGE' as SyncPingEventType, 't1');
    announceChange('tasks', 'UPSERT', '');
    await vi.advanceTimersByTimeAsync(1000);
    expect(client.state.sends).toHaveLength(0);
  });

  it('发送没有成功时不抛出异常：先自行重试 3 次，仍然失败时等下一次有通知要发再跟着一起发', async () => {
    const client = fakeClient();
    listen(client);
    client.state.sendImpl = () => Promise.resolve('error');
    announceChange('tasks', 'UPSERT', 't1');
    await vi.advanceTimersByTimeAsync(300);
    expect(client.state.sends).toHaveLength(1);
    // 重试的间隔是 1 秒、1 秒、2 秒
    await vi.advanceTimersByTimeAsync(1000);
    expect(client.state.sends).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(client.state.sends).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(2000);
    expect(client.state.sends).toHaveLength(4);
    await vi.advanceTimersByTimeAsync(10000);
    expect(client.state.sends).toHaveLength(4); // 重试完之后不再反复发送
    expect(getSyncHealth().sendFailed).toBe(true);

    client.state.sendImpl = () => Promise.resolve('ok');
    announceChange('tasks', 'UPSERT', 't2');
    await vi.advanceTimersByTimeAsync(300);
    const ids = sentPings(client).slice(4).map(ping => ping.id);
    expect(ids).toHaveLength(2);
    expect(ids).toEqual(expect.arrayContaining(['t2', 't1'])); // 新的一条，加上一次没有发出去的那条
    expect(client.state.sends).toHaveLength(6);
    // 后来发送成功了：「最近一次发送失败」的标记清除
    expect(getSyncHealth().sendFailed).toBe(false);
  });

  it('发送结果直接返回失败（不用等待）时，同样先重试 3 次再停下', async () => {
    const client = fakeClient();
    listen(client);
    client.state.sendImpl = (): unknown => 'error';
    announceChange('tasks', 'UPSERT', 't1');
    await vi.advanceTimersByTimeAsync(SEND_RETRY_DELAYS_MS.reduce((a, b) => a + b, 0) + 10000);
    expect(client.state.sends).toHaveLength(4);
  });

  it('重试的过程中发送成功：这条通知就算发出去了，不再留在待发列表里', async () => {
    const client = fakeClient();
    listen(client);
    let n = 0;
    client.state.sendImpl = () => { n++; return Promise.resolve(n < 3 ? 'error' : 'ok'); };
    announceChange('tasks', 'UPSERT', 't1');
    await vi.advanceTimersByTimeAsync(300 + 1000 + 1000 + 10000);
    expect(client.state.sends).toHaveLength(3);
    expect(getSyncHealth().sendFailed).toBe(false);
  });

  it('发送时抛出异常：与其他失败一样先重试，不再直接丢弃', async () => {
    const client = fakeClient();
    listen(client);
    client.state.sendImpl = () => { throw new Error('连接已断开'); };
    announceChange('tasks', 'UPSERT', 't1');
    await vi.advanceTimersByTimeAsync(300 + 1000);
    expect(client.state.sends).toHaveLength(2);
  });

  it('重试的间隔里停止监听：不再发送，也不会留下待发的通知', async () => {
    const client = fakeClient();
    const stop = listen(client);
    client.state.sendImpl = () => Promise.resolve('error');
    announceChange('tasks', 'UPSERT', 't1');
    await vi.advanceTimersByTimeAsync(300 + 1000);
    expect(client.state.sends).toHaveLength(2);
    stop();
    await vi.advanceTimersByTimeAsync(10000);
    expect(client.state.sends).toHaveLength(2);
  });

  it('一次短暂的发送失败之后通道重新连上：「最近一次发送失败」的标记清除', async () => {
    const client = fakeClient();
    listen(client);
    client.state.sendImpl = () => Promise.resolve('error');
    announceChange('tasks', 'UPSERT', 't1');
    await vi.advanceTimersByTimeAsync(300 + 4000);
    expect(getSyncHealth().sendFailed).toBe(true);
    client.confirmJoined(); // 重新连上
    expect(getSyncHealth().sendFailed).toBe(false);
  });

  it('通道断开后重新连上：把之前没有发送成功的通知再发一次，并做一次整体刷新', async () => {
    const client = fakeClient();
    const reconnected = vi.fn();
    const stop = startSyncPings(client, KEY, () => {}, { onReconnected: reconnected });
    stops.push(stop);
    client.state.sendImpl = (): unknown => Promise.resolve('error');
    client.confirmJoined();
    announceChange('tasks', 'UPSERT', 't1');
    await vi.advanceTimersByTimeAsync(300 + 4000);
    client.state.sendImpl = (): unknown => Promise.resolve('ok');
    client.confirmJoined(); // 重新连上
    expect(sentPings(client).map(ping => ping.id)).toEqual(['t1', 't1', 't1', 't1', 't1']);
    expect(reconnected).toHaveBeenCalledTimes(1);
  });

  it('通道健康状态：加入、断开、重新连上、停止；刷新失败时不算畅通', () => {
    const client = fakeClient();
    const stop = startSyncPings(client, KEY, () => {});
    stops.push(stop);
    expect(getSyncHealth().channel).toBe('connecting');
    client.confirmJoined();
    expect(getSyncHealth().channel).toBe('subscribed');
    recordSyncPoll(true);
    expect(isSyncLive()).toBe(true);
    client.state.onSubscribe?.('CHANNEL_ERROR');
    expect(getSyncHealth().channel).toBe('down');
    expect(isSyncLive()).toBe(false);
    client.confirmJoined();
    expect(isSyncLive()).toBe(true);
    recordSyncPoll(false);
    expect(isSyncLive()).toBe(false);
    recordSyncPoll(true);
    stop();
    expect(getSyncHealth().channel).toBe('none');
    expect(isSyncLive()).toBe(false);
  });

  it('发送时抛出异常或者被拒绝时，同样不抛出异常', async () => {
    const client = fakeClient();
    listen(client);
    client.confirmJoined();
    client.state.sendImpl = () => { throw new Error('连接已断开'); };
    expect(() => announceChange('tasks', 'UPSERT', 't1')).not.toThrow();
    await vi.advanceTimersByTimeAsync(300);
    client.state.sendImpl = () => Promise.reject(new Error('发送失败'));
    announceChange('tasks', 'UPSERT', 't2');
    await vi.advanceTimersByTimeAsync(300);
    expect(client.state.sends).toHaveLength(2);
  });

  it('停止监听之后不再发出暂存的通知', async () => {
    const client = fakeClient();
    const stop = startSyncPings(client, KEY, () => {});
    stops.push(stop);
    announceChange('tasks', 'UPSERT', 't1');
    stop();
    client.confirmJoined(); // 停止之后才确认加入：不算数
    await vi.advanceTimersByTimeAsync(1000);
    expect(client.state.sends).toHaveLength(0);
  });
});
