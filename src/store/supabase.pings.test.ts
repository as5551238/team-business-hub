/**
 * 五个云端写入函数与设备之间的数据同步通知
 * - 云端确认写入成功之后，才通知同事的设备（announceChange）；批量写入时每一条都通知
 * - 写入没有成功时不通知：云端返回错误、重试之后仍然失败、因为数据已被其他人修改而没有写入
 * - 通知发不出去，不影响已经保存的数据
 * 云端客户端换成模拟实现（记录每一次写入，由测试决定成功还是失败）；
 * announceChange 换成保留了原来实现的记录函数，用来核对通知的内容。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { announceChange, startSyncPings, SYNC_PING_EVENT, type SyncPingChannel, type SyncPingClient } from '@/lib/syncPings';
import { supabaseUpsert, supabaseUpdate, supabaseInsert, supabaseInsertSilent, supabaseDelete } from './supabase';

const mocks = vi.hoisted(() => ({ client: null as unknown }));

vi.mock('@/supabase/client', () => ({ getSupabaseClient: () => mocks.client }));
vi.mock('@/lib/syncPings', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/syncPings')>();
  return { ...actual, announceChange: vi.fn(actual.announceChange) };
});

/** 一次写入的结果 */
type Outcome = { error: { status: number; code: string; message: string } | null; count?: number };
/** 云端这一轮写入的表现 */
type Plan = 'ok' | 'permanent' | 'retryable' | 'conflict' | 'flaky';

/**
 * 模拟的云端客户端：记录每一次写入，并按 plan 给出结果
 * - ok：写入成功；permanent：违反约束这类重试也不会成功的错误；retryable：服务端错误，可以重试
 * - conflict：更新时数据已被别人改过（没有影响到任何一行）；flaky：第一次失败，重试时成功
 */
function cloud(plan: Plan = 'ok') {
  let attempt = 0;
  const writes: Array<{ table: string; op: string; id: unknown }> = [];
  const outcome = (op: string): Outcome => {
    attempt++;
    switch (plan) {
      case 'permanent': return { error: { status: 400, code: '23514', message: 'violates check constraint' } };
      case 'retryable': return { error: { status: 500, code: '', message: '服务端错误' } };
      case 'conflict': return op === 'update' ? { error: null, count: 0 } : { error: null };
      case 'flaky': return attempt === 1 ? { error: { status: 500, code: '', message: '服务端错误' } } : { error: null };
      default: return { error: null };
    }
  };
  mocks.client = {
    from(table: string) {
      const chain = (op: string) => ({
        eq() { return chain(op); },
        then<R>(onFulfilled?: (value: Outcome) => R, onRejected?: (reason: unknown) => R) { return Promise.resolve(outcome(op)).then(onFulfilled, onRejected); },
      });
      return {
        upsert(rows: Record<string, unknown> | Record<string, unknown>[]) {
          for (const row of Array.isArray(rows) ? rows : [rows]) writes.push({ table, op: 'upsert', id: row.id });
          return Promise.resolve(outcome('upsert'));
        },
        update() { writes.push({ table, op: 'update', id: undefined }); return chain('update'); },
        delete() { writes.push({ table, op: 'delete', id: undefined }); return chain('delete'); },
      };
    },
  };
  return { writes };
}

const notifications = () => vi.mocked(announceChange).mock.calls;
const row = (id: string) => ({ id, title: `事项 ${id}`, teamId: 't1', updatedAt: '2026-12-11T08:00:00.000Z' });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.mocked(announceChange).mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  // 清掉上一个测试留下的暂存通知：加入一个通道再立即停止
  const unused: SyncPingChannel = {
    on: () => { throw new Error('测试不会用到'); },
    subscribe: () => { throw new Error('测试不会用到'); },
    send: () => { throw new Error('测试不会用到'); },
    unsubscribe: () => { throw new Error('测试不会用到'); },
  };
  startSyncPings({ channel: () => unused }, 'unused-key', () => {})();
  cloud();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  mocks.client = null;
});

describe('supabaseUpsert', () => {
  it('写入一条成功之后发出一条通知：哪张表的哪一条变了', async () => {
    await supabaseUpsert('tasks', row('t1'));
    expect(notifications()).toEqual([['tasks', 'UPSERT', 't1']]);
  });

  it('批量写入时对每一条都发出通知', async () => {
    await supabaseUpsert('tasks', [row('t1'), row('t2'), row('t3')]);
    expect(notifications()).toEqual([['tasks', 'UPSERT', 't1'], ['tasks', 'UPSERT', 't2'], ['tasks', 'UPSERT', 't3']]);
  });

  it('一次写入的条数超过一批（100 条）时，每一批都写入成功之后才通知，每一条都通知到', async () => {
    const rows = Array.from({ length: 150 }, (_, i) => row(`t${i}`));
    await supabaseUpsert('tasks', rows);
    expect(notifications()).toHaveLength(150);
    expect(notifications().map(call => call[2])).toEqual(rows.map(r => r.id));
  });

  it('云端返回重试也不会成功的错误时不通知', async () => {
    cloud('permanent');
    await supabaseUpsert('tasks', [row('t1'), row('t2')]);
    expect(notifications()).toHaveLength(0);
  });

  it('重试之后仍然失败时不通知', async () => {
    const { writes } = cloud('retryable');
    const writing = supabaseUpsert('tasks', row('t1'));
    await vi.advanceTimersByTimeAsync(3000); // 等两次重试（间隔 1 秒、2 秒）都做完
    await writing;
    expect(writes).toHaveLength(3); // 第一次加两次重试
    expect(notifications()).toHaveLength(0);
  });

  it('第一次失败、重试时成功：通知一次', async () => {
    const writing = supabaseUpsert('tasks', row('t1'));
    await vi.advanceTimersByTimeAsync(1000); // 等它重试
    await writing;
    expect(notifications()).toEqual([['tasks', 'UPSERT', 't1']]);
  });
});

describe('supabaseUpdate', () => {
  it('更新成功之后发出一条通知', async () => {
    await supabaseUpdate('tasks', 't1', { title: '新的标题' });
    expect(notifications()).toEqual([['tasks', 'UPDATE', 't1']]);
  });

  it('数据已被其他人修改、这次没有写入时不通知', async () => {
    cloud('conflict');
    await supabaseUpdate('tasks', 't1', { title: '新的标题' }, '2026-12-10T08:00:00.000Z');
    expect(notifications()).toHaveLength(0);
  });

  it('云端返回错误时不通知', async () => {
    cloud('permanent');
    await supabaseUpdate('tasks', 't1', { title: '新的标题' });
    expect(notifications()).toHaveLength(0);
  });
});

describe('supabaseInsert 与 supabaseInsertSilent', () => {
  it('supabaseInsert 写入成功之后发出一条通知', async () => {
    await supabaseInsert('item_links', row('lnk1'));
    expect(notifications()).toEqual([['item_links', 'INSERT', 'lnk1']]);
  });

  it('supabaseInsert 写入失败时不通知', async () => {
    cloud('permanent');
    await supabaseInsert('item_links', row('lnk1'));
    expect(notifications()).toHaveLength(0);
  });

  it('supabaseInsertSilent 写入成功之后发出一条通知', async () => {
    await supabaseInsertSilent('notifications', row('n1'));
    expect(notifications()).toEqual([['notifications', 'INSERT', 'n1']]);
  });

  it('supabaseInsertSilent 写入失败时不通知，也不抛出异常', async () => {
    cloud('retryable'); // 这个函数不重试
    await expect(supabaseInsertSilent('notifications', row('n1'))).resolves.toBeUndefined();
    expect(notifications()).toHaveLength(0);
  });
});

describe('supabaseDelete', () => {
  it('删除成功之后发出一条通知', async () => {
    await supabaseDelete('tasks', 't1');
    expect(notifications()).toEqual([['tasks', 'DELETE', 't1']]);
  });

  it('删除没有成功时不通知', async () => {
    cloud('retryable');
    const deleting = supabaseDelete('tasks', 't1');
    await vi.advanceTimersByTimeAsync(3000);
    await deleting;
    expect(notifications()).toHaveLength(0);
  });
});

describe('没有连接云端时', () => {
  it('五个写入函数都不写入，也不通知', async () => {
    mocks.client = null;
    await supabaseUpsert('tasks', row('t1'));
    await supabaseUpdate('tasks', 't1', { title: '新的标题' });
    await supabaseInsert('tasks', row('t1'));
    await supabaseInsertSilent('tasks', row('t1'));
    await supabaseDelete('tasks', 't1');
    expect(notifications()).toHaveLength(0);
  });
});

describe('通知发不出去', () => {
  /** 加入一个通知通道，并让发送时的表现由测试决定 */
  function channelSending(sendImpl: () => unknown) {
    const sends: Array<{ event: string; payload: unknown }> = [];
    const channel: SyncPingChannel = {
      on() { return channel; },
      subscribe(callback: (status: unknown) => void) { callback('SUBSCRIBED'); return channel; },
      send(args) { sends.push(args); return sendImpl(); },
      unsubscribe() { return Promise.resolve('ok'); },
    };
    const client: SyncPingClient = { channel: () => channel };
    const stop = startSyncPings(client, 'team-key-1', () => {});
    return { sends, stop };
  }

  it.each([
    ['发送时出错', (): unknown => Promise.resolve('error')],
    ['被拒绝', (): unknown => Promise.reject(new Error('发送失败'))],
    ['抛出异常', (): unknown => { throw new Error('连接已断开'); }],
  ])('%s：数据照常保存，不抛出异常', async (_name, sendImpl) => {
    const { sends, stop } = channelSending(sendImpl);
    try {
      await expect(supabaseUpsert('tasks', row('t1'))).resolves.toBeUndefined();
      await expect(supabaseDelete('tasks', 't2')).resolves.toBeUndefined(); // 换一条数据：同一条数据的两次通知会合并成最后一次
      await vi.advanceTimersByTimeAsync(1000); // 等通知真正发出去
      expect(sends.map(sent => [sent.event, (sent.payload as { id: string }).id])).toEqual([[SYNC_PING_EVENT, 't1'], [SYNC_PING_EVENT, 't2']]);
    } finally {
      stop();
    }
  });
});
