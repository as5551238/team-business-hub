import { describe, it, expect, beforeEach } from 'vitest';
import { recordGrowth, emptyGrowth, levelOf, nextLevel, pointsOfTypeOn, DAILY_CAPS, XP_RULES, unlockedRewards, growthTypeForEvent } from './growth';
import {
  startLoop, setMetric, addReading, advanceLoop, nextInfo, sustained, setImprovements, setFlags,
  daysInStage, gardenLeaves, LOOP_STAGES as STAGES, saveLoopStore,
} from './loop';
import { getPrinciples, validateTuning, scanCoordination, applyCoordination, defaultTuning, ensureDefaultAgents, createAgent } from './agents';
import { suggestAction, extractTodos, makeInboxItem, canCollect, saveChannels, DEFAULT_CHANNELS } from './inbox';
import { weekKey, ensureSnapshot, progressDelta, mainBusinessBoard } from './progressSnap';
import { helloByHour, inferContext, shouldShowGreeting, getGreetingSettings, setGreetingSettings, markGreetingSeen, pickQuote } from './greeting';

const NOW = new Date('2026-12-04T10:00:00');
beforeEach(() => localStorage.clear());

describe('成长值', () => {
  it('业务结果的成长值高于工作量', () => {
    expect(XP_RULES['loop.close'].n).toBeGreaterThan(XP_RULES['task.completed'].n);
    expect(XP_RULES['loop.verify'].kind).toBe('outcome');
    expect(XP_RULES['task.completed'].kind).toBe('workload');
  });
  it('工作量类成长值每天有上限', () => {
    let s = emptyGrowth();
    const cap = DAILY_CAPS['task.completed'] ?? 0;
    const n = Math.ceil(cap / XP_RULES['task.completed'].n) + 2;
    for (let i = 0; i < n; i++) s = recordGrowth(s, 'task.completed', NOW).state;
    expect(pointsOfTypeOn(s.events, 'task.completed', '2026-12-04')).toBe(cap);
  });
  it('达到上限后事件仍被记录，但不再计分', () => {
    let s = emptyGrowth();
    for (let i = 0; i < 6; i++) { const r = recordGrowth(s, 'task.completed', NOW); s = r.state; if (i === 5) expect(r.awarded).toBe(0); }
  });
  it('业务结果类成长值不受工作量上限影响', () => {
    let s = emptyGrowth();
    for (let i = 0; i < 6; i++) s = recordGrowth(s, 'loop.close', NOW).state;
    expect(s.xp).toBe(XP_RULES['loop.close'].n * 6);
  });
  it('等级与升级判断', () => {
    expect(levelOf(0).l).toBe(1); expect(levelOf(720).l).toBe(3);
    expect(nextLevel(719)?.l).toBe(3);
    const r = recordGrowth({ xp: 700, events: [] }, 'loop.verify', NOW);
    expect(r.leveledUp).toBe(true);
  });
  it('奖励按等级解锁', () => {
    expect(unlockedRewards(100).every(r => !r.unlocked)).toBe(true);
    expect(unlockedRewards(800).find(r => r.lv === 3)?.unlocked).toBe(true);
  });
  it('系统事件映射到成长值类型', () => {
    expect(growthTypeForEvent({ type: 'task.completed', taskId: '1', title: 'x' }, true)).toBe('task.completed.main');
    expect(growthTypeForEvent({ type: 'task.completed', taskId: '1', title: 'x' }, false)).toBe('task.completed');
    expect(growthTypeForEvent({ type: 'loop.verify', goalId: 'g', goalTitle: 'n', passed: false })).toBeNull();
  });
});

describe('业务闭环', () => {
  const metric = { name: '来料不良率', unit: 'PPM', target: 500, dir: 'down' as const, cadence: '每周', sustain: 4 };
  function tracked() { let s = startLoop({}, 'g1', '供应商质量', NOW); s = setMetric(s, 'g1', metric, NOW); return s; }

  it('没有度量不能离开计划阶段', () => {
    const s = startLoop({}, 'g1', 'x', NOW);
    expect(nextInfo(s['g1']).ok).toBe(false);
    expect(advanceLoop(s, 'g1', 'x', NOW).blocked).toContain('度量');
  });
  it('计划 → 跟踪 → 确认有效性', () => {
    let s = tracked();
    s = advanceLoop(s, 'g1', '供应商质量', NOW).store; expect(s.g1.stage).toBe('track');
    expect(nextInfo(s.g1).ok).toBe(false); // 还没有数据
    s = addReading(s, 'g1', 600, NOW);
    s = advanceLoop(s, 'g1', '供应商质量', NOW).store; expect(s.g1.stage).toBe('verify');
  });
  it('数据不够时不能下结论', () => {
    let s = tracked(); s = advanceLoop(s, 'g1', 'x', NOW).store;
    [520, 480, 450].forEach((v, i) => { s = addReading(s, 'g1', v, new Date(2026, 10, 20 + i * 7)); });
    s = advanceLoop(s, 'g1', 'x', NOW).store; expect(s.g1.stage).toBe('verify');
    const r = advanceLoop(s, 'g1', 'x', NOW);
    expect(r.blocked).toContain('还不能下结论'); expect(r.event).toBeUndefined();
  });
  it('连续 4 个周期达标 → 验证有效 → 进入关闭', () => {
    let s = tracked(); s = advanceLoop(s, 'g1', 'x', NOW).store;
    [480, 450, 430, 410].forEach((v, i) => { s = addReading(s, 'g1', v, new Date(2026, 10, 20 + i * 7)); });
    expect(sustained(s.g1)).toBe(4);
    s = advanceLoop(s, 'g1', '供应商质量', NOW).store; expect(s.g1.stage).toBe('verify');
    const r = advanceLoop(s, 'g1', '供应商质量', NOW);
    expect(r.event).toEqual({ type: 'loop.verify', passed: true });
    expect(r.store.g1.stage).toBe('close');
  });
  it('观察满一个周期仍未达标 → 判定无效 → 进入改进', () => {
    let s = startLoop({}, 'g2', 'y', NOW); s = setMetric(s, 'g2', metric, NOW); s = advanceLoop(s, 'g2', 'y', NOW).store;
    [900, 850, 800, 750].forEach((v, i) => { s = addReading(s, 'g2', v, new Date(2026, 10, 20 + i * 7)); });
    s = advanceLoop(s, 'g2', 'y', NOW).store; expect(s.g2.stage).toBe('verify');
    const r = advanceLoop(s, 'g2', 'y', NOW);
    expect(r.event?.type).toBe('loop.verify');
    expect(r.event?.type === 'loop.verify' && r.event.passed).toBe(false);
    expect(r.store.g2.stage).toBe('improve'); expect(r.store.g2.rounds).toBe(1);
  });
  it('改进阶段需要至少一项措施启动', () => {
    let s = startLoop({}, 'g3', 'z', NOW); s = setMetric(s, 'g3', metric, NOW);
    s = { ...s, g3: { ...s.g3, stage: 'improve' } };
    expect(nextInfo(s.g3).ok).toBe(false);
    s = setImprovements(s, 'g3', [{ what: '第一步', status: '进行中' }], NOW);
    expect(nextInfo(s.g3).ok).toBe(true);
  });
  it('关闭需要四个条件全部满足', () => {
    let s = tracked(); s = { ...s, g1: { ...s.g1, stage: 'close', verifications: [{ date: '2026-12-01', passed: true, text: 'ok' }] } };
    [480, 450, 430, 410].forEach((v, i) => { s = addReading(s, 'g1', v, new Date(2026, 10, 20 + i * 7)); });
    expect(nextInfo(s.g1).ok).toBe(false); // 未标准化、未确认
    s = setFlags(s, 'g1', { standardized: true }); expect(nextInfo(s.g1).ok).toBe(false);
    s = setFlags(s, 'g1', { ownerOk: true }); expect(nextInfo(s.g1).ok).toBe(true);
    const r = advanceLoop(s, 'g1', 'x', NOW);
    expect(r.event?.type).toBe('loop.close'); expect(r.store.g1.stage).toBe('done');
  });
  it('六个阶段齐全；停滞天数可计算', () => {
    expect(STAGES.map(x => x.k)).toEqual(['plan', 'track', 'verify', 'improve', 'retrack', 'close']);
    const s = tracked();
    expect(daysInStage(s.g1, '2026-12-06')).toBe(2);
  });
  it('团队花园统计本月的闭环节点', () => {
    let s = tracked();
    s = advanceLoop(s, 'g1', 'x', NOW).store;
    expect(gardenLeaves(s, '2026-12-04')).toBe(1);
    expect(gardenLeaves(s, '2027-01-04')).toBe(0);
  });
  it('状态不写入目标本身（只存在助手层的存储里）', () => {
    saveLoopStore(tracked());
    expect(localStorage.getItem('tbh-loop-state')).not.toBeNull();
    expect(localStorage.getItem('tbh-loop-state')).not.toContain('leaderId');
  });
});

describe('Agent 协作规则', () => {
  it('默认有六条团队原则', () => { expect(getPrinciples()).toHaveLength(6); });
  it('个人微调不能关闭「先确认后执行」', () => {
    const v = validateTuning({ skipConfirm: true });
    expect(v.ok).toBe(false); expect(v.violations[0].principle).toBe('先确认后执行');
  });
  it('个人微调不能让 Agent 评价人', () => {
    expect(validateTuning({ ratePeople: true }).ok).toBe(false);
  });
  it('正常的微调可以通过', () => {
    expect(validateTuning({ style: '详细说明', proactivity: '仅提醒' }).ok).toBe(true);
  });
  it('首次使用会建立团队 Agent 和本人的伙伴', () => {
    const a = ensureDefaultAgents('u1', '张三', '质量经理');
    expect(a.filter(x => x.tier === 'team')).toHaveLength(1);
    expect(a.find(x => x.tier === 'personal')?.ownerUserId).toBe('u1');
    expect(ensureDefaultAgents('u1', '张三', '质量经理')).toHaveLength(a.length); // 不重复创建
  });
  it('可以创建新的 Agent，并带上默认配置', () => {
    const a = createAgent({ tier: 'personal', name: '新伙伴', role: 'SQE', ownerUserId: 'u2', tuning: defaultTuning('SQE') });
    expect(a.find(x => x.ownerUserId === 'u2')?.tuning.focus).toContain('供应商');
  });
  it('团队 Agent 能发现停滞超过 30 天的业务，并给出三步方案', () => {
    let s = startLoop({}, 'g1', '过程审核', new Date('2026-10-01T00:00:00'));
    s = { ...s, g1: { ...s.g1, stage: 'improve', improvements: [{ what: '现场直接建任务', status: '进行中' }] } };
    const p = scanCoordination(s, id => id, '2026-12-04');
    expect(p).toHaveLength(1); expect(p[0].steps).toHaveLength(3);
    expect(p[0].reason).toContain('停滞');
  });
  it('人确认后，方案写入业务，停滞重新计时', () => {
    let s = startLoop({}, 'g1', '过程审核', new Date('2026-10-01T00:00:00'));
    s = { ...s, g1: { ...s.g1, stage: 'improve', improvements: [{ what: '现场直接建任务', status: '进行中' }] } };
    const p = scanCoordination(s, id => id, '2026-12-04')[0];
    const n = applyCoordination(s, p, NOW);
    expect(n.g1.improvements).toHaveLength(3); expect(daysInStage(n.g1, '2026-12-04')).toBe(0);
    expect(scanCoordination(n, id => id, '2026-12-04')).toHaveLength(0);
  });
});

describe('外部信息的处理建议', () => {
  const goals = [{ id: 'g1', name: '供应商来料质量提升' }, { id: 'g2', name: 'CNAS 认可申请' }];
  it('有需要去做的事 → 转为任务', () => {
    const s = suggestAction('请周五前确认供应商来料质量提升的审核报告', goals);
    expect(s.action).toBe('task'); expect(s.goalName).toBe('供应商来料质量提升');
  });
  it('会议内容 → 提取待办', () => {
    const s = suggestAction('周会纪要：张三负责跟进模温监控；需要李四完成审核', goals);
    expect(s.action).toBe('todos'); expect(s.todos?.length).toBe(2);
  });
  it('涉及时间变化 → 设提醒', () => {
    expect(suggestAction('CNAS 认可申请的客户审核调整到下周三', goals).action).toBe('reminder');
  });
  it('参考信息 → 存为笔记', () => {
    expect(suggestAction('分享一篇关于质量意识的文章', goals).action).toBe('note');
  });
  it('提取待办时排除过短或无关的句子', () => {
    expect(extractTodos('今天天气不错。\n@张三 负责准备培训材料。')).toEqual(['@张三 负责准备培训材料']);
  });
  it('生成待处理项时带上来源和接收时间', () => {
    const it = makeInboxItem('email', '客户审核调整', '客户审核调整到下周三', goals, NOW);
    expect(it.source).toBe('email'); expect(it.done).toBe(false); expect(it.receivedAt).toBe(NOW.toISOString());
  });
  it('渠道关闭后不再收集该来源（个人渠道默认关闭，打开后才收集）', () => {
    expect(canCollect('photo')).toBe(false); // 相册属于个人账号渠道，默认关闭
    saveChannels(DEFAULT_CHANNELS.map(c => ({ ...c, on: true })));
    expect(canCollect('photo')).toBe(true);
    saveChannels(DEFAULT_CHANNELS.map(c => c.k === '手机相册与拍照' ? { ...c, on: false } : c));
    expect(canCollect('photo')).toBe(false);
  });
});

describe('进度快照', () => {
  it('同一周内更新当前值，保留上周值', () => {
    const a = ensureSnapshot([{ id: 'g1', progress: 10 }], new Date('2026-12-01T09:00:00').getTime());
    expect(progressDelta(a, 'g1')).toBeNull(); // 第一周没有上周数据
    const b = ensureSnapshot([{ id: 'g1', progress: 18 }], new Date('2026-12-03T09:00:00').getTime());
    expect(b.cur.g1).toBe(18); expect(progressDelta(b, 'g1')).toBeNull();
  });
  it('进入新的一周后可以算出本周变化', () => {
    ensureSnapshot([{ id: 'g1', progress: 10 }], new Date('2026-12-01T09:00:00').getTime());
    const b = ensureSnapshot([{ id: 'g1', progress: 18 }], new Date('2026-12-08T09:00:00').getTime());
    expect(progressDelta(b, 'g1')).toBe(8);
  });
  it('周标识以周一为起点', () => {
    expect(weekKey(new Date('2026-12-07T09:00:00').getTime())).toBe(weekKey(new Date('2026-12-13T09:00:00').getTime()));
    expect(weekKey(new Date('2026-12-06T09:00:00').getTime())).not.toBe(weekKey(new Date('2026-12-07T09:00:00').getTime()));
  });
  it('团队主业务看板只汇总属于主业务的目标', () => {
    const rows = mainBusinessBoard([
      { id: '1', title: 'a', progress: 40, category: '2 公司重点业务', leaderId: 'u1' },
      { id: '2', title: 'b', progress: 60, category: '2 公司重点业务', leaderId: 'u2', supporterIds: ['u1'] },
      { id: '3', title: 'c', progress: 90, category: '4 个人重点业务' },
    ]);
    expect(rows).toHaveLength(1); expect(rows[0].progress).toBe(50); expect(rows[0].members).toBe(2);
    expect(rows[0].delta).toBeNull(); // 没有进度快照时不显示变化
  });
  it('团队主业务看板用进度快照显示「较上次记录」的平均变化', () => {
    const goals = [
      { id: '1', title: 'a', progress: 45, category: '2 公司重点业务' },
      { id: '2', title: 'b', progress: 55, category: '2 公司重点业务' },
      { id: '3', title: 'c', progress: 90, category: '4 个人重点业务' },
    ];
    // 上次记录：a 为 40、b 为 65；c 不属于主业务，不参与
    const snap = { weekKey: '2026-W49', prev: { '1': 40, '2': 65, '3': 10 }, cur: { '1': 45, '2': 55, '3': 90 } };
    const rows = mainBusinessBoard(goals, snap);
    expect(rows).toHaveLength(1);
    expect(rows[0].delta).toBe(-2); // (+5 − 10) / 2
    // 只有部分目标有上次记录时，按有记录的那些计算
    expect(mainBusinessBoard(goals, { ...snap, prev: { '1': 40 } })[0].delta).toBe(5);
  });
});

describe('开场问候', () => {
  it('问候语随时段变化，不会在晚上说「早上好」', () => {
    expect(helloByHour(5)).toBe('夜深了');
    expect(helloByHour(9)).toBe('早上好');
    expect(helloByHour(13)).toBe('中午好');
    expect(helloByHour(15)).toBe('下午好');
    expect(helloByHour(22)).toBe('晚上好');
  });
  it('默认每天只显示一次，关闭后当天不再出现；选「每次打开」则总是显示', () => {
    const s = getGreetingSettings();
    const today = '2026-12-04';
    expect(shouldShowGreeting(s, today, 5)).toBe(true);
    markGreetingSeen(today);
    expect(shouldShowGreeting(s, today, 5)).toBe(false);
    expect(shouldShowGreeting({ ...s, frequency: 'always' }, today, 5)).toBe(true);
    expect(shouldShowGreeting({ ...s, frequency: 'off' }, today, 5)).toBe(false);
  });
  it('当天情况决定语境：逾期多 → 忙乱；有做成的事 → 顺利', () => {
    expect(inferContext({ overdue: 4, weekday: 3 })).toBe('busy');
    expect(inferContext({ overdue: 0, winsToday: 2, weekday: 3 })).toBe('smooth');
    expect(inferContext({ overdue: 0, weekday: 1 })).toBe('monday');
    expect(inferContext({ overdue: 0, weekday: 5 })).toBe('friday');
  });
  it('只从已启用的内容库里选；全部关闭时返回空（不显示问候语）', () => {
    setGreetingSettings({ libs: ['fun'], frequency: 'always' });
    expect(pickQuote(getGreetingSettings(), 'usual', 0)?.lib).toBe('fun');
    // 内容库全空时直接传入空库（设置读取时空列表会回退为默认全开）
    expect(pickQuote({ libs: [], frequency: 'always' }, 'usual', 0)).toBeNull();
  });
});
