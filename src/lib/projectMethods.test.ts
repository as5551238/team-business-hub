import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  PROJECT_METHOD_PREFIX, projectMethodKey,
  getMethodState, applyMethod, toggleStep, markShared,
  isClosedState, isProjectClosed, closeProject, clearMethod,
  setReviewNote, markReviewDismissed, markSpreadGenerated,
  PROJECT_SPC_PREFIX, projectSpcKey, getSpcHints, markSpcTaskGenerated, markSpcObserved,
  investigationTaskPayload, preventionTaskPayload,
  INVESTIGATION_DUE_DAYS, PREVENTION_DUE_DAYS, PARTNER_CONFIRMED,
  todayKey, addDays, type PartnerTaskPayload,
} from './projectMethods';
import { getMethod, isEightD, isStepDone, type Method } from './methods';

const P1 = 'p_1001';
const P2 = 'p_1002';
const EIGHT_D = getMethod('8d') as Method;
const PDCA = getMethod('pdca') as Method;

/** 某个方法里第 index 步是否已勾选的快捷写法 */
const only = (method: Method, doneCodes: string[]) => method.steps.map(step => doneCodes.includes(step.code));

/** 直接往存储里写一份进度（用来快速摆好前提） */
function seed(projectId: string, methodId: string, done: boolean[], extra: Record<string, unknown> = {}) {
  localStorage.setItem(projectMethodKey(projectId), JSON.stringify({ methodId, done, shared: false, closed: false, ...extra }));
}

/** 通过界面上的操作把某些步骤勾选上 */
function check(projectId: string, method: Method, doneCodes: string[]) {
  method.steps.forEach((step, index) => { if (doneCodes.includes(step.code)) toggleStep(projectId, index); });
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('存储方式', () => {
  it('没有使用方法的项目：读不到进度，也不算已闭环', () => {
    expect(getMethodState(P1)).toBeNull();
    expect(isProjectClosed(P1)).toBe(false);
    expect(closeProject(P1)).toBe(false);
  });

  it('key 以 tbh-project-method- 开头，并带项目 id', () => {
    expect(PROJECT_METHOD_PREFIX).toBe('tbh-project-method-');
    expect(projectMethodKey(P1)).toBe(`tbh-project-method-${P1}`);
    applyMethod(P1, '8d');
    expect(Object.keys(localStorage)).toEqual([`tbh-project-method-${P1}`]);
    expect(localStorage.getItem(projectMethodKey(P1))).toContain('"methodId":"8d"');
  });

  it('不同项目的方法进度互不影响', () => {
    applyMethod(P1, '8d');
    applyMethod(P2, 'pdca');
    toggleStep(P1, 0);
    expect(getMethodState(P1)).toMatchObject({ methodId: '8d', done: [true, false, false, false, false, false, false, false] });
    expect(getMethodState(P2)).toMatchObject({ methodId: 'pdca', done: [false, false, false, false] });
    expect(getMethodState('p_other')).toBeNull();
  });
});

describe('applyMethod 指定方法', () => {
  it('初始化：所有步骤未完成，经验未沉淀，未闭环；返回值与读出的一致', () => {
    const state = applyMethod(P1, 'pdca');
    expect(state).toEqual({ methodId: 'pdca', done: [false, false, false, false], shared: false, closed: false });
    expect(getMethodState(P1)).toEqual(state);
  });

  it('8D 初始化为 8 步', () => {
    expect(applyMethod(P1, '8d')).toEqual({ methodId: '8d', done: Array(8).fill(false), shared: false, closed: false });
  });

  it('方法不存在或项目 id 为空时什么都不做', () => {
    expect(applyMethod(P1, 'nope')).toBeNull();
    expect(applyMethod('', 'pdca')).toBeNull();
    expect(localStorage.length).toBe(0);
    expect(getMethodState(P1)).toBeNull();
  });

  it('重新指定方法（换方法，或同一种方法再来一轮）会从头开始', () => {
    applyMethod(P1, '8d');
    toggleStep(P1, 0);
    markShared(P1);
    expect(getMethodState(P1)).toMatchObject({ shared: true, done: [true, false, false, false, false, false, false, false] });

    // 换成 PDCA：步骤数跟着变，之前的进度不带过来
    expect(applyMethod(P1, 'pdca')).toEqual({ methodId: 'pdca', done: [false, false, false, false], shared: false, closed: false });
    expect(getMethodState(P1)).toMatchObject({ methodId: 'pdca', shared: false });

    // 同一种方法再来一轮
    toggleStep(P1, 3);
    applyMethod(P1, 'pdca');
    expect(getMethodState(P1)?.done).toEqual([false, false, false, false]);
  });
});

describe('toggleStep 勾选步骤 与 markShared 沉淀经验', () => {
  it('勾选后读回是一致的，再点一次取消勾选', () => {
    applyMethod(P1, 'pdca');
    expect(toggleStep(P1, 1)).toMatchObject({ done: [false, true, false, false] });
    expect(getMethodState(P1)?.done).toEqual([false, true, false, false]);
    expect(toggleStep(P1, 1)).toMatchObject({ done: [false, false, false, false] });
    expect(getMethodState(P1)?.done).toEqual([false, false, false, false]);
  });

  it('序号无效时不改变进度', () => {
    applyMethod(P1, 'pdca');
    toggleStep(P1, 0);
    const before = getMethodState(P1);
    for (const bad of [-1, 4, 100, 1.5, NaN]) {
      expect(toggleStep(P1, bad)).toEqual(before);
    }
    expect(getMethodState(P1)).toEqual(before);
    expect(JSON.parse(localStorage.getItem(projectMethodKey(P1)) || '{}').done).toEqual([true, false, false, false]);
  });

  it('项目没有使用方法时操作无效，返回 null，不报错', () => {
    expect(toggleStep('nope', 0)).toBeNull();
    expect(markShared('nope')).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it('markShared 把经验标为已沉淀，重复调用保持不变', () => {
    applyMethod(P1, '8d');
    expect(markShared(P1)).toMatchObject({ shared: true });
    expect(getMethodState(P1)?.shared).toBe(true);
    expect(markShared(P1)).toEqual(getMethodState(P1));
  });

  it('标记沉淀经验不会改动步骤进度', () => {
    applyMethod(P1, '8d');
    toggleStep(P1, 5);
    markShared(P1);
    expect(getMethodState(P1)?.done).toEqual(only(EIGHT_D, ['D6']));
  });
});

describe('闭环判定', () => {
  it('普通方法：步骤全部完成后才能标记为已闭环', () => {
    applyMethod(P1, 'pdca');
    check(P1, PDCA, ['P', 'D', 'C']);
    expect(closeProject(P1)).toBe(false);
    expect(isProjectClosed(P1)).toBe(false);
    expect(getMethodState(P1)?.closed).toBe(false);

    toggleStep(P1, 3);
    expect(closeProject(P1)).toBe(true);
    expect(isProjectClosed(P1)).toBe(true);
    expect(getMethodState(P1)).toMatchObject({ closed: true, done: [true, true, true, true] });
  });

  it('8D：D6、D7 完成并且经验已沉淀后才能闭环', () => {
    applyMethod(P1, '8d');
    check(P1, EIGHT_D, ['D6', 'D7']);
    expect(closeProject(P1)).toBe(false);
    markShared(P1);
    expect(isProjectClosed(P1)).toBe(false); // 还需要点「标记为已闭环」
    expect(closeProject(P1)).toBe(true);
    expect(isProjectClosed(P1)).toBe(true);
  });

  it('8D：步骤全部完成但没有沉淀经验，不能闭环', () => {
    applyMethod(P1, '8d');
    check(P1, EIGHT_D, ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8']);
    expect(closeProject(P1)).toBe(false);
    expect(getMethodState(P1)?.closed).toBe(false);
  });

  it('闭环条件不满足时，标记闭环不会改动任何进度', () => {
    seed(P1, 'pdca', [true, false, false, false]);
    const before = localStorage.getItem(projectMethodKey(P1));
    expect(closeProject(P1)).toBe(false);
    expect(localStorage.getItem(projectMethodKey(P1))).toBe(before);
  });

  it('闭环后取消勾选闭环条件里的步骤，项目自动回到未闭环；重新勾选后恢复', () => {
    seed(P1, '8d', only(EIGHT_D, ['D6', 'D7']), { shared: true });
    expect(closeProject(P1)).toBe(true);
    const d7 = EIGHT_D.steps.findIndex(step => step.code === 'D7');
    toggleStep(P1, d7);
    expect(isProjectClosed(P1)).toBe(false);
    expect(isClosedState(getMethod('8d'), getMethodState(P1))).toBe(false);
    toggleStep(P1, d7);
    expect(isProjectClosed(P1)).toBe(true);
  });

  it('闭环后勾选或取消与闭环条件无关的步骤，仍然是已闭环', () => {
    seed(P1, '8d', only(EIGHT_D, ['D6', 'D7']), { shared: true });
    closeProject(P1);
    toggleStep(P1, 1); // D2 不在闭环条件里
    expect(isProjectClosed(P1)).toBe(true);
    toggleStep(P1, 1);
    expect(isProjectClosed(P1)).toBe(true);
  });

  it('清除方法后不再是已闭环', () => {
    applyMethod(P1, 'retro');
    check(P1, getMethod('retro') as Method, ['1', '2', '3', '4']);
    expect(closeProject(P1)).toBe(true);
    clearMethod(P1);
    expect(isProjectClosed(P1)).toBe(false);
    expect(getMethodState(P1)).toBeNull();
  });
});

describe('clearMethod 清除方法', () => {
  it('清除后读不到进度，存储里的 key 也被移除', () => {
    applyMethod(P1, '8d');
    toggleStep(P1, 0);
    clearMethod(P1);
    expect(getMethodState(P1)).toBeNull();
    expect(localStorage.getItem(projectMethodKey(P1))).toBeNull();
    // 清除之后可以重新指定
    expect(applyMethod(P1, 'pdca')?.methodId).toBe('pdca');
  });

  it('清除没有使用方法的项目或空 id 不报错', () => {
    expect(() => clearMethod('nope')).not.toThrow();
    expect(() => clearMethod('')).not.toThrow();
    expect(localStorage.length).toBe(0);
  });
});

describe('损坏数据容错', () => {
  it('内容不是合法 JSON：当作没有使用方法，之后仍可重新指定', () => {
    localStorage.setItem(projectMethodKey(P1), '{坏的');
    expect(getMethodState(P1)).toBeNull();
    expect(isProjectClosed(P1)).toBe(false);
    expect(applyMethod(P1, '8d')?.methodId).toBe('8d');
  });

  it('内容不是对象：当作没有使用方法', () => {
    for (const bad of ['[]', 'null', '"文字"', '42', 'true']) {
      localStorage.setItem(projectMethodKey(P1), bad);
      expect(getMethodState(P1)).toBeNull();
    }
    localStorage.setItem(projectMethodKey(P1), '');
    expect(getMethodState(P1)).toBeNull();
  });

  it('记录的方法不存在：当作没有使用方法', () => {
    seed(P1, 'nope', [true, true], { shared: true, closed: true });
    expect(getMethodState(P1)).toBeNull();
    expect(isProjectClosed(P1)).toBe(false);
    expect(toggleStep(P1, 0)).toBeNull();
    localStorage.setItem(projectMethodKey(P1), JSON.stringify({ done: [true] }));
    expect(getMethodState(P1)).toBeNull();
  });

  it('进度里的值有问题：非 true 的一律按未完成、未沉淀、未闭环处理', () => {
    seed(P1, 'pdca', [true, 1, 'yes', null] as unknown as boolean[], { shared: 'yes', closed: 1 });
    expect(getMethodState(P1)).toEqual({ methodId: 'pdca', done: [true, false, false, false], shared: false, closed: false });
  });

  it('进度比步骤少或多：以方法的步骤数为准', () => {
    seed(P1, 'pdca', [true, true]);
    expect(getMethodState(P1)?.done).toEqual([true, true, false, false]);
    seed(P1, 'pdca', [true, true, true, true, true, true]);
    expect(getMethodState(P1)?.done).toEqual([true, true, true, true]);
    expect(isProjectClosed(P1)).toBe(false); // closed 没有标记过
    seed(P1, 'pdca', [], { shared: 1 });
    expect(getMethodState(P1)).toMatchObject({ done: [false, false, false, false], shared: false });
  });

  it('localStorage 不可读取时不报错，按没有使用方法处理', () => {
    applyMethod(P1, '8d');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(getMethodState(P1)).toBeNull();
    expect(isProjectClosed(P1)).toBe(false);
    expect(closeProject(P1)).toBe(false);
    expect(toggleStep(P1, 0)).toBeNull();
  });

  it('localStorage 不可写入时不报错，本次调用仍然拿到更新后的进度', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceeded'); });
    expect(applyMethod(P1, 'pdca')).toEqual({ methodId: 'pdca', done: [false, false, false, false], shared: false, closed: false });
    expect(localStorage.length).toBe(0);
  });

  it('localStorage 不可删除时清除方法不报错', () => {
    applyMethod(P1, 'pdca');
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(() => clearMethod(P1)).not.toThrow();
  });
});

describe('伙伴相关的记录不影响原有进度', () => {
  it('没有伙伴相关的记录时，存储格式与原来完全一样', () => {
    applyMethod(P1, '8d');
    expect(JSON.parse(localStorage.getItem(projectMethodKey(P1)) || '{}')).toEqual({
      methodId: '8d', done: Array(8).fill(false), shared: false, closed: false,
    });
    expect(Object.keys(getMethodState(P1) ?? {})).toEqual(['methodId', 'done', 'shared', 'closed']);
  });

  it('补充说明、保持现状、横向展开的记录都不会改动步骤进度和闭环状态', () => {
    seed(P1, '8d', only(EIGHT_D, ['D4', 'D6', 'D7']), { shared: true });
    closeProject(P1);
    setReviewNote(P1, '夹具定位面磨损，为什么没有在点检中发现');
    markReviewDismissed(P1);
    markSpreadGenerated(P1, ['p_2001']);
    expect(getMethodState(P1)).toMatchObject({ done: only(EIGHT_D, ['D4', 'D6', 'D7']), shared: true, closed: true });
    expect(isProjectClosed(P1)).toBe(true);
  });
});

describe('复核助手', () => {
  it('isStepDone 按步骤代号判断某一步是否完成（复核提示看的是 D4「根因分析」）', () => {
    expect(isEightD(EIGHT_D)).toBe(true);
    expect(isEightD(PDCA)).toBe(false);
    expect(isEightD(undefined)).toBe(false);

    applyMethod(P1, '8d');
    expect(isStepDone(EIGHT_D, getMethodState(P1), 'D4')).toBe(false);
    toggleStep(P1, EIGHT_D.steps.findIndex(step => step.code === 'D4'));
    expect(isStepDone(EIGHT_D, getMethodState(P1), 'D4')).toBe(true);
    // 其他步骤完成不算；方法里没有这个代号、进度有问题时按未完成处理
    expect(isStepDone(EIGHT_D, getMethodState(P1), 'D3')).toBe(false);
    expect(isStepDone(PDCA, getMethodState(P1), 'D4')).toBe(false);
    expect(isStepDone(EIGHT_D, null, 'D4')).toBe(false);
    expect(isStepDone(EIGHT_D, { done: 'yes' as unknown as boolean[], shared: false }, 'D4')).toBe(false);
    expect(isStepDone(EIGHT_D, { done: [true, true, true, 1] as unknown as boolean[], shared: false }, 'D4')).toBe(false);
  });

  it('补充说明：去掉首尾空白后保存，读出来一致', () => {
    applyMethod(P1, '8d');
    expect(setReviewNote(P1, '  夹具定位面磨损，为什么没有在点检中发现  ')).toMatchObject({
      reviewNote: '夹具定位面磨损，为什么没有在点检中发现',
    });
    expect(getMethodState(P1)?.reviewNote).toBe('夹具定位面磨损，为什么没有在点检中发现');
  });

  it('补充说明可以修改，也可以清空后回到提示状态', () => {
    applyMethod(P1, '8d');
    setReviewNote(P1, '第一次');
    expect(setReviewNote(P1, '第二次')?.reviewNote).toBe('第二次');
    expect(setReviewNote(P1, '   ')?.reviewNote).toBeUndefined();
    expect(getMethodState(P1)).not.toHaveProperty('reviewNote');
    expect(localStorage.getItem(projectMethodKey(P1))).not.toContain('reviewNote');
  });

  it('没有补充过说明时，空内容不会写入存储', () => {
    applyMethod(P1, '8d');
    const before = localStorage.getItem(projectMethodKey(P1));
    expect(setReviewNote(P1, '')).toEqual(getMethodState(P1));
    expect(localStorage.getItem(projectMethodKey(P1))).toBe(before);
  });

  it('「保持现状」记为已处理，重复点击保持不变', () => {
    applyMethod(P1, '8d');
    expect(markReviewDismissed(P1)).toMatchObject({ reviewDismissed: true });
    expect(getMethodState(P1)?.reviewDismissed).toBe(true);
    expect(markReviewDismissed(P1)).toEqual(getMethodState(P1));
  });

  it('项目没有使用方法时操作无效，返回 null，不报错', () => {
    expect(setReviewNote('nope', '说明')).toBeNull();
    expect(markReviewDismissed('nope')).toBeNull();
    expect(markSpreadGenerated('nope', ['p_2001'])).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it('重新指定方法（或同一方法再来一轮）后，复核和横向展开的记录从头开始', () => {
    applyMethod(P1, '8d');
    setReviewNote(P1, '说明');
    markReviewDismissed(P1);
    markSpreadGenerated(P1, ['p_2001']);
    applyMethod(P1, '8d');
    expect(getMethodState(P1)).toEqual({ methodId: '8d', done: Array(8).fill(false), shared: false, closed: false });
  });

  it('存储里的值有问题时按没有处理过：非字符串的说明、非 true 的忽略标记都不认', () => {
    seed(P1, '8d', only(EIGHT_D, ['D4']), { reviewNote: 42, reviewDismissed: 'yes', spreadGenerated: 'p_2001' });
    expect(getMethodState(P1)).not.toHaveProperty('reviewNote');
    expect(getMethodState(P1)).not.toHaveProperty('reviewDismissed');
    expect(getMethodState(P1)).not.toHaveProperty('spreadGenerated');
    seed(P1, '8d', only(EIGHT_D, ['D4']), { reviewNote: '   ' });
    expect(getMethodState(P1)).not.toHaveProperty('reviewNote');
  });
});

describe('横向展开：已经生成过预防任务的项目', () => {
  it('记下项目 id，重复的只记一次，多次生成会累加', () => {
    applyMethod(P1, '8d');
    expect(markSpreadGenerated(P1, ['p_2001', 'p_2002', 'p_2001'])).toMatchObject({ spreadGenerated: ['p_2001', 'p_2002'] });
    expect(getMethodState(P1)?.spreadGenerated).toEqual(['p_2001', 'p_2002']);
    markSpreadGenerated(P1, ['p_2003']);
    expect(getMethodState(P1)?.spreadGenerated).toEqual(['p_2001', 'p_2002', 'p_2003']);
    // 都已经记过的再记一次：进度不变
    expect(markSpreadGenerated(P1, ['p_2002'])).toEqual(getMethodState(P1));
  });

  it('没有传入任何项目 id（或都不是字符串）时不改变进度', () => {
    applyMethod(P1, '8d');
    const before = localStorage.getItem(projectMethodKey(P1));
    expect(markSpreadGenerated(P1, [])).not.toHaveProperty('spreadGenerated');
    expect(markSpreadGenerated(P1, [1, null] as unknown as string[])).not.toHaveProperty('spreadGenerated');
    expect(localStorage.getItem(projectMethodKey(P1))).toBe(before);
  });

  it('存储列表里有问题的值会被丢掉；不是列表时按没有记录', () => {
    seed(P1, '8d', [], { spreadGenerated: ['p_2001', 2, null, 'p_2001'] });
    expect(getMethodState(P1)?.spreadGenerated).toEqual(['p_2001']);
    seed(P1, '8d', [], { spreadGenerated: 'p_2001' });
    expect(getMethodState(P1)).not.toHaveProperty('spreadGenerated');
  });
});

describe('SPC 跟踪：对「超出控制限」提示的处理记录', () => {
  it('单独用一个 key 保存，不同项目互不影响', () => {
    expect(PROJECT_SPC_PREFIX).toBe('tbh-project-spc-');
    markSpcTaskGenerated(P1, 't1', 'r1');
    expect(Object.keys(localStorage)).toEqual([`tbh-project-spc-${P1}`]);
    expect(getSpcHints(P2)).toEqual({ generated: {}, observed: {} });
  });

  it('没有记录时两项都是空对象', () => {
    expect(getSpcHints(P1)).toEqual({ generated: {}, observed: {} });
    expect(getSpcHints('')).toEqual({ generated: {}, observed: {} });
  });

  it('生成过调查任务的记录按任务分组记下，重复标记不会重复记', () => {
    const hints = markSpcTaskGenerated(P1, 't1', 'r1');
    expect(hints).toEqual({ generated: { t1: ['r1'] }, observed: {} });
    expect(getSpcHints(P1)).toEqual(hints);
    expect(markSpcTaskGenerated(P1, 't1', 'r1')).toEqual(hints);
    markSpcTaskGenerated(P1, 't1', 'r2');
    markSpcTaskGenerated(P1, 't2', 'r9');
    expect(getSpcHints(P1)).toEqual({ generated: { t1: ['r1', 'r2'], t2: ['r9'] }, observed: {} });
  });

  it('「先观察」与「已生成」分开记录，互不影响', () => {
    markSpcTaskGenerated(P1, 't1', 'r1');
    markSpcObserved(P1, 't1', 'r2');
    expect(getSpcHints(P1)).toEqual({ generated: { t1: ['r1'] }, observed: { t1: ['r2'] } });
    // 同一条记录先生成、再观察：两边各记一次
    markSpcObserved(P1, 't1', 'r1');
    expect(getSpcHints(P1)).toEqual({ generated: { t1: ['r1'] }, observed: { t1: ['r2', 'r1'] } });
  });

  it('项目没有使用方法时也可以记录（SPC 跟踪不依赖方法）', () => {
    expect(getMethodState(P1)).toBeNull();
    markSpcObserved(P1, 't1', 'r1');
    expect(getMethodState(P1)).toBeNull();
    expect(getSpcHints(P1).observed).toEqual({ t1: ['r1'] });
  });

  it('项目 id、任务 id 或记录 id 为空时不记录', () => {
    expect(markSpcTaskGenerated(P1, 't1', '')).toEqual({ generated: {}, observed: {} });
    expect(markSpcTaskGenerated(P1, '', 'r1')).toEqual({ generated: {}, observed: {} });
    expect(markSpcObserved('', 't1', 'r1')).toEqual({ generated: {}, observed: {} });
    expect(localStorage.length).toBe(0);
  });

  it('内容损坏时按没有记录处理，不报错', () => {
    localStorage.setItem(projectSpcKey(P1), '{坏的');
    expect(getSpcHints(P1)).toEqual({ generated: {}, observed: {} });
    for (const bad of ['[]', 'null', '"文字"', '42']) {
      localStorage.setItem(projectSpcKey(P1), bad);
      expect(getSpcHints(P1)).toEqual({ generated: {}, observed: {} });
    }
    // 结构对但值有问题：只留下字符串
    localStorage.setItem(projectSpcKey(P1), JSON.stringify({ generated: { t1: ['r1', 2, null], t2: 'r9', t3: [] }, observed: '坏数据' }));
    expect(getSpcHints(P1)).toEqual({ generated: { t1: ['r1'] }, observed: {} });
  });

  it('localStorage 不可读写时不报错', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(getSpcHints(P1)).toEqual({ generated: {}, observed: {} });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceeded'); });
    // 读不出来时按没有记录处理，本次调用返回值里带有这次标记的内容
    expect(markSpcObserved(P1, 't1', 'r1')).toEqual({ generated: {}, observed: { t1: ['r1'] } });
  });
});

describe('伙伴生成的任务', () => {
  const TODAY = '2026-12-08';
  /** 两种任务都一样的公共字段：除了标题、描述、截止日期 */
  const BASE: Partial<PartnerTaskPayload> = {
    projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'high', leaderId: 'u1',
    supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, reminderDate: null, completedAt: null,
    subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
    discussionThreadId: null, summary: '', teamId: '',
  };

  it('本地日历日按本地时间取年月日，并可以加减天数', () => {
    expect(todayKey(new Date(2026, 0, 2, 0, 5))).toBe('2026-01-02');
    expect(todayKey(new Date(2026, 11, 31, 23, 55))).toBe('2026-12-31');
    expect(addDays('2026-12-08', 7)).toBe('2026-12-15');
    expect(addDays('2026-12-28', 7)).toBe('2027-01-04');
    expect(addDays('2026-02-26', 7)).toBe('2026-03-05');
    expect(addDays('2026-12-08', -7)).toBe('2026-12-01');
    expect(addDays('不是日期', 7)).toBe('不是日期');
  });

  it('调查任务：标题、负责人、当天截止、优先级为高，描述说明来源并写明经本人确认', () => {
    const payload = investigationTaskPayload({
      projectTitle: '降低螺丝不良', taskTitle: '每日不良率跟踪', recordIndex: 2, value: 10.9, leaderId: 'u1', today: TODAY,
    });
    expect(INVESTIGATION_DUE_DAYS).toBe(0);
    expect(payload.title).toBe('调查：每日不良率跟踪 第 3 个记录超限的原因');
    expect(payload.dueDate).toBe(TODAY);
    expect(payload.description).toBe(
      `${PARTNER_CONFIRMED}\n来源：项目「降低螺丝不良」的任务「每日不良率跟踪」第 3 个跟踪记录，数值 10.9，超出了控制限。请查一查过程里是否出现了特殊原因。`,
    );
    expect(payload).toMatchObject(BASE);
  });

  it('预防任务：标题、7 天后截止、优先级为高，描述写明来源项目和要用到的项目', () => {
    const payload = preventionTaskPayload({ sourceTitle: '降低螺丝不良', targetTitle: '降低销轴不良', leaderId: 'u1', today: TODAY });
    expect(PREVENTION_DUE_DAYS).toBe(7);
    expect(payload.title).toBe('预防：借鉴「降低螺丝不良」的经验');
    expect(payload.dueDate).toBe('2026-12-15');
    expect(payload.description).toContain(PARTNER_CONFIRMED);
    expect(payload.description).toContain('来源：借鉴项目「降低螺丝不良」的经验');
    expect(payload.description).toContain('横向展开到项目「降低销轴不良」');
    expect(payload).toMatchObject(BASE);
  });
});
