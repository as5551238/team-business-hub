/** 团队共同记忆上云：哪些数据上传、怎样合并、启动时怎样同步 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { decideSync, resetCloudSeenForTest, TEAM_DATA_LOCAL_KEY, teamSharedAgents, mergeAgents, dataForCloud, dataForLocal, syncTeamData, pushTeamData, fetchTeamData, mergeLoop, getTeamSyncFailed, TEAM_DATA_KINDS, hasOwnContent, markLocalSaved, hasUnsyncedChange, listLocalBackups, restorableKinds, restoreLocalBackup } from './teamCloud';
import { saveLoopStore } from './loop';
import { DEFAULT_PRINCIPLES, defaultTuning, savePrinciples, saveAgents, ensureDefaultAgents, updateAgentTuning, loadAgents, type AgentDef } from './agents';

const mocks = vi.hoisted(() => ({ rows: {} as Record<string, { data: unknown; updated_at?: string } | undefined>, calls: [] as Array<{ table: string; op: string; kind?: string; team?: string }>, client: null as unknown, teamId: 'team1' }));
vi.mock('@/supabase/client', () => ({ getSupabaseClient: () => mocks.client }));
vi.mock('@/lib/appTicket', () => ({ loadTicket: () => ({ ticket: 't', expiresAt: Date.now() + 86400000, memberId: 'm1', teamId: mocks.teamId }) }));

/** 模拟的云端客户端：只支持这张表的查询和保存 */
/** failUpsert：true 表示网络等原因失败；传错误码（例如 '42501'）表示云端拒绝（没有权限） */
function fakeClient(failRead = false, failUpsert: boolean | string = false) {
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
          if (failUpsert === true) return { error: new Error('断网') };
          if (typeof failUpsert === 'string') return { error: { code: failUpsert, message: '没有权限', status: 403 } };
          mocks.rows[row.kind] = { data: row.data, updated_at: (row as { updated_at?: string }).updated_at };
          return { error: null };
        },
      };
      q._kinds = [];
      return q;
    },
  };
}

const agent = (id: string, tier: 'team' | 'module' | 'personal') => ({ id, tier, name: id, role: '', tuning: { persona: '', style: '简洁要点', proactivity: '仅提醒' }, createdAt: '' }) as never;

beforeEach(() => { localStorage.clear(); mocks.rows = {}; mocks.calls = []; mocks.teamId = 'team1'; resetCloudSeenForTest(); setMaster(true); setFeature('teamMemory', false); });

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
    expect(JSON.parse(listLocalBackups('principles')[0].raw)[0].id).toBe('local');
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
    // 保存业务闭环时：先取云端的一份合并再上传，不会丢掉别的成员对其他目标的修改（保存前已经读取过云端）
    expect((await fetchTeamData('loop')).status).toBe('ok');
    expect(await pushTeamData('loop', local)).toBe(true);
    expect(Object.keys((mocks.rows.loop?.data as object) || {}).sort()).toEqual(['g1', 'g2', 'g3']);
    expect(getTeamSyncFailed()).toBe(false);
  });
  it('保存到云端失败时，界面可以读到「还没有同步到团队」的状态', async () => {
    fakeClient();
    mocks.client = { from: () => ({ upsert: async () => ({ error: new Error('没有这张表') }) }) };
    expect(await pushTeamData('principles', [{ id: 'p1', title: '原则', desc: '' }])).toBe(false);
    expect(getTeamSyncFailed()).toBe(true);
    // 记下「本机有改动还没有同步上去」，下次同步时不会用云端的旧内容覆盖它
    expect(hasUnsyncedChange('principles')).toBe(true);
  });
});

describe('自定义设置变回默认的修复（2026-12-19）', () => {
  const own = (title: string) => [{ id: 'p-own', title, desc: '' }];
  const local = (kind: 'principles' | 'agents' | 'loop') => JSON.parse(localStorage.getItem(TEAM_DATA_LOCAL_KEY[kind]) || 'null');
  const defaultTeamAgent = () => ({ id: 'a-default', tier: 'team', name: '团队中枢 Agent', role: '团队', tuning: defaultTuning(), createdAt: '' }) as unknown as AgentDef;
  const defaultModuleAgent = () => ({ id: 'a-mod-default', tier: 'module', name: '供应商管理 Agent', role: '业务模块', goalId: 'g1', tuning: defaultTuning(), createdAt: '' }) as unknown as AgentDef;
  const upserts = () => mocks.calls.filter(c => c.op === 'upsert');
  /** 保存函数里的上传是异步的：等它完成再断言 */
  const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));
  beforeEach(() => setFeature('teamMemory', true));

  it('哪些内容算「自己的内容」：自动生成的默认 Agent、默认原则、空记录都不算', () => {
    expect(hasOwnContent('agents', [defaultTeamAgent(), defaultModuleAgent(), agent('a-me', 'personal')])).toBe(false);
    expect(hasOwnContent('agents', [defaultTeamAgent(), agent('a-team', 'team')])).toBe(true);
    // 改过名称、配置或角色的 Agent 算自己的内容
    expect(hasOwnContent('agents', [{ ...defaultModuleAgent(), name: '供应商专员' }])).toBe(true);
    expect(hasOwnContent('agents', [{ ...defaultTeamAgent(), tuning: { ...defaultTuning(), persona: '严谨的顾问' } }])).toBe(true);
    // 带有「自动生成」标记、只改了名称的 Agent，也算自己的内容
    expect(hasOwnContent('agents', [{ ...defaultTeamAgent(), generated: true }])).toBe(false);
    expect(hasOwnContent('agents', [{ ...defaultTeamAgent(), generated: true, name: '改名后的团队伙伴' }])).toBe(true);
    expect(hasOwnContent('principles', DEFAULT_PRINCIPLES)).toBe(false);
    expect(hasOwnContent('principles', own('自定义原则'))).toBe(true);
    expect(hasOwnContent('principles', [])).toBe(false);
    expect(hasOwnContent('loop', {})).toBe(false);
    expect(hasOwnContent('loop', { g1: { stage: 'plan' } })).toBe(true);
  });

  it('只有自动生成的默认内容的设备：不上传（否则会顶掉别的设备自定义过的内容）', async () => {
    fakeClient();
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.agents, JSON.stringify([defaultTeamAgent(), agent('a-me', 'personal')]));
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(DEFAULT_PRINCIPLES));
    expect(await syncTeamData()).toEqual({ updated: [], uploaded: [], skipped: [] });
    expect(upserts()).toEqual([]);
    expect(await pushTeamData('agents', [defaultTeamAgent()])).toBe(false);
    expect(await pushTeamData('principles', DEFAULT_PRINCIPLES)).toBe(false);
    expect(upserts()).toEqual([]);
  });

  it('云端只有默认内容（以前被别的设备存进去的）：不覆盖本机自定义过的内容，改为把本机的内容上传', async () => {
    fakeClient();
    mocks.rows.agents = { data: [defaultTeamAgent()], updated_at: '2026-12-19T02:00:00Z' };
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.agents, JSON.stringify([agent('a-team', 'team'), agent('a-me', 'personal')]));
    const result = await syncTeamData();
    expect(result?.updated).toEqual([]);
    expect(result?.uploaded).toEqual(['agents']);
    expect((mocks.rows.agents?.data as { id: string }[]).map(a => a.id)).toEqual(['a-team']);
    expect(local('agents').map((a: { id: string }) => a.id)).toEqual(['a-team', 'a-me']);
  });

  it('本机的保存时间比云端的更新时间晚：保留本机，并把本机的内容上传（不再被云端的旧内容覆盖）', async () => {
    fakeClient();
    mocks.rows.principles = { data: [{ id: 'cloud', title: '云端的原则', desc: '' }], updated_at: '2026-12-18T02:00:00Z' };
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(own('本机新改的原则')));
    markLocalSaved('principles', Date.parse('2026-12-19T02:00:00Z'));
    const result = await syncTeamData();
    expect(result?.updated).toEqual([]);
    expect(result?.uploaded).toEqual(['principles']);
    expect(local('principles')[0].title).toBe('本机新改的原则');
    expect((mocks.rows.principles?.data as { title: string }[])[0].title).toBe('本机新改的原则');
  });

  it('本机有改动还没有同步上去（例如当时断网）：即使保存时间更早，也保留本机并上传', async () => {
    fakeClient();
    mocks.rows.principles = { data: [{ id: 'cloud', title: '云端的原则', desc: '' }], updated_at: '2026-12-19T05:00:00Z' };
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(own('本机没同步上去的原则')));
    localStorage.setItem('tbh-team-data-local-unsynced:team1:principles', 'true');
    markLocalSaved('principles', Date.parse('2026-12-18T02:00:00Z'));
    expect((await syncTeamData())?.uploaded).toEqual(['principles']);
    expect(local('principles')[0].title).toBe('本机没同步上去的原则');
    // 上传成功后不再是「还没有同步上去」
    expect(hasUnsyncedChange('principles')).toBe(false);
  });

  it('本机只有默认内容、保存时间比云端晚：仍以云端为准（新设备要能看到别人自定义过的内容）', async () => {
    fakeClient();
    mocks.rows.agents = { data: [agent('a-team', 'team')], updated_at: '2026-12-18T02:00:00Z' };
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.agents, JSON.stringify([defaultTeamAgent()]));
    markLocalSaved('agents', Date.parse('2026-12-19T09:00:00Z'));
    expect((await syncTeamData())?.updated).toEqual(['agents']);
    expect(local('agents').map((a: { id: string }) => a.id)).toEqual(['a-team']);
  });

  it('云端是空记录（管理员明确保存的默认内容）、并且比本机新：以云端为准，本机恢复为空（显示的是默认原则）', async () => {
    fakeClient();
    mocks.rows.principles = { data: [], updated_at: '2026-12-19T02:00:00Z' };
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(own('以前自定义的原则')));
    expect((await syncTeamData())?.updated).toEqual(['principles']);
    expect(local('principles')).toEqual([]);
    // 覆盖之前的内容仍然留着，可以恢复
    expect(listLocalBackups('principles')[0].raw).toContain('以前自定义的原则');
  });

  it('云端的空记录比本机的修改早：保留本机的内容并上传，不会被清空', async () => {
    fakeClient();
    mocks.rows.principles = { data: [], updated_at: '2026-12-18T02:00:00Z' };
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(own('本机新改的原则')));
    markLocalSaved('principles', Date.parse('2026-12-19T02:00:00Z'));
    expect((await syncTeamData())?.uploaded).toEqual(['principles']);
    expect(local('principles')[0].title).toBe('本机新改的原则');
  });

  it('管理员明确把原则改回默认并保存：上传一份空记录，其他设备随之恢复默认；应用自动生成的默认内容仍然不上传', async () => {
    fakeClient();
    await fetchTeamData('principles');
    expect(await pushTeamData('principles', DEFAULT_PRINCIPLES, { explicit: true })).toBe(true);
    expect(mocks.rows.principles?.data).toEqual([]);
    expect(await pushTeamData('principles', DEFAULT_PRINCIPLES)).toBe(false);
    expect(upserts()).toHaveLength(1);
  });

  it('切换团队后：不把上一个团队留在本机的内容上传到当前团队', async () => {
    fakeClient();
    // 本机的数据属于另一个团队，在那里改过，而且还有没同步上去的改动
    localStorage.setItem('tbh-team-data-owner', JSON.stringify('teamA'));
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(own('另一个团队的原则')));
    localStorage.setItem('tbh-team-data-local-saved:teamA:principles', String(Date.parse('2026-12-19T08:00:00Z')));
    localStorage.setItem('tbh-team-data-local-unsynced:teamA:principles', 'true');
    mocks.rows.principles = { data: [{ id: 'b', title: '当前团队的原则', desc: '' }], updated_at: '2026-12-18T02:00:00Z' };
    expect((await syncTeamData())?.uploaded).toEqual([]);
    expect(local('principles')[0].title).toBe('当前团队的原则');
    expect((mocks.rows.principles?.data as { title: string }[])[0].title).toBe('当前团队的原则');
  });

  it('用云端的内容更新本机之后，再次同步不会把同样的内容再上传一遍', async () => {
    fakeClient();
    mocks.rows.principles = { data: [{ id: 'cloud', title: '云端的原则', desc: '' }], updated_at: '2026-12-19T02:00:00Z' };
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(own('本机原来的原则')));
    await syncTeamData();
    mocks.calls = [];
    await syncTeamData();
    expect(upserts()).toEqual([]);
  });

  it('备份太大时不保存（本机存储空间有限）', async () => {
    fakeClient();
    mocks.rows.principles = { data: [{ id: 'cloud', title: '云端的原则', desc: '' }] };
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify([{ id: 'big', title: '大'.repeat(300000), desc: '' }]));
    await syncTeamData();
    expect(listLocalBackups('principles')).toEqual([]);
  });

  it('被云端覆盖之前的内容会保留最近几份（不会被下一次同步冲掉），并且可以恢复', async () => {
    fakeClient();
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(own('管理员自定义的原则')));
    mocks.rows.principles = { data: [{ id: 'cloud-1', title: '云端第一版', desc: '' }], updated_at: '2026-12-18T02:00:00Z' };
    await syncTeamData();
    // 管理员改了之后又被另一台设备的旧内容覆盖
    mocks.rows.principles = { data: [{ id: 'cloud-2', title: '云端第二版', desc: '' }], updated_at: '2026-12-19T02:00:00Z' };
    await syncTeamData();
    expect(local('principles')[0].id).toBe('cloud-2');
    expect(listLocalBackups('principles').map(b => JSON.parse(b.raw)[0].id).sort()).toEqual(['cloud-1', 'p-own']);
    expect(restorableKinds()).toEqual(['principles']);
    // 恢复：最近一份与现在不同的内容
    expect(restoreLocalBackup('principles')).toBe(true);
    expect(local('principles')[0].id).toBe('cloud-1');
    expect(restoreLocalBackup('principles')).toBe(true);
    expect(local('principles')[0].title).toBe('管理员自定义的原则');
    // 恢复后本机的时间更新，云端也跟着更新
    expect(mocks.rows.principles?.data).toEqual(own('管理员自定义的原则'));
    expect(restorableKinds()).toEqual(['principles']);
    // 没有可恢复的内容时
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.loop, '{}');
    expect(restoreLocalBackup('loop')).toBe(false);
  });

  it('较早版本留下的一份备份（键名不带时间）同样可以读取和恢复', () => {
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(own('现在的原则')));
    localStorage.setItem('tbh-team-data-local-backup:principles', JSON.stringify(own('被覆盖的原则')));
    expect(listLocalBackups('principles').map(b => b.at)).toEqual([0]);
    expect(restoreLocalBackup('principles')).toBe(true);
    expect(local('principles')[0].title).toBe('被覆盖的原则');
  });

  it('切换到的团队在云端还没有记录：清掉本机里上一个团队的内容（个人 Agent 保留），归属改为当前团队', async () => {
    fakeClient();
    localStorage.setItem('tbh-team-data-owner', JSON.stringify('teamA'));
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(own('另一个团队的原则')));
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.agents, JSON.stringify([agent('a-other-team', 'team'), agent('a-me', 'personal')]));
    const result = await syncTeamData();
    expect(result?.uploaded).toEqual([]);
    expect(upserts()).toEqual([]);
    expect(local('principles')).toEqual([]);
    expect(local('agents').map((a: { id: string }) => a.id)).toEqual(['a-me']);
    expect(JSON.parse(localStorage.getItem('tbh-team-data-owner') || '""')).toBe('team1');
  });

  it('本机的数据属于另一个团队时，直接保存也不会上传到当前团队', async () => {
    fakeClient();
    localStorage.setItem('tbh-team-data-owner', JSON.stringify('teamA'));
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(own('另一个团队的原则')));
    expect(await pushTeamData('principles', own('另一个团队的原则'))).toBe(false);
    expect(upserts()).toEqual([]);
  });

  it('只改了自己的伙伴 Agent、本机原来就只有默认内容：不会用空记录覆盖团队的自定义 Agent', async () => {
    fakeClient();
    // 这台设备还没有拿到团队的内容（例如离线打开的），只有自动生成的默认 Agent 和自己的伙伴
    ensureDefaultAgents('m1', '张三', '通用');
    updateAgentTuning(loadAgents().find(a => a.tier === 'personal')!.id, { persona: '严谨的顾问' });
    await settle();
    expect(upserts()).toEqual([]);
    // 原则也是一样：本机原来就只有默认原则时，保存默认原则不上传空记录
    savePrinciples(DEFAULT_PRINCIPLES);
    await settle();
    expect(upserts()).toEqual([]);
  });

  it('从自定义改回默认并保存：上传一份空记录，其他设备随之恢复默认', async () => {
    fakeClient();
    // 与应用里的顺序相同：打开应用时先读取过云端
    await fetchTeamData('principles');
    await fetchTeamData('agents');
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(own('自定义的原则')));
    savePrinciples(DEFAULT_PRINCIPLES);
    await settle();
    expect(upserts()).toHaveLength(1);
    expect(mocks.rows.principles?.data).toEqual([]);
    // 再保存一次默认原则：没有变化，不再上传
    savePrinciples(DEFAULT_PRINCIPLES);
    await settle();
    expect(upserts()).toHaveLength(1);
    // Agent：删掉最后一个自定义的团队 Agent 后保存，同样上传空记录
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.agents, JSON.stringify([agent('a-team', 'team'), agent('a-me', 'personal')]));
    saveAgents([agent('a-me', 'personal')]);
    await settle();
    expect(mocks.rows.agents?.data).toEqual([]);
  });

  it('离线时把内容改回默认：联网后同步时补传空记录，不会被云端原来的自定义内容改回去', async () => {
    fakeClient(false, true);
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(own('自定义的原则')));
    savePrinciples(DEFAULT_PRINCIPLES);
    await settle();
    expect(getTeamSyncFailed()).toBe(true);
    // 联网后：云端还是原来的自定义内容
    fakeClient();
    mocks.rows.principles = { data: [{ id: 'old', title: '自定义的原则', desc: '' }], updated_at: '2026-12-19T01:00:00Z' };
    expect((await syncTeamData())?.uploaded).toEqual(['principles']);
    expect(mocks.rows.principles?.data).toEqual([]);
    // 本机仍然是默认原则（没有被云端原来的自定义内容改回去）
    expect(local('principles')).toEqual(DEFAULT_PRINCIPLES);
    expect(getTeamSyncFailed()).toBe(false);
  });

  it('本机较新但没有修改权限（云端拒绝上传）：按云端为准更新本机，不留「还没有同步」的状态', async () => {
    fakeClient(false, '42501');
    await fetchTeamData('principles');
    mocks.rows.principles = { data: [{ id: 'cloud', title: '云端的原则', desc: '' }], updated_at: '2026-12-18T02:00:00Z' };
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(own('本机改过的原则')));
    markLocalSaved('principles', Date.parse('2026-12-19T02:00:00Z'));
    expect((await syncTeamData())?.updated).toEqual(['principles']);
    expect(local('principles')[0].id).toBe('cloud');
    expect(hasUnsyncedChange('principles')).toBe(false);
    // 覆盖前的内容留着，可以恢复
    expect(listLocalBackups('principles')[0].raw).toContain('本机改过的原则');
  });

  it('云端是空记录、本机也只有自动生成的默认 Agent：两边一致，不再来回覆盖', async () => {
    fakeClient();
    mocks.rows.agents = { data: [], updated_at: '2026-12-19T02:00:00Z' };
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.agents, JSON.stringify([defaultTeamAgent(), agent('a-me', 'personal')]));
    const result = await syncTeamData();
    expect(result?.updated).toEqual([]);
    expect(local('agents').map((a: { id: string }) => a.id)).toEqual(['a-default', 'a-me']);
  });

  it('离线时改回默认、之后又写了新的自定义内容：联网后上传新的内容，不再补传空记录', async () => {
    fakeClient(false, true);
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(own('原来的原则')));
    savePrinciples(DEFAULT_PRINCIPLES);
    await settle();
    savePrinciples(own('离线时新写的原则'));
    await settle();
    fakeClient();
    mocks.rows.principles = { data: [{ id: 'old', title: '原来的原则', desc: '' }], updated_at: '2026-12-19T01:00:00Z' };
    expect((await syncTeamData())?.uploaded).toEqual(['principles']);
    expect((mocks.rows.principles?.data as { title: string }[])[0].title).toBe('离线时新写的原则');
    expect(getTeamSyncFailed()).toBe(false);
  });

  it('离线打开时保存的内容不会直接覆盖云端（本机的内容可能比云端旧）：联网后同步时再按保存时间比较', async () => {
    // 打开应用时读取失败（离线）
    fakeClient(true);
    await syncTeamData();
    // 云端其实是较新的内容，本机是旧的
    mocks.rows.agents = { data: [agent('a-new', 'team')], updated_at: '2026-12-19T02:00:00Z' };
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.agents, JSON.stringify([agent('a-old', 'team')]));
    fakeClient();
    saveAgents([agent('a-old', 'team'), agent('a-mine', 'team')]);
    await settle();
    expect(upserts()).toEqual([]);
    expect(getTeamSyncFailed()).toBe(true);
    // 联网后同步：本机这次保存得比云端新，上传本机的内容
    expect((await syncTeamData())?.uploaded).toEqual(['agents']);
    expect((mocks.rows.agents?.data as { id: string }[]).map(a => a.id)).toEqual(['a-old', 'a-mine']);
    expect(getTeamSyncFailed()).toBe(false);
  });

  it('本机较新、上传因为网络失败：保留本机的修改，并继续提示「还没有同步到团队」', async () => {
    fakeClient(false, true);
    await fetchTeamData('principles');
    mocks.rows.principles = { data: [{ id: 'cloud', title: '云端的原则', desc: '' }], updated_at: '2026-12-18T02:00:00Z' };
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(own('本机改过的原则')));
    markLocalSaved('principles', Date.parse('2026-12-19T02:00:00Z'));
    const result = await syncTeamData();
    expect(result?.skipped).toEqual(['principles']);
    expect(local('principles')[0].title).toBe('本机改过的原则');
    expect(hasUnsyncedChange('principles')).toBe(true);
    expect(getTeamSyncFailed()).toBe(true);
    // 网络恢复后再同步一次：传上去了
    fakeClient();
    mocks.rows.principles = { data: [{ id: 'cloud', title: '云端的原则', desc: '' }], updated_at: '2026-12-18T02:00:00Z' };
    expect((await syncTeamData())?.uploaded).toEqual(['principles']);
    expect(getTeamSyncFailed()).toBe(false);
  });

  it('本机较新、但在这个团队没有修改权限（云端拒绝）：按云端为准更新本机，覆盖前留存备份，不再提示未同步', async () => {
    fakeClient(false, '42501');
    await fetchTeamData('principles');
    mocks.rows.principles = { data: [{ id: 'cloud', title: '云端的原则', desc: '' }], updated_at: '2026-12-18T02:00:00Z' };
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(own('本机改过的原则')));
    markLocalSaved('principles', Date.parse('2026-12-19T02:00:00Z'));
    expect((await syncTeamData())?.updated).toEqual(['principles']);
    expect(local('principles')[0].id).toBe('cloud');
    expect(hasUnsyncedChange('principles')).toBe(false);
    expect(getTeamSyncFailed()).toBe(false);
    expect(listLocalBackups('principles')[0].raw).toContain('本机改过的原则');
  });

  it('离线时切换团队，在当前团队保存的内容：同步时先把上一个团队没同步的内容暂存起来，当前团队的内容照常处理', async () => {
    fakeClient();
    // 本机还是团队 A 的数据，并且是 A 里没同步出去的自定义内容
    localStorage.setItem('tbh-team-data-owner', JSON.stringify('teamA'));
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(own('A 团队没同步的原则')));
    localStorage.setItem('tbh-team-data-local-saved:teamA:principles', String(Date.parse('2026-12-19T07:00:00Z')));
    // 当前团队 team1 的云端有自己的内容
    mocks.rows.principles = { data: [{ id: 'b', title: '当前团队的原则', desc: '' }], updated_at: '2026-12-19T08:00:00Z' };
    const result = await syncTeamData();
    expect(result?.uploaded).toEqual([]);
    expect(local('principles')[0].title).toBe('当前团队的原则');
    // A 的内容暂存在 A 名下，不算当前团队「被覆盖之前的内容」
    expect(JSON.parse(localStorage.getItem('tbh-team-data-stash:teamA:principles') || '{}').raw).toContain('A 团队没同步的原则');
    expect(listLocalBackups('principles')).toEqual([]);
    expect(JSON.parse(localStorage.getItem('tbh-team-data-owner') || '""')).toBe('team1');
  });

  it('切回原来的团队、它在云端还没有记录：取回暂存的内容并上传', async () => {
    fakeClient();
    localStorage.setItem('tbh-team-data-stash:team1:principles', JSON.stringify({ at: Date.parse('2026-12-19T07:00:00Z'), raw: JSON.stringify(own('A 团队没同步的原则')) }));
    localStorage.setItem('tbh-team-data-owner', JSON.stringify('teamB'));
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(own('B 团队的原则')));
    expect((await syncTeamData())?.uploaded).toEqual(['principles']);
    expect(mocks.rows.principles?.data).toEqual(own('A 团队没同步的原则'));
    expect(local('principles')[0].title).toBe('A 团队没同步的原则');
    expect(localStorage.getItem('tbh-team-data-stash:team1:principles')).toBeNull();
    // B 的内容暂存在 B 名下，个人 Agent 不受影响
    expect(JSON.parse(localStorage.getItem('tbh-team-data-stash:teamB:principles') || '{}').raw).toContain('B 团队的原则');
  });

  it('切换团队时个人 Agent 留在本机：在另一个团队里新建或调整的个人 Agent，切回来之后仍然在', async () => {
    fakeClient();
    localStorage.setItem('tbh-team-data-owner', JSON.stringify('teamA'));
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.agents, JSON.stringify([agent('a-teamA', 'team'), agent('a-me', 'personal')]));
    await syncTeamData(); // 切到 team1
    expect(local('agents').map((a: { id: string }) => a.id)).toEqual(['a-me']);
    // 在 team1 里新建了一个个人 Agent
    saveAgents([agent('a-me', 'personal'), agent('a-me-2', 'personal')]);
    await settle();
    // 切回团队 A
    mocks.teamId = 'teamA';
    await syncTeamData();
    expect(local('agents').map((a: { id: string }) => a.id).sort()).toEqual(['a-me', 'a-me-2', 'a-teamA']);
  });

  it('业务闭环离线保存后联网：合并之后上传，未同步的提示随之清除', async () => {
    fakeClient(true);
    await syncTeamData();
    fakeClient(false, true);
    await fetchTeamData('loop');
    saveLoopStore({ g1: { goalId: 'g1', stage: 'track', enteredAt: '2026-12-19T00:00:00.000Z', rounds: 0, metric: null, readings: [], verifications: [], improvements: [], standardized: false, ownerOk: false, history: [] } });
    await settle();
    expect(hasUnsyncedChange('loop')).toBe(true);
    expect(getTeamSyncFailed()).toBe(true);
    fakeClient();
    mocks.rows.loop = { data: { g2: { goalId: 'g2', stage: 'plan', enteredAt: '2026-12-19T00:00:00.000Z', rounds: 0, metric: null, readings: [], verifications: [], improvements: [], standardized: false, ownerOk: false, history: [] } } };
    const result = await syncTeamData();
    expect(Object.keys(mocks.rows.loop?.data as object).sort()).toEqual(['g1', 'g2']);
    expect(hasUnsyncedChange('loop')).toBe(false);
    expect(getTeamSyncFailed()).toBe(false);
    expect(result?.uploaded).toContain('loop');
  });

  it('本机的数据属于另一个团队时（同步开始之前）直接保存：不上传，并记为未同步', async () => {
    fakeClient();
    await fetchTeamData('principles');
    localStorage.setItem('tbh-team-data-owner', JSON.stringify('teamA'));
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(own('另一个团队的原则')));
    expect(await pushTeamData('principles', own('另一个团队的原则'))).toBe(false);
    expect(upserts()).toEqual([]);
    expect(getTeamSyncFailed()).toBe(true);
  });

  it('上一个团队的内容没能暂存下来（本机存储写不进去）：这一种数据先不上传到当前团队，等下次同步再处理', async () => {
    fakeClient();
    localStorage.setItem('tbh-team-data-owner', JSON.stringify('teamA'));
    localStorage.setItem(TEAM_DATA_LOCAL_KEY.principles, JSON.stringify(own('A 团队没同步的原则')));
    const setItem = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key.startsWith('tbh-team-data-stash:')) throw new Error('存储已满');
      setItem.call(this, key, value);
    });
    try {
      // 当前团队 team1 的云端还没有记录：不把 A 的内容上传到 team1，本机的内容也先保持原样
      expect((await syncTeamData())?.uploaded).toEqual([]);
      expect(upserts()).toEqual([]);
      expect(local('principles')[0].title).toBe('A 团队没同步的原则');
      expect(decideSync({ kind: 'principles', remote: { status: 'missing' }, localOwn: true, cloudOwn: false, cloudEmpty: false, sameAsLocal: false, unsynced: false, savedAt: 0, pendingClearAt: 0, blocked: true })).toEqual({ action: 'skip', why: 'blocked' });
    } finally { spy.mockRestore(); }
    // 存储恢复后再次同步：暂存成功，本机换成默认内容，仍然不上传
    expect((await syncTeamData())?.uploaded).toEqual([]);
    expect(local('principles')).toEqual([]);
    expect(upserts()).toEqual([]);
  });
});

describe('同步的判断规则（逐条核对）', () => {
  const T1 = Date.parse('2026-12-19T00:00:00Z');
  const T2 = Date.parse('2026-12-20T00:00:00Z');
  const ok = (data: unknown, updatedAt: number) => ({ status: 'ok' as const, data, updatedAt });
  const base = { kind: 'principles' as const, localOwn: false, cloudOwn: false, cloudEmpty: false, sameAsLocal: false, unsynced: false, savedAt: 0, pendingClearAt: 0, blocked: false };
  const cloud = [{ id: 'p-cloud', title: '云端的原则', desc: '' }] as unknown;
  const defaultTeamAgent = () => ({ id: 'a-default', tier: 'team', name: '团队中枢 Agent', role: '团队', tuning: defaultTuning(), createdAt: '' });
  const table: { name: string; inputs: Record<string, unknown>; expected: unknown }[] = [
    { name: '云端读取失败：这一种数据不处理', inputs: { remote: { status: 'error' }, localOwn: true, unsynced: true }, expected: { action: 'skip', why: 'read-error' } },
    { name: '云端没有记录、本机也没有自定义内容：不处理', inputs: { remote: { status: 'missing' } }, expected: { action: 'skip', why: 'nothing-to-upload' } },
    { name: '云端只有自动生成的默认内容（按没有记录处理）、本机有自定义内容：上传本机的内容', inputs: { remote: ok([defaultTeamAgent()], T1), localOwn: true }, expected: { action: 'upload', why: 'cloud-missing' } },
    { name: '云端没有记录、但上一个团队的内容没能暂存下来：这一种数据暂不上传', inputs: { remote: { status: 'missing' }, localOwn: true, blocked: true }, expected: { action: 'skip', why: 'blocked' } },
    { name: '云端有自定义内容、本机没有：以云端为准', inputs: { remote: ok(cloud, T1), cloudOwn: true }, expected: { action: 'use-cloud' } },
    { name: '本机的保存时间与云端相同、也没有未同步的改动：以云端为准', inputs: { remote: ok(cloud, T1), cloudOwn: true, localOwn: true, savedAt: T1 }, expected: { action: 'use-cloud' } },
    { name: '本机的保存时间晚于云端：上传本机的内容', inputs: { remote: ok(cloud, T1), cloudOwn: true, localOwn: true, savedAt: T2 }, expected: { action: 'upload', why: 'local-newer' } },
    { name: '本机保存得早、但有改动还没同步上去：上传本机的内容', inputs: { remote: ok(cloud, T2), cloudOwn: true, localOwn: true, savedAt: T1, unsynced: true }, expected: { action: 'upload', why: 'local-newer' } },
    { name: '云端的内容与本机相同：不处理', inputs: { remote: ok(cloud, T1), cloudOwn: true, localOwn: true, sameAsLocal: true, savedAt: T2 }, expected: { action: 'skip', why: 'same' } },
    { name: '云端是空记录、本机也只有默认内容：不处理', inputs: { remote: ok([], T1), cloudEmpty: true }, expected: { action: 'skip', why: 'same' } },
    { name: '云端是空记录、本机有更新的自定义内容：上传本机的内容', inputs: { remote: ok([], T1), cloudEmpty: true, localOwn: true, savedAt: T2 }, expected: { action: 'upload', why: 'local-newer' } },
    { name: '离线时改回默认、比云端的内容新、本机之后没有再写自定义内容：补传空记录', inputs: { remote: ok(cloud, T1), cloudOwn: true, pendingClearAt: T2 }, expected: { action: 'clear' } },
    { name: '改回默认之后本机又写了自定义内容：不再补传空记录，按保存时间处理', inputs: { remote: ok(cloud, T1), cloudOwn: true, pendingClearAt: T2, localOwn: true, savedAt: T2 }, expected: { action: 'upload', why: 'local-newer' } },
    { name: '改回默认的记录比云端的内容旧：以云端为准', inputs: { remote: ok(cloud, T2), cloudOwn: true, pendingClearAt: T1 }, expected: { action: 'use-cloud' } },
    { name: '云端已经是空记录：不补传', inputs: { remote: ok([], T1), cloudEmpty: true, pendingClearAt: T2 }, expected: { action: 'skip', why: 'same' } },
    { name: '业务闭环不单独判断哪一边更新（总是按目标合并）：以云端为准', inputs: { kind: 'loop', remote: ok({ g1: { stage: 'plan' } }, T1), cloudOwn: true, localOwn: true, savedAt: T2, unsynced: true }, expected: { action: 'use-cloud' } },
  ];
  for (const { name, inputs, expected } of table) {
    it(name, () => { expect(decideSync({ ...base, ...inputs } as never)).toEqual(expected); });
  }
});
