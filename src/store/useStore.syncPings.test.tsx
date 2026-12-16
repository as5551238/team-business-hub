/**
 * 状态仓库收到「数据变更通知」之后的处理（渲染真实的状态仓库，云端客户端换成模拟实现）
 * - 连接云端后加入团队的通知通道：凭证里带有团队密钥时直接加入；没有时先补取，补取到之后再加入
 * - 收到通知后按编号读取最新的一条，合并进本地状态；删除的通知直接移除；云端已经没有这一条时按删除处理
 * - 自己 2 秒内刚写过的数据不处理；同一条数据 500 毫秒内只读取一次
 * - 通知特别多时改为一次兜底刷新
 * - 退出登录、断开连接之后停止监听；重新登录后恢复
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import type { AppState, Member, Task } from '@/types';
import { ensureAppStateDefaults, SUPABASE_CONFIG_KEY } from './types';
import { saveTicket, clearTicket, loadTicket, TICKET_STORAGE_KEY } from '@/lib/appTicket';
import { PING_FETCH_COALESCE_MS, PING_BURST_LIMIT, PING_BURST_COOLDOWN_MS } from '@/lib/syncPings';

const mocks = vi.hoisted(() => ({ client: null as unknown, fetchAll: vi.fn() }));

// 云端客户端：换成模拟实现（见下面的 fakeClient）；连接云端时下载数据的入口也换成模拟实现
vi.mock('@/supabase/client', () => ({
  getSupabaseClient: () => mocks.client,
  initSupabase: vi.fn(),
  resetSupabase: vi.fn(),
  setRLSContext: vi.fn(),
}));
vi.mock('@/store/supabase', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/store/supabase')>()),
  fetchAllFromSupabase: mocks.fetchAll,
}));

import { StoreProvider, useStore } from './useStore';

type Row = Record<string, unknown>;
interface QueryResult { data: Row[] | null; error: unknown; count: number | null }
interface FakeQuery {
  select(): FakeQuery;
  eq(column: string, value: unknown): FakeQuery;
  order(): FakeQuery;
  limit(): FakeQuery;
  then<A>(onFulfilled?: (value: QueryResult) => A, onRejected?: (reason: unknown) => A): Promise<A>;
}
interface WriteResult { data: null; error: null; count: number }
/** 模拟的一次写入：可以带条件，可以等待，一律成功 */
interface FakeWriter {
  eq(): FakeWriter;
  then<A>(onFulfilled?: (value: WriteResult) => A, onRejected?: (reason: unknown) => A): Promise<A>;
}

const KEY = 'team-key-1';
const NOW = Date.parse('2026-12-11T12:00:00.000Z');
const ME: Member = { id: 'me', name: '本人', role: 'admin', status: 'active', teamId: 't1' } as Member;

/** 云端 tasks 表里的一行（列名是下划线写法） */
const taskRow = (id: string, title: string, updatedAt = '2026-12-11T11:30:00.000Z') => ({ id, title, team_id: 't1', status: 'todo', due_date: '2026-12-20', created_at: '2026-12-01T00:00:00.000Z', updated_at: updatedAt });
/** 本地状态里的一项任务 */
const localTask = (id: string, title: string, updatedAt = '2026-12-11T11:00:00.000Z'): Task => ({ id, title, teamId: 't1', updatedAt } as Task);

/**
 * 模拟的云端客户端
 * - rows：各表在云端的数据
 * - reads：真正执行的读取。按编号读取带 id 条件；兜底刷新读取整张表
 */
function fakeClient() {
  const state = {
    rows: {} as Record<string, Row[]>,
    /** 读取这些表时返回的错误（模拟网络出错） */
    readErrors: {} as Record<string, unknown>,
    /** 读取之前先等这个承诺完成（用来让一次刷新停在半路） */
    gate: null as Promise<void> | null,
    reads: [] as Array<{ table: string; filters: Array<[string, unknown]> }>,
    channelNames: [] as string[],
    channelOptions: [] as unknown[],
    broadcastHandlers: [] as Array<(message: unknown) => void>,
    onSubscribe: null as ((status: string) => void) | null,
    unsubscribed: [] as string[],
    rpc: vi.fn(),
  };
  const query = (table: string): FakeQuery => {
    const filters: Array<[string, unknown]> = [];
    const run = async (): Promise<QueryResult> => {
      state.reads.push({ table, filters });
      if (state.gate) await state.gate;
      if (state.readErrors[table]) return { data: null, error: state.readErrors[table], count: null };
      const rows = (state.rows[table] ?? []).filter(row => filters.every(([column, value]) => row[column] === value));
      return { data: rows, error: null, count: rows.length };
    };
    const self: FakeQuery = {
      select: () => self,
      eq: (column, value) => { filters.push([column, value]); return self; },
      order: () => self,
      limit: () => self,
      then: (onFulfilled, onRejected) => run().then(onFulfilled, onRejected),
    };
    return self;
  };
  /** 一次写入：一律成功（可以带条件，可以等待） */
  const written = (): FakeWriter => {
    const result: WriteResult = { data: null, error: null, count: 1 };
    const writer: FakeWriter = {
      eq: () => writer,
      then: (onFulfilled, onRejected) => Promise.resolve(result).then(onFulfilled, onRejected),
    };
    return writer;
  };
  const client = {
    state,
    rpc: state.rpc,
    from(table: string) {
      return {
        select: () => query(table),
        upsert: () => Promise.resolve({ data: null, error: null, count: 1 }),
        insert: () => written(),
        update: () => written(),
        delete: () => written(),
      };
    },
    channel(name: string, options?: unknown) {
      state.channelNames.push(name);
      state.channelOptions.push(options);
      const channel = {
        on(type: string, filter: { event?: string }, callback: (message: unknown) => void) {
          if (type === 'broadcast' && filter?.event === 'db-change') state.broadcastHandlers.push(callback);
          return channel;
        },
        subscribe(callback?: (status: string) => void) { state.onSubscribe = callback ?? null; return channel; },
        send: () => Promise.resolve('ok'),
        unsubscribe() { state.unsubscribed.push(name); return Promise.resolve('ok'); },
      };
      return channel;
    },
  };
  return client;
}
type FakeClient = ReturnType<typeof fakeClient>;

/** 同事的设备发来一条通知 */
function notify(client: FakeClient, table: string, eventType: string, id: string) {
  act(() => {
    const message = { type: 'broadcast', event: 'db-change', payload: { table, eventType, id, at: Date.now() } };
    client.state.broadcastHandlers.forEach(handler => handler(message));
  });
}
/** 把时间往前拨多少毫秒，并等这期间的事情做完 */
async function pass(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}
const rowReads = (client: FakeClient) => client.state.reads.filter(read => read.filters.some(([column]) => column === 'id'));
const tableReads = (client: FakeClient) => client.state.reads.filter(read => !read.filters.some(([column]) => column === 'id'));

let latest: AppState | null = null;
let actions: ReturnType<typeof useStore> | null = null;
function Probe() {
  const store = useStore();
  latest = store.state;
  actions = store;
  return null;
}
const taskIds = () => (latest?.tasks ?? []).map(task => task.id).sort();
const titleOf = (id: string) => (latest?.tasks ?? []).find(task => task.id === id)?.title;

/** 本机保存着一张带有团队密钥的通行凭证（默认），然后连接云端 */
async function connect(options: { ticket?: 'with-key' | 'without-key' | 'none'; teamId?: string; localTasks?: Task[]; issued?: unknown } = {}) {
  localStorage.setItem(SUPABASE_CONFIG_KEY, JSON.stringify({ url: 'https://example.supabase.co', anonKey: 'test-key' }));
  const kind = options.ticket ?? 'with-key';
  if (kind !== 'none') saveTicket({ ticket: 'ticket-1', expiresAt: NOW + 24 * 3600 * 1000, memberId: 'me', teamId: options.teamId ?? 't1', ...(kind === 'with-key' ? { syncKey: KEY } : {}) });
  const client = fakeClient();
  if (options.issued !== undefined) client.state.rpc.mockResolvedValue(options.issued);
  mocks.client = client;
  mocks.fetchAll.mockResolvedValue(ensureAppStateDefaults({
    members: [ME], currentUser: ME, currentTeamId: 't1', tasks: options.localTasks ?? [],
  } as Partial<AppState> & { members: Member[] }));
  render(<StoreProvider><Probe /></StoreProvider>);
  await waitFor(() => expect(client.state.channelNames.some(name => name.startsWith('db-changes'))).toBe(true));
  if (kind === 'with-key') await waitFor(() => expect(client.state.channelNames).toContain(`app-sync-${KEY}`));
  // 连接时状态仓库会先整体刷新一次：等它做完，之后的读取都算测试里触发的
  await waitFor(() => expect(client.state.reads.some(read => read.table === 'team_members')).toBe(true));
  await pass(50);
  client.state.reads.length = 0;
  client.state.onSubscribe?.('SUBSCRIBED');
  return client;
}
/** 等到状态仓库开始实时同步（加入「数据变更订阅」的通道） */
async function connected() {
  const client = mocks.client as FakeClient;
  await waitFor(() => expect(client.state.channelNames.length).toBeGreaterThan(0));
  return client;
}

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  window.location.hash = '';
  // 页面在前台：兜底刷新只在页面可见时执行
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'], shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
  mocks.fetchAll.mockReset();
  mocks.client = null;
  latest = null; actions = null;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear(); sessionStorage.clear();
});

describe('连接云端后加入团队的通知通道', () => {
  it('凭证里带有团队密钥：连接云端后加入 app-sync- 加密钥的通道，不接收自己发出的通知，监听 db-change；原有的数据变更订阅保留', async () => {
    const client = await connect();
    expect(client.state.channelNames).toContain(`app-sync-${KEY}`);
    const index = client.state.channelNames.indexOf(`app-sync-${KEY}`);
    expect(client.state.channelOptions[index]).toEqual({ config: { broadcast: { self: false } } });
    expect(client.state.broadcastHandlers).toHaveLength(1);
    // 原有的「数据变更订阅」照常加入（通道名以 db-changes 开头）
    expect(client.state.channelNames.some(name => name.startsWith('db-changes'))).toBe(true);
    expect(client.state.rpc).not.toHaveBeenCalled(); // 已经有团队密钥，不需要补取
  });

  it('凭证里没有团队密钥：先向云端补取一张带密钥的凭证（不传密码），补取到之后保存到本机并加入通知通道', async () => {
    const client = await connect({
      ticket: 'without-key',
      issued: { data: { ok: true, ticket: 'ticket-2', expiresAt: '2027-01-10T13:00:00.000+00:00', syncKey: KEY }, error: null },
    });
    await waitFor(() => expect(client.state.channelNames).toContain(`app-sync-${KEY}`));
    expect(client.state.rpc.mock.calls).toEqual([['app_issue_ticket', { p_member_id: 'me', p_team_id: 't1' }]]);
    expect(loadTicket()).toMatchObject({ ticket: 'ticket-2', syncKey: KEY });
  });

  it('补取时云端要求密码（需要重新登录）：不加入通知通道，本机的凭证保持不变', async () => {
    const client = await connect({ ticket: 'without-key', issued: { data: { ok: false, error: 'password_required' }, error: null } });
    await connected();
    await waitFor(() => expect(client.state.rpc).toHaveBeenCalledTimes(1));
    await pass(100);
    expect(client.state.channelNames.some(name => name.startsWith('app-sync-'))).toBe(false);
    expect(loadTicket()).toMatchObject({ ticket: 'ticket-1' });
    expect(loadTicket()?.syncKey).toBeUndefined();
  });

  it('补取时调用失败：同样不加入通知通道，凭证保持不变', async () => {
    const client = await connect({ ticket: 'without-key', issued: { data: null, error: new Error('网络断开') } });
    await connected();
    await waitFor(() => expect(client.state.rpc).toHaveBeenCalledTimes(1));
    await pass(100);
    expect(client.state.channelNames.some(name => name.startsWith('app-sync-'))).toBe(false);
    expect(loadTicket()?.ticket).toBe('ticket-1');
  });

  it('本机凭证不带团队（较早签发的）：向云端补取一次，团队由云端按成员所属决定；只补取这一次', async () => {
    const client = await connect({ ticket: 'without-key', teamId: '', issued: { data: { ok: true, ticket: 'ticket-2', expiresAt: new Date(NOW + 86400000).toISOString(), syncKey: '' }, error: null } });
    await connected();
    await waitFor(() => expect(client.state.rpc).toHaveBeenCalledTimes(1));
    expect(client.state.rpc.mock.calls).toEqual([['app_issue_ticket', { p_member_id: 'me', p_team_id: '' }]]);
    await pass(3500); // 之后不会再反复补取
    expect(client.state.rpc).toHaveBeenCalledTimes(1);
    expect(client.state.channelNames.some(name => name.startsWith('app-sync-'))).toBe(false);
  });

  it('补取到带团队和通知通道密钥的凭证：更新本机凭证并加入通知通道', async () => {
    const client = await connect({ ticket: 'without-key', teamId: '', issued: { data: { ok: true, ticket: 'ticket-2', expiresAt: new Date(NOW + 86400000).toISOString(), syncKey: 'teamkey0000000000' }, error: null } });
    await waitFor(() => expect(client.state.channelNames).toContain('app-sync-teamkey0000000000'));
    expect(loadTicket()).toMatchObject({ ticket: 'ticket-2', syncKey: 'teamkey0000000000' });
  });

  it('没有登录（本机没有通行凭证）：不加入通知通道，也不向云端补取', async () => {
    const client = await connect({ ticket: 'none' });
    await connected();
    await pass(3500); // 等一次定时检查
    expect(client.state.channelNames.some(name => name.startsWith('app-sync-'))).toBe(false);
    expect(client.state.rpc).not.toHaveBeenCalled();
  });
});

describe('收到通知之后', () => {
  it.each(['INSERT', 'UPDATE', 'UPSERT'])('%s：按编号从云端读取这一条最新的数据，合并进本地状态', async (eventType) => {
    const client = await connect();
    client.state.rows.tasks = [taskRow('t9', '同事新建的任务')];
    notify(client, 'tasks', eventType, 't9');
    expect(rowReads(client)).toHaveLength(0); // 先等 500 毫秒，把同一条数据的多次通知合并成一次读取
    await pass(PING_FETCH_COALESCE_MS);
    expect(rowReads(client)).toEqual([{ table: 'tasks', filters: [['id', 't9']] }]);
    expect(titleOf('t9')).toBe('同事新建的任务');
    // 列名换成驼峰写法后合并进来
    expect((latest?.tasks ?? []).find(task => task.id === 't9')?.dueDate).toBe('2026-12-20');
  });

  it('UPDATE：本地已有的数据换成云端最新的一条', async () => {
    const client = await connect({ localTasks: [localTask('t1', '旧的标题')] });
    expect(titleOf('t1')).toBe('旧的标题');
    client.state.rows.tasks = [taskRow('t1', '新的标题')];
    notify(client, 'tasks', 'UPDATE', 't1');
    await pass(PING_FETCH_COALESCE_MS);
    expect(titleOf('t1')).toBe('新的标题');
  });

  it('DELETE：直接从本地状态里移除这一条，不去云端读取', async () => {
    const client = await connect({ localTasks: [localTask('t1', '要删除的任务'), localTask('t2', '保留的任务')] });
    notify(client, 'tasks', 'DELETE', 't1');
    expect(taskIds()).toEqual(['t2']); // 立即移除，不等待
    await pass(PING_FETCH_COALESCE_MS);
    expect(taskIds()).toEqual(['t2']);
    expect(rowReads(client)).toHaveLength(0);
  });

  it('按编号读取时云端已经没有这一条（说明已被删除）：按删除处理', async () => {
    const client = await connect({ localTasks: [localTask('t1', '已被同事删除的任务'), localTask('t2', '保留的任务')] });
    client.state.rows.tasks = [];
    notify(client, 'tasks', 'UPDATE', 't1');
    await pass(PING_FETCH_COALESCE_MS);
    expect(taskIds()).toEqual(['t2']);
  });

  it('读取没有成功（网络出错）：不改动本地的数据，等下一次兜底刷新', async () => {
    const client = await connect({ localTasks: [localTask('t1', '保留在本地的任务')] });
    client.state.readErrors.tasks = new Error('网络出错');
    notify(client, 'tasks', 'UPDATE', 't1');
    await pass(PING_FETCH_COALESCE_MS);
    expect(rowReads(client)).toHaveLength(1); // 确实去读取了
    expect(taskIds()).toEqual(['t1']);
  });

  it('自己 2 秒内刚写过的数据：忽略同一类的通知，不去云端读取，也不改动本地状态', async () => {
    const client = await connect({ localTasks: [localTask('t1', '本机的修改')] });
    act(() => { actions?.dispatch({ type: 'UPDATE_TASK', payload: { id: 't1', updates: { title: '刚在本机改的标题' } } }); });
    expect(titleOf('t1')).toBe('刚在本机改的标题');
    client.state.rows.tasks = [taskRow('t1', '别的设备上的旧标题', '2026-12-11T12:00:05.000Z')];
    notify(client, 'tasks', 'UPDATE', 't1');
    notify(client, 'tasks', 'UPSERT', 't1'); // 新增或更新都可能：只要自己 2 秒内新增或更新过，就不处理
    await pass(PING_FETCH_COALESCE_MS + 100);
    expect(rowReads(client)).toHaveLength(0);
    expect(titleOf('t1')).toBe('刚在本机改的标题');
  });

  it('自己 2 秒内新增过这张表的数据：同样忽略这张表的新增通知', async () => {
    const client = await connect();
    act(() => { actions?.dispatch({ type: 'ADD_TASK', payload: localTask('t-new', '刚在本机新建的任务') }); });
    client.state.rows.tasks = [taskRow('t-other', '同事新建的任务', '2026-12-11T12:00:05.000Z')];
    notify(client, 'tasks', 'INSERT', 't-other');
    notify(client, 'tasks', 'UPSERT', 't-other');
    await pass(PING_FETCH_COALESCE_MS + 100);
    expect(rowReads(client)).toHaveLength(0);
  });

  it('过了 2 秒之后，同一张表的通知照常处理', async () => {
    const client = await connect({ localTasks: [localTask('t1', '本机的修改')] });
    act(() => { actions?.dispatch({ type: 'UPDATE_TASK', payload: { id: 't1', updates: { title: '刚在本机改的标题' } } }); });
    await pass(2000);
    client.state.rows.tasks = [taskRow('t1', '同事后来的修改', '2026-12-11T12:00:05.000Z')];
    notify(client, 'tasks', 'UPDATE', 't1');
    await pass(PING_FETCH_COALESCE_MS);
    expect(rowReads(client)).toHaveLength(1);
    expect(titleOf('t1')).toBe('同事后来的修改');
  });

  it('同一张表同一条数据在 500 毫秒内只读取一次；过了 500 毫秒再次收到通知时再读取一次', async () => {
    const client = await connect();
    client.state.rows.tasks = [taskRow('t1', '最新的一条')];
    notify(client, 'tasks', 'INSERT', 't1');
    await pass(200);
    notify(client, 'tasks', 'UPDATE', 't1');
    await pass(200);
    notify(client, 'tasks', 'UPSERT', 't1');
    expect(rowReads(client)).toHaveLength(0);
    await pass(100); // 第一次通知之后 500 毫秒
    expect(rowReads(client)).toHaveLength(1);
    await pass(1000);
    expect(rowReads(client)).toHaveLength(1); // 没有新的通知，不再读取
    notify(client, 'tasks', 'UPDATE', 't1');
    await pass(PING_FETCH_COALESCE_MS);
    expect(rowReads(client)).toHaveLength(2);
  });

  it('不同的数据各读取一次；一条数据等着读取时又收到删除通知，改为直接移除', async () => {
    const client = await connect({ localTasks: [localTask('t1', '等着读取时被删除'), localTask('t2', '保留')] });
    client.state.rows.tasks = [taskRow('t3', '新来的')];
    notify(client, 'tasks', 'UPDATE', 't1');
    notify(client, 'tasks', 'DELETE', 't1');
    notify(client, 'tasks', 'INSERT', 't3');
    expect(taskIds()).toEqual(['t2']); // 删除立即生效
    await pass(PING_FETCH_COALESCE_MS);
    expect(rowReads(client)).toEqual([{ table: 'tasks', filters: [['id', 't3']] }]);
    expect(taskIds()).toEqual(['t2', 't3']);
  });

  it('不合法的通知忽略', async () => {
    const client = await connect();
    for (const message of [null, 'tasks', {}, { payload: null }, { payload: { table: 'tasks', eventType: 'UPSERT', id: '' } }, { payload: { table: 'Tasks', eventType: 'UPSERT', id: 't1' } }]) {
      client.state.broadcastHandlers.forEach(handler => handler(message));
    }
    await pass(PING_FETCH_COALESCE_MS + 100);
    expect(rowReads(client)).toHaveLength(0);
  });
});

describe('通知特别多的时候', () => {
  /** 让云端有 40 条任务，并让本地已经有其中一条 */
  function stock(client: FakeClient, count: number) {
    client.state.rows.tasks = Array.from({ length: count }, (_, i) => taskRow(`t${i}`, `任务 ${i}`));
  }

  it(`2 秒内不超过 ${PING_BURST_LIMIT} 条：仍然按编号逐条读取`, async () => {
    const client = await connect();
    stock(client, PING_BURST_LIMIT);
    for (let i = 0; i < PING_BURST_LIMIT; i++) notify(client, 'tasks', 'INSERT', `t${i}`);
    await pass(PING_FETCH_COALESCE_MS + 100);
    expect(rowReads(client)).toHaveLength(PING_BURST_LIMIT);
    expect(tableReads(client)).toHaveLength(0);
  });

  it(`2 秒内超过 ${PING_BURST_LIMIT} 条：改为一次兜底刷新（整表读取），不按编号逐条读取`, async () => {
    const client = await connect();
    stock(client, PING_BURST_LIMIT + 1);
    for (let i = 0; i < PING_BURST_LIMIT + 1; i++) notify(client, 'tasks', 'INSERT', `t${i}`);
    await pass(PING_FETCH_COALESCE_MS + 100);
    expect(rowReads(client)).toHaveLength(0);
    // 兜底刷新把各张表整个读取了一遍（tasks 在其中）
    expect(tableReads(client).filter(read => read.table === 'tasks')).toHaveLength(1);
    // 兜底刷新的数据合并进了本地状态
    expect(taskIds()).toHaveLength(PING_BURST_LIMIT + 1);
  });

  it('改为兜底刷新之后的一段时间里，新来的通知不再逐条读取；这段时间过去之后再整体刷新一次', async () => {
    const client = await connect();
    stock(client, PING_BURST_LIMIT + 1);
    for (let i = 0; i < PING_BURST_LIMIT + 1; i++) notify(client, 'tasks', 'INSERT', `t${i}`);
    await pass(PING_FETCH_COALESCE_MS + 100);
    const refreshes = () => tableReads(client).filter(read => read.table === 'tasks').length;
    expect(refreshes()).toBe(1);
    notify(client, 'tasks', 'UPDATE', 't0');
    await pass(PING_FETCH_COALESCE_MS + 100);
    expect(refreshes()).toBe(1); // 这段时间里不刷新
    expect(rowReads(client)).toHaveLength(0);
    await pass(PING_BURST_COOLDOWN_MS);
    expect(refreshes()).toBe(2); // 这段时间过去之后，因为期间又来了通知，再刷新一次
    expect(rowReads(client)).toHaveLength(0);
  });

  it('这段时间里没有新的通知：不再刷新', async () => {
    const client = await connect();
    stock(client, PING_BURST_LIMIT + 1);
    for (let i = 0; i < PING_BURST_LIMIT + 1; i++) notify(client, 'tasks', 'INSERT', `t${i}`);
    await pass(PING_BURST_COOLDOWN_MS + PING_FETCH_COALESCE_MS + 200);
    expect(tableReads(client).filter(read => read.table === 'tasks')).toHaveLength(1);
  });

  it('改为兜底刷新时恰好有一次整体刷新还没有做完：等它做完之后，上面那段时间过去时再整体刷新一次', async () => {
    const client = await connect();
    stock(client, PING_BURST_LIMIT + 1);
    const refreshes = () => tableReads(client).filter(read => read.table === 'tasks').length;
    // 让一次整体刷新停在半路（比如页面刚回到前台时的那一次）
    let release: () => void = () => {};
    client.state.gate = new Promise<void>(resolve => { release = resolve; });
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(refreshes()).toBe(1));
    for (let i = 0; i < PING_BURST_LIMIT + 1; i++) notify(client, 'tasks', 'INSERT', `t${i}`);
    release(); // 那一次整体刷新做完
    client.state.gate = null;
    await pass(50);
    expect(refreshes()).toBe(1);
    expect(rowReads(client)).toHaveLength(0);
    await pass(PING_BURST_COOLDOWN_MS);
    expect(refreshes()).toBe(2);
    expect(rowReads(client)).toHaveLength(0);
  });

  it('页面从后台回到前台时会整体刷新一次（原有的做法，用来补上后台期间可能漏掉的变化）', async () => {
    const client = await connect();
    const refreshes = () => tableReads(client).filter(read => read.table === 'tasks').length;
    expect(refreshes()).toBe(0);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await pass(50);
    expect(refreshes()).toBe(1);
  });
});

describe('停止监听与恢复监听', () => {
  const syncChannel = (client: FakeClient) => `app-sync-${KEY}`;

  it('退出登录（本机的通行凭证被清除）：停止监听、离开通知通道，之后的通知不再处理', async () => {
    const client = await connect({ localTasks: [localTask('t1', '保留的任务')] });
    clearTicket();
    await pass(3100); // 最多 3 秒发现凭证已被清除
    expect(client.state.unsubscribed).toContain(syncChannel(client));
    client.state.rows.tasks = [];
    notify(client, 'tasks', 'DELETE', 't1');
    await pass(PING_FETCH_COALESCE_MS + 100);
    expect(taskIds()).toEqual(['t1']);
  });

  it('退出登录之后重新登录（新的凭证带有团队密钥）：自动恢复监听', async () => {
    const client = await connect();
    clearTicket();
    await pass(3100);
    expect(client.state.unsubscribed).toContain(syncChannel(client));
    saveTicket({ ticket: 'ticket-2', expiresAt: NOW + 3600 * 1000 + 4000, memberId: 'me', teamId: 't1', syncKey: KEY });
    await pass(3100);
    expect(client.state.channelNames.filter(name => name === syncChannel(client))).toHaveLength(2);
    client.state.rows.tasks = [taskRow('t9', '重新登录之后同事保存的任务')];
    notify(client, 'tasks', 'INSERT', 't9');
    await pass(PING_FETCH_COALESCE_MS);
    expect(titleOf('t9')).toBe('重新登录之后同事保存的任务');
  });

  it('断开连接：停止监听并离开通知通道', async () => {
    const client = await connect();
    act(() => { actions?.disconnectSupabase(); });
    expect(client.state.unsubscribed).toContain(syncChannel(client));
  });

  it('状态仓库卸载时：停止监听并离开通知通道', async () => {
    const client = await connect();
    cleanup();
    expect(client.state.unsubscribed).toContain(syncChannel(client));
  });
});
