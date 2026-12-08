import { describe, it, expect } from 'vitest';
import { findSimilarProjects, wordsOf, MIN_SHARED_WORDS, SPREAD_LIMIT } from './spread';

/** 造一个用于比较的项目（只需要 id、名称、描述） */
function project(id: string, title: string, description = '', deletedAt?: string) {
  return { id, title, description, ...(deletedAt ? { deletedAt } : {}) };
}

const ids = (found: { id: string }[]) => found.map(item => item.id);

describe('wordsOf 一段文字里的词', () => {
  it('英文和数字按整个词算，不分大小写；中文按相邻两个字算', () => {
    expect(wordsOf('OKR q3')).toEqual(new Set(['okr', 'q3']));
    expect(wordsOf('质量改进')).toEqual(new Set(['质量', '量改', '改进']));
    expect(wordsOf('5S改善')).toEqual(new Set(['5s', '改善']));
  });

  it('标点会把词分开，不会跨标点拼成一个词', () => {
    expect(wordsOf('质量、成本')).toEqual(new Set(['质量', '成本']));
    expect(wordsOf('质量改进，降低成本')).toEqual(new Set(['质量', '量改', '改进', '降低', '低成', '成本']));
  });

  it('去掉「的、和、与」这类没有区分意义的词，以及「项目、计划、方案」', () => {
    expect(wordsOf('质量的提升和改进')).toEqual(new Set(['质量', '提升', '改进']));
    expect(wordsOf('改进项目')).toEqual(new Set(['改进']));
    expect(wordsOf('培训计划与招聘方案')).toEqual(new Set(['培训', '招聘']));
  });

  it('只有一个字时凑不出词；没有内容时返回空集合', () => {
    expect(wordsOf('人')).toEqual(new Set());
    expect(wordsOf('')).toEqual(new Set());
    expect(wordsOf('   ')).toEqual(new Set());
    expect(wordsOf(null)).toEqual(new Set());
    expect(wordsOf(undefined)).toEqual(new Set());
  });
});

describe('findSimilarProjects 找出相似的项目', () => {
  it('名称里有共同的词就算相似；没有共同词的不算', () => {
    const all = [
      project('p1', '螺丝外观不良改善'),
      project('p2', '螺丝尺寸不良改善'),
      project('p3', '客户投诉处理'),
    ];
    expect(ids(findSimilarProjects(all[0], all))).toEqual(['p2']);
  });

  it(`至少要有 ${MIN_SHARED_WORDS} 个共同的词才算相似`, () => {
    expect(MIN_SHARED_WORDS).toBe(2);
    const all = [
      project('p1', '客户投诉处理流程'),
      project('p2', '客户满意度调查'), // 只共同有「客户」
      project('p3', '客户退货处理'), // 「客户」「处理」
    ];
    expect(ids(findSimilarProjects(all[0], all))).toEqual(['p3']);
  });

  it('描述也参与比较', () => {
    const all = [
      project('p1', 'Alpha', '降低装配不良率'),
      project('p2', 'Beta', '装配不良率下降方案'),
      project('p3', 'Gamma', '提高设备稼动率'),
    ];
    expect(ids(findSimilarProjects(all[0], all))).toEqual(['p2']);
  });

  it('名称和描述交界处的两个字不会被拼成一个词', () => {
    // 直接把名称和描述连在一起的话，「排」+「查」会拼出「排查」，再加上共同的「设备」就会被误判为相似
    const all = [project('p1', '设备故障排', '查记录'), project('p2', '设备排查')];
    expect(findSimilarProjects(all[0], all)).toEqual([]);
    // 名称和描述各自内部照常比较
    expect(findSimilarProjects(project('p1', '设备故障', '排查记录'), [project('p2', '设备排查')])).toHaveLength(1);
  });

  it('「的、和、与」和「项目、计划、方案」不算共同的词', () => {
    const all = [
      project('p1', '质量与成本的改进'),
      project('p2', '质量成本改进'),
      project('p3', '效率的成本改进'),
      project('p4', '交付项目'),
    ];
    expect(ids(findSimilarProjects(all[0], all))).toEqual(['p2', 'p3']);
    expect(findSimilarProjects(project('a', '甲项目'), [project('b', '乙项目')])).toEqual([]);
    expect(findSimilarProjects(project('a', '质量改进项目'), [project('b', '质量改进计划')])).toHaveLength(1);
  });

  it('英文和数字不分大小写', () => {
    const all = [
      project('p1', 'Q3 OKR目标拆解'),
      project('p2', 'q3 okr复盘'),
      project('p3', 'OKR培训'),
    ];
    // p3 与 p1 只共同有 okr 一个词，不算相似
    expect(ids(findSimilarProjects(all[0], all))).toEqual(['p2']);
  });

  it('不包括项目自己，也不包括已删除的项目', () => {
    const all = [
      project('p1', '螺丝外观不良改善'),
      project('p2', '螺丝尺寸不良改善'),
      project('p3', '螺丝来料不良改善', '', '2026-01-01T00:00:00.000Z'),
    ];
    expect(ids(findSimilarProjects(all[0], all))).toEqual(['p2']);
  });

  it('共同的词越多排得越靠前；数量相同时保持原来的顺序', () => {
    const all = [
      project('p1', '设备故障率降低'),
      project('p4', '设备故障维修'), // 共同 3 个词
      project('p2', '设备故障率降低二期'), // 共同 6 个词
      project('p6', '冲压设备故障排查'), // 共同 3 个词
      project('p3', '设备保养计划'), // 只共同有「设备」，不算相似
    ];
    expect(ids(findSimilarProjects(all[0], all))).toEqual(['p2', 'p4', 'p6']);
  });

  it(`默认最多返回 ${SPREAD_LIMIT} 个，也可以指定数量`, () => {
    expect(SPREAD_LIMIT).toBe(3);
    const all = [
      project('p1', '客户投诉处理'),
      project('p2', '客户投诉分析'),
      project('p3', '客户退货处理'),
      project('p4', '客户投诉整改'),
      project('p5', '内部投诉处理'),
    ];
    // 共同的词：p2、p4、p5 各 3 个（保持原顺序），p3 有 2 个
    expect(ids(findSimilarProjects(all[0], all))).toEqual(['p2', 'p4', 'p5']);
    expect(ids(findSimilarProjects(all[0], all, 1))).toEqual(['p2']);
    expect(ids(findSimilarProjects(all[0], all, 2))).toEqual(['p2', 'p4']);
    expect(ids(findSimilarProjects(all[0], all, 10))).toEqual(['p2', 'p4', 'p5', 'p3']);
  });

  it('返回项目的名称、描述和共同的词', () => {
    const [found] = findSimilarProjects(project('p1', '螺丝外观不良'), [project('p2', '螺丝尺寸不良', '降低尺寸不良')]);
    expect(found).toMatchObject({ id: 'p2', title: '螺丝尺寸不良', description: '降低尺寸不良' });
    expect(found.sharedWords).toEqual(expect.arrayContaining(['螺丝', '不良']));
  });

  it('没有相似的项目，或传入的数据有问题时返回空数组', () => {
    expect(findSimilarProjects(project('p1', '新员工培训'), [project('p2', '车间5S'), project('p3', '年度总结')])).toEqual([]);
    expect(findSimilarProjects(project('p1', ''), [project('p2', '')])).toEqual([]);
    expect(findSimilarProjects(project('p1', '新员工培训'), [])).toEqual([]);
    expect(findSimilarProjects(project('p1', '新员工培训'), null)).toEqual([]);
    expect(findSimilarProjects(project('p1', '新员工培训'), undefined)).toEqual([]);
    expect(findSimilarProjects({ id: '', title: '名称', description: '' }, [project('p2', '名称')])).toEqual([]);
  });

  it('数量为 0、负数或无效值时不返回任何项目', () => {
    const all = [project('p1', '螺丝外观不良'), project('p2', '螺丝尺寸不良')];
    expect(findSimilarProjects(all[0], all, 0)).toEqual([]);
    expect(findSimilarProjects(all[0], all, -1)).toEqual([]);
    expect(findSimilarProjects(all[0], all, NaN)).toEqual([]);
    expect(ids(findSimilarProjects(all[0], all, 1.9))).toEqual(['p2']);
  });
});
