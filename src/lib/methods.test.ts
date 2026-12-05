import { describe, it, expect } from 'vitest';
import {
  METHODS, TOOLS, METHOD_STAGES, getMethod, needsShare, closureConditions, isClosed,
  type Method, type MethodState,
} from './methods';

const EIGHT_D = getMethod('8d') as Method;
const PDCA = getMethod('pdca') as Method;
const DACI = getMethod('daci') as Method;
const RETRO = getMethod('retro') as Method;

/** 造一份进度：doneCodes 里的步骤已完成，其余未完成 */
function progress(method: Method, doneCodes: string[] = [], shared = false): MethodState {
  return { done: method.steps.map(step => doneCodes.includes(step.code)), shared };
}

describe('方法定义', () => {
  it('可以直接应用到项目的方法共 4 个', () => {
    expect(METHODS.map(m => m.id)).toEqual(['8d', 'pdca', 'daci', 'retro']);
    expect(METHODS.map(m => m.name)).toEqual(['8D 问题解决', 'PDCA 改善', '决策记录 DACI', '周复盘']);
    expect(METHODS.map(m => m.stage)).toEqual(['做事', '做事', '做事', '闭环']);
  });

  it('每个方法的字段都是中文且不为空，步骤至少一步，同一步骤代号不重复', () => {
    for (const method of METHODS) {
      for (const field of [method.id, method.name, method.when, method.about, method.output]) {
        expect(field.trim().length).toBeGreaterThan(0);
      }
      expect(METHOD_STAGES).toContain(method.stage);
      expect(method.steps.length).toBeGreaterThan(0);
      expect(new Set(method.steps.map(step => step.code)).size).toBe(method.steps.length);
      for (const step of method.steps) {
        expect(step.title.trim().length).toBeGreaterThan(0);
        // 每一步都写了一句完成条件
        expect(step.criteria.trim().length).toBeGreaterThan(4);
      }
    }
  });

  it('8D 问题解决的八个步骤', () => {
    expect(EIGHT_D.steps.map(step => step.code)).toEqual(['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8']);
    expect(EIGHT_D.steps.map(step => step.title)).toEqual([
      '成立团队', '描述问题', '临时遏制', '根因分析', '选择永久对策', '实施并确认', '预防再发生', '总结与认可',
    ]);
    expect(EIGHT_D.when).toContain('质量问题');
    expect(EIGHT_D.output).toContain('8D');
  });

  it('PDCA、DACI、周复盘的步骤', () => {
    expect(PDCA.steps.map(step => `${step.code} ${step.title}`)).toEqual(['P 计划', 'D 执行', 'C 检查', 'A 处理']);
    expect(DACI.steps.map(step => step.title)).toEqual(['明确要决定的事', '指定四种角色', '列出备选方案', '做出决定并记录']);
    expect(RETRO.steps.map(step => step.title)).toEqual(['回顾目标', '评估结果', '分析原因', '总结经验']);
  });

  it('只有 8D 是单独规定的闭环条件，其余三个方法都是「所有步骤已完成」', () => {
    expect(EIGHT_D.closure.type).toBe('custom');
    for (const method of [PDCA, DACI, RETRO]) expect(method.closure).toEqual({ type: 'allSteps' });
  });
});

describe('方法库目录', () => {
  const groupNames = (stage: string) => TOOLS.filter(tool => tool.stage === stage).map(tool => tool.name);

  it('共 12 项，按四个环节分为 3 / 4 / 2 / 3', () => {
    expect(TOOLS).toHaveLength(12);
    expect(new Set(TOOLS.map(tool => tool.id)).size).toBe(12);
    expect(new Set(TOOLS.map(tool => tool.name)).size).toBe(12);
    expect(METHOD_STAGES.map(stage => TOOLS.filter(tool => tool.stage === stage).length)).toEqual([3, 4, 2, 3]);
  });

  it('目录按 思考 → 做事 → 跟踪 → 闭环 排列', () => {
    const stageOrder = TOOLS.map(tool => METHOD_STAGES.indexOf(tool.stage));
    expect([...stageOrder].sort((a, b) => a - b)).toEqual(stageOrder);
  });

  it('各环节的内容', () => {
    expect(groupNames('思考')).toEqual(['方向思考引导', '5Why 根因分析', '鱼骨图']);
    expect(groupNames('做事')).toEqual(['8D 问题解决', 'PDCA 改善', '决策记录 DACI', '项目立项海报']);
    expect(groupNames('跟踪')).toEqual(['SPC 控制图', '周报与里程碑']);
    expect(groupNames('闭环')).toEqual(['复盘回顾', '预防与标准化', 'OKR 收尾评分']);
  });

  it('每一项都有适用场景、约需时间和产出', () => {
    for (const tool of TOOLS) {
      expect(tool.when.trim().length).toBeGreaterThan(0);
      expect(tool.about.trim().length).toBeGreaterThan(0);
      expect(tool.output.trim().length).toBeGreaterThan(0);
    }
  });

  it('其中 4 项可以直接应用到项目，内容与对应的方法一致', () => {
    const applicable = TOOLS.filter(tool => tool.methodId !== undefined);
    expect(applicable.map(tool => tool.methodId)).toEqual(['8d', 'pdca', 'daci', 'retro']);
    for (const tool of applicable) {
      const method = getMethod(tool.methodId);
      expect(method).toBeDefined();
      expect(tool.stage).toBe(method?.stage);
      expect(tool.when).toBe(method?.when);
      expect(tool.about).toBe(method?.about);
      expect(tool.output).toBe(method?.output);
    }
  });

  it('其余 8 项只用来展示，没有对应的应用方法', () => {
    const displayOnly = TOOLS.filter(tool => tool.methodId === undefined);
    expect(displayOnly).toHaveLength(8);
    for (const tool of displayOnly) expect(getMethod(tool.id)).toBeUndefined();
  });
});

describe('getMethod', () => {
  it('按 id 取方法', () => {
    expect(getMethod('8d')).toBe(EIGHT_D);
    expect(getMethod('retro')).toBe(RETRO);
    for (const method of METHODS) expect(getMethod(method.id)).toBe(method);
  });

  it('没有这个方法时返回 undefined，不报错', () => {
    expect(getMethod('nope')).toBeUndefined();
    expect(getMethod('')).toBeUndefined();
    expect(getMethod(null)).toBeUndefined();
    expect(getMethod(undefined)).toBeUndefined();
  });
});

describe('needsShare 是否要求沉淀经验', () => {
  it('只有 8D 需要', () => {
    expect(needsShare(EIGHT_D)).toBe(true);
    expect(needsShare(PDCA)).toBe(false);
    expect(needsShare(DACI)).toBe(false);
    expect(needsShare(RETRO)).toBe(false);
    expect(needsShare(undefined)).toBe(false);
  });
});

describe('闭环条件', () => {
  it('默认方法只有一条闭环条件「所有步骤已完成」', () => {
    expect(closureConditions(PDCA, progress(PDCA))).toEqual([{ label: '所有步骤已完成', met: false }]);
    expect(closureConditions(RETRO, progress(RETRO, ['1', '2', '3', '4']))).toEqual([{ label: '所有步骤已完成', met: true }]);
  });

  it('默认方法：全部步骤完成后才闭环，少一步都不行', () => {
    expect(isClosed(PDCA, progress(PDCA, ['P', 'D', 'C']))).toBe(false);
    expect(isClosed(PDCA, progress(PDCA, ['P', 'D', 'C', 'A']))).toBe(true);
    expect(isClosed(DACI, progress(DACI, ['1', '2', '3', '4']))).toBe(true);
    expect(isClosed(RETRO, progress(RETRO, ['1', '3', '4']))).toBe(false);
  });

  it('默认方法：沉淀经验与否不影响闭环', () => {
    expect(isClosed(PDCA, progress(PDCA, ['P', 'D', 'C', 'A'], true))).toBe(true);
  });

  it('8D 的闭环条件有三条，按顺序列出', () => {
    expect(closureConditions(EIGHT_D, progress(EIGHT_D)).map(c => c.label)).toEqual(['D6 已完成', 'D7 已完成', '经验已沉淀']);
  });

  it('8D：全部步骤完成但没有沉淀经验，仍然不能闭环', () => {
    const state = progress(EIGHT_D, ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8']);
    expect(closureConditions(EIGHT_D, state)).toEqual([
      { label: 'D6 已完成', met: true },
      { label: 'D7 已完成', met: true },
      { label: '经验已沉淀', met: false },
    ]);
    expect(isClosed(EIGHT_D, state)).toBe(false);
  });

  it('8D：D6、D7 完成并沉淀经验即可闭环，其余步骤不参与判断', () => {
    const state = progress(EIGHT_D, ['D6', 'D7'], true);
    expect(closureConditions(EIGHT_D, state).every(c => c.met)).toBe(true);
    expect(isClosed(EIGHT_D, state)).toBe(true);
  });

  it('8D：只完成 D6 没完成 D7 时，D7 这一条不满足', () => {
    expect(closureConditions(EIGHT_D, progress(EIGHT_D, ['D6'], true))).toEqual([
      { label: 'D6 已完成', met: true },
      { label: 'D7 已完成', met: false },
      { label: '经验已沉淀', met: true },
    ]);
    expect(isClosed(EIGHT_D, progress(EIGHT_D, ['D6'], true))).toBe(false);
  });

  it('进度数据有问题时一律按未满足处理，不报错', () => {
    // 步骤比记忆中少：缺少的部分按未完成
    expect(isClosed(PDCA, { done: [true, true, true], shared: false })).toBe(false);
    // 不是 true 的值（比如 1、"true"）不算完成
    expect(isClosed(PDCA, { done: [1, 'true', true, true] as unknown as boolean[], shared: false })).toBe(false);
    expect(closureConditions(PDCA, { done: [], shared: false })).toEqual([{ label: '所有步骤已完成', met: false }]);
    // shared 只认 true
    expect(isClosed(EIGHT_D, { done: EIGHT_D.steps.map(s => s.code === 'D6' || s.code === 'D7'), shared: 'yes' as unknown as boolean })).toBe(false);
  });
});
