import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  PROJECT_METHOD_PREFIX, projectMethodKey,
  getMethodState, applyMethod, toggleStep, markShared,
  isClosedState, isProjectClosed, closeProject, clearMethod,
} from './projectMethods';
import { getMethod, type Method } from './methods';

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
