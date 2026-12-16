/** 团队共同记忆上云：哪些数据上传、怎样合并、启动时怎样同步 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { TEAM_DATA_LOCAL_KEY, teamSharedAgents, mergeAgents, dataForCloud, dataForLocal, syncTeamData, pushTeamData, fetchTeamData, mergeLoop, getTeamSyncFailed, TEAM_DATA_KINDS } from './teamCloud';

const mocks = vi.hoisted(() => ({ rows: {} as Record<string, { data: unknown } | undefined>, calls: [] as Array<{ table: string; op: string; kind?: string; team?: string }>, client: null as unknown }));
vi.mock('@/supabase/client', () => ({ getSupabaseClient: () => mocks.client }));
vi.mock('@/lib/appTicket', () => ({ loadTicket: () => ({ ticket: 't', expiresAt: Date.now() + 86400000, memberId: 'm1', teamId: 'team1' }) }));

/** 模拟的云端客户端：只支持这张表的查询和保存 */
function fakeClient(failRead = false) {
  mocks.client = {
    from(table: string) {
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (_k: string, v: string) => { (q._kinds as string[]).push(v); return q; },
        _kinds: [],
        maybeSingle: async () => {
          mocks.calls.push({ table, op: 'select', kind: (q._kinds as string[])[1] });
          if (failRead) return { data: null, error: new Error('没有这张表') };
          const kind = (q._kinds as string[])[1];
          return { data: mocks.rows[kind] ?? null, error: null };
        },
        upsert: async (row: { kind: string; team_id: string; data: unknown }) => {
          mocks.calls.push({ table, op: 'upsert', kind: row.kind, team: row.team_id });
          mocks.rows[row.kind] = { data: row.data };
          return { error: null };
        },
      };
      q._kinds = [];
      return q;
    },
  };
}

const agent = (id: string, tier: 'team' | 'module' | 'personal') => ({ id, tier, name: id, role: '', tuning: { persona: '', style: '简洁要点', proactivity: '仅提醒' }, createdAt: '' }) as never;

beforeEach(() => { localStorage.clear(); mocks.rows = {}; mocks.calls = []; setMaster(true); setFeature('teamMemory', false); });

describe('哪些数据属于团队', () => {
  it('Agent 里只有团队层级和模块层级上传，个人层级留在本机', () => {
    const list = [agent('a-team', 'team'), agent('a-mod', 'module'), agent('a-me', 'personal')] as never[];
    expect(teamSharedAgents(list).map(a => a.id)).toEqual(['a-team', 'a-mod']);
    expect((dataForCloud('agents', list) as { id: string }[]).map(a => a.id)).toEqual(['a-team', 'a-mod']);
    expect(dataForCloud('principles', [{ id: 'p1' }])).toEqual([{ id: 'p1' }]);
  });
  it('从云端写回本机时，个人 Agent 保留本机的', () => {
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.agents, JSON.stringify([agent('a-me', 'personal')]));
    const merged = mergeAgents([agent('a-team', 'team'), agent('a-old-me', 'personal')], [agent('a-me', 'personal')]) as { id: string }[];
    expect(merged.map(a => a.id).sort()).toEqual(['a-me', 'a-team']);
    expect(dataForLocal('loop', { g1: {} })).toEqual({ g1: {} });
  });
});

describe('开关关闭时（默认）', () => {
  it('不读取、不上传：与原来完全相同', async () => {
    fakeClient();
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify([{ id: 'p1', title: '原则', desc: '' }]));
    expect(await syncTeamData()).toBeNull();
    expect(await fetchTeamData('principles')).toEqual({ status: 'error' });
    expect(await pushTeamData('principles', [])).toBe(false);
    expect(mocks.calls).toEqual([]);
  });
});

describe('开关打开后', () => {
  beforeEach(() => setFeature('teamMemory', true));

  it('云端有记录：以云端为准更新本机，不上传', async () => {
    fakeClient();
    mocks.rows.principles = { data: [{ id: 'cloud', title: '云端原则', desc: '' }] };
    mocks.rows.agents = { data: [agent('a-team', 'team')] };
    mocks.rows.loop = { data: { g1: { stage: 'track' } } };
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify([{ id: 'local', title: '', desc: '' }]));
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.agents, JSON.stringify([agent('a-me', 'personal')]));
    const result = await syncTeamData();
    expect(result?.updated.sort()).toEqual([...TEAM_DATA_KINDS].sort());
    expect(result?.uploaded).toEqual([]);
    expect(JSON.parse(localStorage.getItem(TEAM_DATA_LOCAL_KEY.principles) || '[]')[0].id).toBe('cloud');
    // 个人 Agent 保留
    expect(JSON.parse(localStorage.getItem(TEAM_DATA_LOCAL_KEY.agents) || '[]').map((a: { id: string }) => a.id).sort()).toEqual(['a-me', 'a-team']);
    expect(mocks.calls.filter(c => c.op === 'upsert')).toEqual([]);
  });
  it('云端还没有记录：把本机的数据上传（迁移）；可重复执行', async () => {
    fakeClient();
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify([{ id: 'p1', title: '原则', desc: '' }]));
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.agents, JSON.stringify([agent('a-team', 'team'), agent('a-me', 'personal')]));
    const first = await syncTeamData();
    expect(first?.uploaded.sort()).toEqual(['agents', 'principles']);
    expect(mocks.rows.principles?.data).toEqual([{ id: 'p1', title: '原则', desc: '' }]);
    // 个人 Agent 没有上传
    expect((mocks.rows.agents?.data as { id: string }[]).map(a => a.id)).toEqual(['a-team']);
    mocks.calls = [];
    const second = await syncTeamData();
    // 第二次：云端已经有记录，不再上传
    expect(second?.uploaded).toEqual([]);
    expect(mocks.calls.filter(c => c.op === 'upsert')).toEqual([]);
  });
  it('云端读取失败（例如还没有建表）：不动本机数据，也不报错', async () => {
    fakeClient(true);
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify([{ id: 'p1', title: '原则', desc: '' }]));
    const result = await syncTeamData();
    expect(result?.updated).toEqual([]);
    expect(JSON.parse(localStorage.getItem(TEAM_DATA_LOCAL_KEY.principles) || '[]')[0].id).toBe('p1');
    // 读取失败时不上传：避免用本机的旧数据覆盖云端
    expect(mocks.calls.filter(c => c.op === 'upsert')).toEqual([]);
  });
  it('本机现在保存的是另一个团队的数据时：不把它上传到当前团队', async () => {
    fakeClient();
    localStorage.setItem('tbh-team-data-owner', JSON.stringify('team-other'));
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify([{ id: 'p-other', title: '另一个团队的原则', desc: '' }]));
    const result = await syncTeamData();
    expect(result?.uploaded).toEqual([]);
    expect(mocks.calls.filter(c => c.op === 'upsert')).toEqual([]);
  });
  it('用云端的数据覆盖本机之前，先把本机原来的内容另存一份', async () => {
    fakeClient();
    mocks.rows.principles = { data: [{ id: 'cloud', title: '云端原则', desc: '' }] };
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify([{ id: 'local', title: '本机原则', desc: '' }]));
    await syncTeamData();
    expect(JSON.parse(localStorage.getItem('tbh-team-data-local-backup:principles') || '[]')[0].id).toBe('local');
    expect(JSON.parse(localStorage.getItem('tbh-team-data-owner') || '""')).toBe('team1');
  });
  it('业务闭环按目标合并：每个目标保留最近改动的那一份，不整份覆盖', async () => {
    fakeClient();
    mocks.rows.loop = { data: { g1: { stage: 'track', history: [{ at: '2026-12-20T00:00:00Z' }] }, g2: { stage: 'plan', history: [{ at: '2026-12-01T00:00:00Z' }] } } };
    const local = { g2: { stage: 'improve', history: [{ at: '2026-12-15T00:00:00Z' }] }, g3: { stage: 'plan', history: [] } };
    const merged = mergeLoop(mocks.rows.loop.data, local) as Record<string, { stage: string }>;
    expect(Object.keys(merged).sort()).toEqual(['g1', 'g2', 'g3']);
    expect(merged.g1.stage).toBe('track'); // 云端更新的
    expect(merged.g2.stage).toBe('improve'); // 本机更新的
    expect(merged.g3.stage).toBe('plan'); // 只在本机有的
    // 保存业务闭环时：先取云端的一份合并再上传，不会丢掉别的成员对其他目标的修改
    expect(await pushTeamData('loop', local)).toBe(true);
    expect(Object.keys((mocks.rows.loop?.data as object) || {}).sort()).toEqual(['g1', 'g2', 'g3']);
    expect(getTeamSyncFailed()).toBe(false);
  });
  it('保存到云端失败时，界面可以读到「还没有同步到团队」的状态', async () => {
    fakeClient();
    mocks.client = { from: () => ({ upsert: async () => ({ error: new Error('没有这张表') }) }) };
    expect(await pushTeamData('principles', [])).toBe(false);
    expect(getTeamSyncFailed()).toBe(true);
  });
});
