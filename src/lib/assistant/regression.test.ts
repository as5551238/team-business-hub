/**
 * 回归测试：独立审查发现的问题，每一条都有对应的用例。
 * 同时覆盖存储读写等基础函数（数据损坏时不能让页面报错）。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  startLoop, setMetric, addReading, advanceLoop, nextInfo, setImprovements, setFlags, stopLoop, getLoop, isTracked, meets, latestReading,
  closureGates, loopPriorities, roundReadings, sustainedRound, sanitizeLoopState, loadLoopStore, saveLoopStore, type LoopState, type LoopStore,
} from './loop';
import { findNewlyCompleted, snapshotStatuses } from './bridge';
import { pushWin, loadWins, mergeWins, whenText, celebrate, notify } from './feedback';
import { loadGrowth, saveGrowth, emptyGrowth, summarizeByKind } from './growth';
import { setPersonalDataOwner, personalDataKey, loadPersonalJSON, savePersonalJSON } from './personal';
import { getPrinciples, savePrinciples, DEFAULT_PRINCIPLES, loadAgents, saveAgents, ensureModuleAgents, updateAgentTuning, removeAgent, appendAudit, loadAudit, canTuneAgent, defaultTuning, type AgentDef } from './agents';
import { matchGoal, loadInbox, saveInbox, addInboxItem, markInboxDone, removeInboxItem, getChannels, saveChannels, canCollect, DEFAULT_CHANNELS, makeInboxItem } from './inbox';
import { myTasks, getMainCategories, setMainCategories, tasksToPriorities, computeWeeklyProgress, startOfWeek, type AssistantTask } from './priorities';
import { teamNewsLine, getGreetingSettings, setGreetingSettings } from './greeting';
import { weekKey, ensureSnapshot, progressDelta } from './progressSnap';
import { loadJSON, saveJSON, uid, todayISO, emitAssistant, onAssistant, subscribeFeatures, setFeature, type AssistantEvent } from './core';

const T0 = new Date('2026-11-02T09:00:00'); // 周一
const wk = (i: number) => new Date(T0.getTime() + i * 7 * 86400000);
const metric = { name: '来料不良率', unit: 'PPM', target: 500, dir: 'down' as const, cadence: '每周', sustain: 4 };

/** 走到「第一轮验证不通过 → 改进」的状态 */
function toImprove(): LoopState {
  let s = startLoop({}, 'g1', '供应商质量', T0); s = setMetric(s, 'g1', metric, T0);
  s = advanceLoop(s, 'g1', 'x', T0).store;
  [900, 850, 800, 750].forEach((v, i) => { s = addReading(s, 'g1', v, wk(i)); });
  s = advanceLoop(s, 'g1', 'x', wk(4)).store;
  s = advanceLoop(s, 'g1', 'x', wk(4)).store;
  s = setImprovements(s, 'g1', [{ what: '更换供应商', status: '进行中' }], wk(4));
  return s.g1;
}
function round2(s: LoopState, values: number[]): LoopState {
  let st: LoopStore = { g1: s };
  st = advanceLoop(st, 'g1', 'x', wk(5)).store; // 改进 → 跟踪
  values.forEach((v, i) => { st = addReading(st, 'g1', v, new Date(wk(5).getTime() + (i + 1) * 7 * 86400000)); });
  return st.g1;
}

beforeEach(() => { localStorage.clear(); setPersonalDataOwner('me'); setMainCategories(['公司重点业务', '部门重点业务', 'N+1业务']); });

describe('闭环第二轮：验证不通过的业务也能走完', () => {
  it('改进后的跟踪结束时回到「确认有效性」，而不是直接进入关闭', () => {
    const s = round2(toImprove(), [600, 520, 470, 430]);
    expect(s.stage).toBe('retrack');
    expect(nextInfo(s).label).toBe('再次确认有效性');
    const r = advanceLoop({ g1: s }, 'g1', 'x', wk(10));
    expect(r.store.g1.stage).toBe('verify');
  });
  it('改进后达标 → 再次验证通过 → 可以满足全部关闭条件并关闭', () => {
    let s = round2(toImprove(), [490, 480, 470, 430]); // 目标是不良率不高于 500
    s = advanceLoop({ g1: s }, 'g1', 'x', wk(10)).store.g1;
    const r = advanceLoop({ g1: s }, 'g1', '供应商质量', wk(10));
    expect(r.event).toEqual({ type: 'loop.verify', passed: true });
    s = r.store.g1;
    expect(s.stage).toBe('close');
    expect(s.verifications.map(v => v.passed)).toEqual([false, true]);
    expect(s.verifications[1].text).toContain('第 2 轮');
    const st = setFlags({ g1: s }, 'g1', { standardized: true, ownerOk: true });
    expect(closureGates(st.g1).every(g => g.ok)).toBe(true);
    expect(advanceLoop(st, 'g1', 'x', wk(10)).store.g1.stage).toBe('done');
  });
  it('改进后仍然不达标 → 继续下一轮改进，轮次加一', () => {
    let s = round2(toImprove(), [900, 880, 860, 840]);
    s = advanceLoop({ g1: s }, 'g1', 'x', wk(10)).store.g1;
    const r = advanceLoop({ g1: s }, 'g1', 'x', wk(10));
    expect(r.event).toEqual({ type: 'loop.verify', passed: false });
    expect(r.store.g1.stage).toBe('improve'); expect(r.store.g1.rounds).toBe(2);
  });
  it('改进前的旧数据不算改进后的新数据：同一天更早录入的不行，晚于开始跟踪的才行', () => {
    let st: LoopStore = advanceLoop({ g1: toImprove() }, 'g1', 'x', wk(5)).store;
    st = addReading(st, 'g1', 100, new Date(wk(5).getTime() - 3600000)); // 当天更早
    expect(nextInfo(st.g1).ok).toBe(false);
    expect(advanceLoop(st, 'g1', 'x', wk(5)).blocked).toContain('新的指标数据');
    st = addReading(st, 'g1', 480, new Date(wk(5).getTime() + 3600000)); // 当天稍后
    expect(nextInfo(st.g1).ok).toBe(true);
    expect(roundReadings(st.g1).map(r => r.value)).toEqual([480]);
  });
  it('没有记录精确时间的旧格式数据，只认晚于本轮开始日期的', () => {
    const s = toImprove();
    const legacy: LoopState = { ...s, stage: 'retrack', roundSince: '2026-12-07T09:00:00.000Z', readings: [{ date: '2026-12-07', value: 100 }, { date: '2026-12-08', value: 480 }] };
    expect(roundReadings(legacy).map(r => r.value)).toEqual([480]);
  });
  it('再次验证只看改进后的数据：改进前的好数据不能让第二轮直接通过', () => {
    // 改进后只录入 2 个达标数据，其余是改进前的旧数据
    const s = round2(toImprove(), [480, 470]);
    expect(sustainedRound(s)).toBe(2);
    const v: LoopState = { ...s, stage: 'verify' };
    expect(nextInfo(v).ok).toBe(false);
  });
  it('基础判断函数', () => {
    expect(meets(metric, 500)).toBe(true); expect(meets(metric, 501)).toBe(false);
    expect(meets({ ...metric, dir: 'up', target: 10 }, 10)).toBe(true);
    const s = toImprove();
    expect(latestReading(s)).toBe(750);
    expect(closureGates(s).map(g => g.ok)).toEqual([false, false, false, false]);
  });
  it('取消跟踪会移除记录；查询函数', () => {
    let st = startLoop({}, 'g1', 'x', T0);
    expect(isTracked(st, 'g1')).toBe(true); expect(getLoop(st, 'g1')?.goalId).toBe('g1');
    st = stopLoop(st, 'g1');
    expect(isTracked(st, 'g1')).toBe(false); expect(getLoop(st, 'g1')).toBeUndefined();
    expect(stopLoop(st, '不存在')).toEqual({});
  });
  it('闭环事项会出现在优先级里：等待确认、可以关闭、改进停滞', () => {
    const base = toImprove();
    const title = (id: string) => (id === 'g1' ? '供应商质量' : id);
    let st: LoopStore = { g1: { ...base, stage: 'verify', readings: [{ date: '2026-12-01', value: 480 }] } };
    expect(loopPriorities(st, title)[0].title).toContain('确认「供应商质量」的有效性');
    st = { g1: { ...base, stage: 'close', verifications: [{ date: '2026-12-01', passed: true, text: 'ok' }], readings: [480, 470, 460, 450].map((value, i) => ({ date: `2026-12-0${i + 1}`, value })), standardized: true, ownerOk: true } };
    expect(loopPriorities(st, title)[0].title).toContain('可以关闭');
    st = { g1: { ...base, stage: 'improve', enteredAt: '2026-10-01T00:00:00.000Z' } };
    expect(loopPriorities(st, title, '2026-12-04')[0].title).toContain('停滞');
    st = { g1: { ...base, stage: 'plan' } };
    expect(loopPriorities(st, title)).toEqual([]);
  });
});

describe('本机数据损坏时不崩溃', () => {
  it('闭环记录：整体不是对象、条目结构不对、数组字段损坏都能安全读取', () => {
    expect(loadLoopStore()).toEqual({});
    localStorage.setItem('tbh-loop-state', '[]'); expect(loadLoopStore()).toEqual({});
    localStorage.setItem('tbh-loop-state', '{"a":1,"b":{"goalId":"b","stage":"track"},"c":{"goalId":"c","stage":"track","readings":"bad","history":[null,{"at":"2026-12-01T00:00:00.000Z","text":"ok"}],"improvements":[{"what":"x","status":"乱写"}]}}');
    const st = loadLoopStore();
    expect(Object.keys(st).sort()).toEqual(['b', 'c']);
    expect(st.c.readings).toEqual([]);
    expect(st.c.history).toHaveLength(1);
    expect(st.c.improvements).toEqual([{ what: 'x', status: '未开始' }]);
    expect(sanitizeLoopState(null)).toBeNull();
    expect(sanitizeLoopState({ goalId: 'x', stage: '乱写' })).toBeNull();
    saveLoopStore({ g1: toImprove() });
    expect(loadLoopStore().g1.stage).toBe('improve');
  });
  it('存储工具：非法内容返回默认值，正常内容可往返', () => {
    localStorage.setItem('k', '{坏的'); expect(loadJSON('k', 7)).toBe(7);
    expect(loadJSON('不存在', { a: 1 })).toEqual({ a: 1 });
    saveJSON('k', { a: 2 }); expect(loadJSON('k', null)).toEqual({ a: 2 });
    expect(uid('t')).toMatch(/^t-/);
    expect(todayISO(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
  it('做成的事：损坏的条目被忽略，最多保留 30 条，带任务编号', () => {
    localStorage.setItem('tbh-wins:me', JSON.stringify([{ title: '旧记录', ts: 1 }, null, { ts: '坏' }]));
    expect(loadWins()).toEqual([{ ts: 1, title: '旧记录', when: '', goalId: null, taskId: undefined }]);
    localStorage.setItem('tbh-wins:me', '"乱写"'); expect(loadWins()).toEqual([]);
    for (let i = 0; i < 35; i++) pushWin(`第${i}件`, null, `t${i}`);
    const list = loadWins();
    expect(list).toHaveLength(30); expect(list[0].title).toBe('第34件'); expect(list[0].taskId).toBe('t34');
  });
  it('成长值、做成的事按账号保存：换一个账号后看不到上一位的数据，也不再写入不带账号的旧位置', () => {
    pushWin('我的第一件事');
    saveGrowth({ xp: 50, events: [] });
    expect(localStorage.getItem('tbh-wins:me')).not.toBeNull();
    expect(localStorage.getItem('tbh-growth:me')).not.toBeNull();
    // 以前按浏览器保存的旧位置不再写入
    expect(localStorage.getItem('tbh-wins')).toBeNull();
    expect(localStorage.getItem('tbh-growth')).toBeNull();
    setPersonalDataOwner('someone-else');
    expect(loadWins()).toEqual([]);
    expect(loadGrowth().xp).toBe(0);
    setPersonalDataOwner('me');
    expect(loadWins()[0].title).toBe('我的第一件事');
    expect(loadGrowth().xp).toBe(50);
  });
  it('做成的事合并后同一件只出现一次', () => {
    const now = Date.now();
    const stored = [{ ts: now - 1000, title: '写周报', when: '刚才', goalId: null, taskId: 'task-1' }, { ts: now - 2000, title: '开会', when: '刚才', goalId: null }];
    const computed = [{ id: 'task-1', title: '写周报', goalId: null, when: '10:00' }, { id: 'task-2', title: '交方案', goalId: 'g1', when: '09:00' }];
    const merged = mergeWins(stored, computed, now);
    expect(merged.map(w => w.title)).toEqual(['写周报', '开会', '交方案']);
    // 旧记录没有任务编号时，按标题去重（只看一天内的记录）
    const merged2 = mergeWins([{ ts: now - 1000, title: '交方案', when: '刚才', goalId: 'g1' }], computed, now);
    expect(merged2.map(w => w.title)).toEqual(['交方案', '写周报']);
    // 按任务编号去重不受时间限制；没有编号的旧条目在 3 天内按标题判断（与从任务推算的范围一致）
    const twoDaysAgo = now - 2 * 86400000;
    expect(mergeWins([{ ts: twoDaysAgo, title: '写周报', when: '刚才', goalId: null, taskId: 'task-1' }, { ts: twoDaysAgo, title: '交方案', when: '刚才', goalId: 'g1' }], computed, now).map(w => w.title)).toEqual(['写周报', '交方案']);
    expect(mergeWins([{ ts: now - 10 * 86400000, title: '写周报', when: '刚才', goalId: null, taskId: 'task-1' }], computed, now).map(w => w.title)).toEqual(['写周报', '交方案']);
    // 超过 3 天又没有编号的旧条目，无法判断是不是同一件事，保留两条
    expect(mergeWins([{ ts: now - 5 * 86400000, title: '交方案', when: '刚才', goalId: 'g1' }], computed, now).map(w => w.title)).toEqual(['交方案', '写周报', '交方案']);
  });
  it('时间写成「刚才 / 今天 / 昨天 / N 天前」', () => {
    const now = new Date(2026, 11, 5, 15, 0).getTime();
    expect(whenText(now - 5 * 60000, now)).toBe('刚才');
    expect(whenText(now - 2 * 3600000, now)).toBe('今天');
    expect(whenText(now - 86400000, now)).toBe('昨天');
    expect(whenText(now - 5 * 86400000, now)).toBe('5 天前');
    expect(whenText(now - 60 * 86400000, now)).toMatch(/^2026-/);
  });
  it('庆祝动画和轻提示能在页面上创建并更新', () => {
    celebrate();
    expect(document.querySelectorAll('#tbh-celebrate span')).toHaveLength(36);
    celebrate();
    expect(document.querySelectorAll('#tbh-celebrate span')).toHaveLength(36); // 复用同一个容器
    notify('做得好');
    expect(document.getElementById('tbh-assistant-toast')?.textContent).toBe('做得好');
    notify('再来一条');
    expect(document.getElementById('tbh-assistant-toast')?.textContent).toBe('再来一条');
    expect(document.getElementById('tbh-fall-style')).not.toBeNull();
  });
  it('成长值：损坏时回到空状态，正常可往返，按类别汇总', () => {
    localStorage.setItem('tbh-growth:me', '"坏"'); expect(loadGrowth()).toEqual(emptyGrowth());
    localStorage.setItem('tbh-growth:me', JSON.stringify({ xp: '坏', events: [] })); expect(loadGrowth()).toEqual(emptyGrowth());
    const g = { xp: 30, events: [{ ts: 1, day: '2026-12-04', type: 'loop.verify' as const, label: 'x', n: 30, byKind: 'outcome' as const }, { ts: 2, day: '2026-12-04', type: 'task.completed', n: '坏', label: 'x', byKind: 'workload' as const }, null] };
    saveGrowth(g as unknown as ReturnType<typeof loadGrowth>);
    expect(loadGrowth().events).toHaveLength(1);
    expect(summarizeByKind(loadGrowth().events)).toEqual({ outcome: 30, workload: 0, learning: 0, rhythm: 0 });
  });
  it('团队原则：可保存、可读取，损坏时回到默认六条', () => {
    savePrinciples([{ id: 'a', title: '甲', desc: '乙' }]);
    expect(getPrinciples()).toEqual([{ id: 'a', title: '甲', desc: '乙' }]);
    localStorage.setItem('tbh-team-principles', JSON.stringify([{ id: 'x' }, '坏']));
    expect(getPrinciples()).toEqual(DEFAULT_PRINCIPLES);
    localStorage.setItem('tbh-team-principles', '{坏'); expect(getPrinciples()).toHaveLength(6);
  });
  it('Agent 列表：结构不对的条目被忽略，缺少配置的补默认配置', () => {
    expect(loadAgents()).toEqual([]);
    localStorage.setItem('tbh-agents', JSON.stringify([{ id: 'a', tier: 'team', name: '团队' }, { id: 'b', tier: '乱写', name: 'x' }, null, { id: 'c', tier: 'personal', name: '个人', tuning: { persona: '干练的助手' } }]));
    const list = loadAgents();
    expect(list.map(a => a.id)).toEqual(['a', 'c']);
    expect(list[0].tuning).toEqual(defaultTuning());
    expect(list[1].tuning.persona).toBe('干练的助手'); expect(list[1].tuning.quietHours).toBe('22:00–07:30');
    localStorage.setItem('tbh-agents', '"坏"'); expect(loadAgents()).toEqual([]);
  });
  it('业务模块 Agent：每个被跟踪的业务自动补一个，不重复', () => {
    const store = { g1: toImprove() };
    let list = ensureModuleAgents([], store, () => '供应商质量');
    expect(list).toHaveLength(1); expect(list[0].tier).toBe('module'); expect(list[0].goalId).toBe('g1'); expect(list[0].name).toBe('供应商质量 Agent');
    list = ensureModuleAgents(list, store, () => '供应商质量');
    expect(list).toHaveLength(1);
    expect(loadAgents()).toHaveLength(1);
  });
  it('微调只改传入的字段；可删除 Agent；审计记录可追加和读取', () => {
    saveAgents([{ id: 'a', tier: 'personal', name: 'x', role: '通用', tuning: { ...defaultTuning(), persona: '温和的同事' }, createdAt: '' }]);
    const tuned = updateAgentTuning('a', { persona: '幽默的搭档' });
    expect(tuned[0].tuning.persona).toBe('幽默的搭档'); expect(tuned[0].tuning.style).toBe(defaultTuning().style);
    const audit = appendAudit('本人', '做了一件事', 'a');
    expect(audit[0].action).toBe('做了一件事'); expect(audit[0].refId).toBe('a');
    appendAudit('本人', '又做了一件事');
    expect(loadAudit().map(e => e.action)).toEqual(['又做了一件事', '做了一件事']);
    localStorage.setItem('tbh-agent-audit', JSON.stringify([null, { at: '2026-12-04T00:00:00.000Z', action: '有效' }, { at: '坏' }]));
    expect(loadAudit().map(e => e.action)).toEqual(['有效']);
    expect(removeAgent('a')).toEqual([]); expect(removeAgent('不存在')).toEqual([]);
  });
  it('个人 Agent 只有本人可以调整', () => {
    const mine: AgentDef = { id: 'a', tier: 'personal', name: 'x', role: '通用', ownerUserId: 'u1', tuning: defaultTuning(), createdAt: '' };
    expect(canTuneAgent(mine, 'u1')).toBe(true);
    expect(canTuneAgent(mine, 'u2')).toBe(false);
    expect(canTuneAgent(mine, undefined)).toBe(false);
    expect(canTuneAgent({ ...mine, tier: 'team' }, 'u2')).toBe(true);
    expect(canTuneAgent({ ...mine, tier: 'module' }, undefined)).toBe(true);
  });
});

describe('只统计本人的成绩', () => {
  const task = (id: string, leaderId: string | undefined, status = 'todo', extra: Partial<AssistantTask> = {}): AssistantTask => ({ id, title: id, status, leaderId, ...extra });
  it('别人完成的任务不算本人做成的事；未登录时不统计', () => {
    const prev = snapshotStatuses([task('t1', 'me'), task('t2', 'other')]);
    const now = [task('t1', 'me', 'done'), task('t2', 'other', 'done')];
    expect(findNewlyCompleted(prev, now, 'me').map(t => t.id)).toEqual(['t1']);
    expect(findNewlyCompleted(prev, now, 'other').map(t => t.id)).toEqual(['t2']);
    expect(findNewlyCompleted(prev, now, undefined)).toEqual([]);
    // 刚打开页面时的第一次对比不产生事件，避免把以前完成的任务当成刚完成
    expect(findNewlyCompleted(new Map(), now, 'me')).toEqual([]);
    // 取消完成后再完成才算一次新的；已经完成的保持完成状态不算
    expect(findNewlyCompleted(snapshotStatuses([task('t1', 'me', 'done')]), [task('t1', 'me', 'done')], 'me')).toEqual([]);
    expect(findNewlyCompleted(snapshotStatuses([task('t1', 'me', 'done')]), [task('t1', 'me', 'todo')], 'me')).toEqual([]);
    // 没有负责人的任务不算
    expect(findNewlyCompleted(snapshotStatuses([task('t9', undefined)]), [task('t9', undefined, 'done')], 'me')).toEqual([]);
  });
  it('与本人有关的任务：本人负责或参与，不含已删除的', () => {
    const ts = [task('a', 'me'), task('b', 'other', 'todo', { supporterIds: ['me'] }), task('c', 'other'), task('d', 'me', 'todo', { deletedAt: '2026-12-01' })];
    expect(myTasks(ts, 'me').map(t => t.id)).toEqual(['a', 'b']);
    expect(myTasks(ts, undefined)).toEqual([]);
    expect(myTasks(ts, 'nobody')).toEqual([]);
  });
  it('外部信息列表：增删改、上限 200 条、损坏条目忽略并补生成处理建议', () => {
    const goals = [{ id: 'g1', name: '供应商质量提升' }];
    const it1 = makeInboxItem('im', '供应商审核', '供应商质量提升方案的审核改到周五', goals, T0);
    let list = addInboxItem(it1);
    expect(list).toHaveLength(1); expect(it1.suggestion.goalId).toBe('g1');
    list = markInboxDone(it1.id);
    expect(loadInbox()[0].done).toBe(true);
    expect(markInboxDone('不存在')[0].done).toBe(true);
    list = removeInboxItem(it1.id);
    expect(list).toEqual([]);
    expect(removeInboxItem('不存在')).toEqual([]);
    saveInbox(Array.from({ length: 230 }, (_, i) => makeInboxItem('file', `第${i}条`, '内容', [], T0)));
    expect(loadInbox()).toHaveLength(200);
    localStorage.setItem(personalDataKey('tbh-inbox'), JSON.stringify([{ id: 'ok', title: '有建议', text: '周五前提交报告', source: 'minutes', receivedAt: T0.toISOString(), suggestion: { action: 'note' } }, { id: 'no-suggest', title: '没有建议', text: '周五前提交报告', source: 'im' }, { id: 'bad' }, '坏']));
    const items = loadInbox();
    expect(items.map(x => x.id)).toEqual(['ok', 'no-suggest']);
    expect(items[1].suggestion.action).toBe('note'); // 「周五前提交报告」属于参考信息，按规则建议存为笔记
    expect(items[0].suggestion.action).toBe('note');
    localStorage.setItem(personalDataKey('tbh-inbox'), '"坏"'); expect(loadInbox()).toEqual([]);
    // 业务名称按空格或分隔符拆成关键词，内容里出现完整关键词才算匹配
    expect(matchGoal('供应商质量提升方案已发出', goals)?.id).toBe('g1');
    expect(matchGoal('完全无关的内容', goals)).toBeNull();
    expect(matchGoal('供应商审核安排', [{ id: 'g2', name: '供应商 审核' }])?.id).toBe('g2');
    expect(matchGoal('供应商审核安排', [{ id: 'g3', name: '质量' }])).toBeNull();
  });
});

describe('待处理清单按成员分开保存', () => {
  const legacyItem = (id: string, title: string) => ({ id, title, text: `${title}的内容`, source: 'file', receivedAt: T0.toISOString(), suggestion: { action: 'note' } });

  it('一位成员导入的信息，同一台电脑上的另一位成员看不到', () => {
    setPersonalDataOwner('a');
    addInboxItem(makeInboxItem('email', 'a 收到的邮件', '内容', [], T0));
    expect(loadInbox().map(x => x.title)).toEqual(['a 收到的邮件']);
    setPersonalDataOwner('b');
    expect(loadInbox()).toEqual([]);
    addInboxItem(makeInboxItem('minutes', 'b 的会议纪要', '内容', [], T0));
    expect(loadInbox().map(x => x.title)).toEqual(['b 的会议纪要']);
    setPersonalDataOwner('a');
    expect(loadInbox().map(x => x.title)).toEqual(['a 收到的邮件']);
    expect(localStorage.getItem('tbh-inbox:a')).not.toBeNull();
    expect(localStorage.getItem('tbh-inbox:b')).not.toBeNull();
    // 不再往不分账号的旧位置写入
    expect(localStorage.getItem('tbh-inbox')).toBeNull();
  });

  it('旧位置的数据在第一次读取时复制给当前登录人：原样保留、只复制一次、按编号去重', () => {
    localStorage.setItem('tbh-inbox', JSON.stringify([legacyItem('old1', '以前导入的'), legacyItem('old2', '更早导入的')]));
    setPersonalDataOwner('first');
    expect(loadInbox().map(x => x.id)).toEqual(['old1', 'old2']);
    // 标记为已处理只改自己的那一份；旧位置的数据没有被删除，也没有被改动
    markInboxDone('old1');
    expect(loadInbox()[0].done).toBe(true);
    expect(JSON.parse(localStorage.getItem('tbh-inbox') || '[]').map((x: { id: string; done?: boolean }) => [x.id, x.done])).toEqual([['old1', undefined], ['old2', undefined]]);
    // 只复制一次：之后另一位成员登录，不会再拿到这批旧数据
    setPersonalDataOwner('second');
    expect(loadInbox()).toEqual([]);
    // 自己的清单里已经有同一条时，不重复导入（模拟另一台尚未复制过旧数据的电脑）
    localStorage.removeItem('tbh-inbox-legacy-copied');
    setPersonalDataOwner('third');
    savePersonalJSON('tbh-inbox', [legacyItem('old1', '已经有过')]);
    expect(loadInbox().filter(x => x.id === 'old1')).toHaveLength(1);
    expect(loadInbox().map(x => x.id)).toEqual(['old1', 'old2']);
  });

  it('没有登录人时：不读取旧位置的数据，也不写入本机', () => {
    localStorage.setItem('tbh-inbox', JSON.stringify([legacyItem('old1', '以前导入的')]));
    setPersonalDataOwner(null);
    expect(loadInbox()).toEqual([]);
    addInboxItem(makeInboxItem('file', '没有登录人时加入的', '内容', [], T0));
    // 只在内存里，本机没有任何待处理清单数据
    expect(loadInbox().map(x => x.title)).toEqual(['没有登录人时加入的']);
    expect(Object.keys(localStorage).filter(k => k.startsWith('tbh-inbox'))).toEqual(['tbh-inbox']);
  });

  it('旧位置的数据损坏或条目不全时：能用的照常复制，其余忽略', () => {
    localStorage.setItem('tbh-inbox', JSON.stringify([legacyItem('ok', '完整的'), { id: 'bad' }, '坏']));
    setPersonalDataOwner('me');
    expect(loadInbox().map(x => x.id)).toEqual(['ok']);
    localStorage.setItem('tbh-inbox', '不是一份清单');
    localStorage.removeItem('tbh-inbox-legacy-copied');
    setPersonalDataOwner('another');
    expect(loadInbox()).toEqual([]);
  });

  it('本机存储写不进去时不做「已复制」标记，旧位置保持原样，下次读取再试', () => {
    localStorage.setItem('tbh-inbox', JSON.stringify([legacyItem('old1', '以前导入的')]));
    const realSetItem = Storage.prototype.setItem;
    const failing = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key.startsWith('tbh-inbox:')) throw new Error('QuotaExceededError');
      realSetItem.call(this, key, value);
    });
    try {
      expect(loadInbox()).toEqual([]);
      expect(localStorage.getItem('tbh-inbox-legacy-copied')).toBeNull();
      expect(JSON.parse(localStorage.getItem('tbh-inbox') || '[]').map((x: { id: string }) => x.id)).toEqual(['old1']);
    } finally {
      failing.mockRestore();
    }
    // 存储恢复后再次读取：复制成功并做标记
    expect(loadInbox().map(x => x.id)).toEqual(['old1']);
    expect(localStorage.getItem('tbh-inbox-legacy-copied')).toBe('true');
  });
});

describe('外部渠道默认设置', () => {
  it('涉及个人账号的渠道默认关闭，工作渠道默认开启', () => {
    const ch = getChannels();
    expect(ch.find(c => c.k === '手机相册与拍照')?.on).toBe(false);
    expect(ch.find(c => c.k === '邮件')?.on).toBe(false);
    expect(ch.find(c => c.k === '个人微信')?.on).toBe(false);
    expect(ch.find(c => c.k === '企业微信 / 钉钉 / 飞书')?.on).toBe(true);
    expect(canCollect('photo')).toBe(false); expect(canCollect('email')).toBe(false);
    expect(canCollect('im')).toBe(true); expect(canCollect('minutes')).toBe(true);
    expect(canCollect('share')).toBe(true); expect(canCollect('file')).toBe(true);
  });
  it('打开后才开始收集；再次关闭则停止', () => {
    saveChannels(DEFAULT_CHANNELS.map(c => ({ ...c, on: true })));
    expect(canCollect('photo')).toBe(true); expect(canCollect('email')).toBe(true);
    saveChannels(DEFAULT_CHANNELS.map(c => c.k === '邮件' ? { ...c, on: false } : c));
    expect(canCollect('email')).toBe(false);
  });
  it('读取已保存的渠道时以默认列表为准补齐，丢弃损坏的条目', () => {
    localStorage.setItem('tbh-connectors', JSON.stringify([{ k: '邮件', on: true }, { k: '不存在的渠道', on: true }, '坏']));
    const ch = getChannels();
    expect(ch).toHaveLength(DEFAULT_CHANNELS.length);
    expect(ch.find(c => c.k === '邮件')?.on).toBe(true);
    expect(ch.find(c => c.k === '手机相册与拍照')?.on).toBe(false);
    localStorage.setItem('tbh-connectors', '"坏"');
    expect(getChannels()).toEqual(DEFAULT_CHANNELS);
  });
});

describe('其余规则函数', () => {
  const task = (id: string, status: string, extra: Partial<AssistantTask> = {}): AssistantTask => ({ id, title: id, status, ...extra });
  it('任务转优先级：只取未完成的，标出主业务和被阻塞', () => {
    const r = tasksToPriorities([
      task('a', 'todo', { category: '2 公司重点业务' }), task('b', 'done'), task('c', 'cancelled'), task('d', 'todo', { status: 'blocked' }), task('e', 'todo', { blockedBy: ['x'] }), task('f', 'todo', { category: '个人重点业务' }),
    ]);
    expect(r.map(x => x.id)).toEqual(['a', 'd', 'e', 'f']);
    expect(r.map(x => x.isMain)).toEqual([true, false, false, false]);
    expect(r.map(x => x.blocked)).toEqual([false, true, true, false]);
  });
  it('本周进步：分别统计本周和上周完成的任务', () => {
    const ts = [task('a', 'done', { completedAt: '2026-12-01T10:00:00' }), task('b', 'done', { completedAt: '2026-11-27T10:00:00' }), task('c', 'done', { completedAt: '2026-11-20T10:00:00' }), task('d', 'done'), task('e', 'todo', { completedAt: '2026-12-01T10:00:00' })];
    expect(computeWeeklyProgress(ts, '2026-12-04')).toEqual({ completedThisWeek: 1, completedLastWeek: 1 });
    expect(startOfWeek(new Date('2026-12-06T15:00:00').getTime())).toBe(new Date(2026, 10, 30).getTime()); // 周日属于上周一（11-30）开始的那一周
    expect(startOfWeek(new Date('2026-12-04T15:00:00').getTime())).toBe(new Date(2026, 10, 30).getTime());
  });
  it('主业务分类：损坏时回到默认；正常的空格会被去掉', () => {
    expect(getMainCategories()).toEqual(['公司重点业务', '部门重点业务', 'N+1业务']);
    localStorage.setItem('tbh-main-categories', JSON.stringify([1, '  客户满意  ', '']));
    expect(getMainCategories()).toEqual(['客户满意']);
    localStorage.setItem('tbh-main-categories', '{坏');
    expect(getMainCategories()).toEqual(['公司重点业务', '部门重点业务', 'N+1业务']);
    setMainCategories(['A']);
    expect(getMainCategories()).toEqual(['A']);
  });
  it('问候设置：存储为空值、不是对象或内容不对时，回到默认设置', () => {
    localStorage.setItem('tb-greeting-settings', 'null');
    expect(getGreetingSettings()).toEqual(getGreetingSettings());
    expect(getGreetingSettings().libs.length).toBeGreaterThan(0);
    localStorage.setItem('tb-greeting-settings', '[]'); expect(getGreetingSettings().libs.length).toBeGreaterThan(0);
    localStorage.setItem('tb-greeting-settings', '{坏'); expect(getGreetingSettings().libs.length).toBeGreaterThan(0);
    localStorage.setItem('tb-greeting-settings', JSON.stringify({ libs: ['不存在的库', 1], frequency: '乱写' }));
    const s = getGreetingSettings();
    expect(s.libs).not.toContain('不存在的库'); expect(['daily', 'monday', 'always', 'off']).toContain(s.frequency);
    setGreetingSettings({ libs: ['fun'], frequency: 'always' });
    expect(getGreetingSettings()).toEqual({ libs: ['fun'], frequency: 'always' });
  });
  it('团队近况一句话', () => {
    expect(teamNewsLine(3, 12, [])).toBe('团队花园已经长出 3 片叶子（目前只统计本机的记录），本月目标 12 片。');
    expect(teamNewsLine(0, 12, [{ id: 't1', title: '交方案', when: '刚才', goalId: null, kind: 'task' }])).toBe('今天已经做成了 1 件事，最近的一件是「交方案」。');
  });
  it('进度快照：没有上次记录或记录损坏时返回空', () => {
    expect(progressDelta(null, 'g1')).toBeNull();
    expect(ensureSnapshot([{ id: 'g1', progress: 40 }], new Date('2026-12-04T10:00:00').getTime()).prev).toEqual({});
    expect(progressDelta({ weekKey: 'x', prev: {}, cur: { g1: 40 } }, 'g1')).toBeNull();
    expect(progressDelta({ weekKey: 'x', prev: { g1: 30 }, cur: {} }, 'g1')).toBe(-30);
    expect(progressDelta({ weekKey: 'x', prev: { g1: '坏' }, cur: {} } as never, 'g1')).toBeNull();
    localStorage.setItem('tbh-progress-snap', '"坏"');
    expect(weekKey(new Date('2026-12-04T10:00:00').getTime())).toBe('2026-W49');
    expect(ensureSnapshot([{ id: 'g1', progress: 40 }], new Date('2026-12-04T10:00:00').getTime()).prev).toEqual({});
  });
  it('事件总线：监听器能收到事件，一个监听器出错不影响其他；可以取消监听', () => {
    const got: string[] = [];
    const off1 = onAssistant(e => { got.push('1:' + e.type); throw new Error('故意出错'); });
    const off2 = onAssistant(e => { got.push('2:' + e.type); });
    const ev: AssistantEvent = { type: 'loop.close', goalId: 'g1', goalTitle: 'x' };
    emitAssistant(ev);
    expect(got).toEqual(['1:loop.close', '2:loop.close']);
    off1(); got.length = 0; emitAssistant(ev);
    expect(got).toEqual(['2:loop.close']);
    off2(); got.length = 0; emitAssistant(ev);
    expect(got).toEqual([]);
  });
  it('功能开关可以订阅：变化时收到通知，取消后不再收到', () => {
    let n = 0;
    const off = subscribeFeatures(() => { n++; });
    setFeature('greet', false); setFeature('greet', true);
    expect(n).toBe(2);
    off(); setFeature('greet', false);
    expect(n).toBe(2);
  });
});
