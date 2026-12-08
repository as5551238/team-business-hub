import { describe, it, expect } from 'vitest';
import type { Task, TrackingRecord } from '@/types';
import {
  MIN_SPC_POINTS, controlLimits, outOfControlIndices, spcStatus,
  parseMeasurement, spcPoints, pickSpcTask, formatNumber,
} from './spc';

/** 造一条跟踪记录 */
function record(id: string, date: string, result: string, content = '', createdAt = `${date}T08:00:00.000Z`): TrackingRecord {
  return { id, date, content, result, recordedBy: 'u1', createdAt };
}

/** 造一个任务，只填 SPC 会用到的字段 */
function task(id: string, projectId: string | null, trackingRecords: TrackingRecord[], extra: Partial<Task> = {}): Task {
  return { id, projectId, trackingRecords, title: `任务${id}`, deletedAt: undefined, ...extra } as Task;
}

describe('controlLimits 中心线和控制限', () => {
  it('中心线是均值，上下控制限是均值加减 3 倍样本标准差（除以 n-1）', () => {
    const limits = controlLimits([10, 12]) as { center: number; ucl: number; lcl: number };
    expect(limits.center).toBe(11);
    expect(limits.ucl).toBeCloseTo(11 + 3 * Math.sqrt(2), 10);
    expect(limits.lcl).toBeCloseTo(11 - 3 * Math.sqrt(2), 10);
  });

  it('样本标准差按 n-1 计算，不是除以 n', () => {
    const limits = controlLimits([2, 4, 4, 4, 5, 5, 7, 9]) as { center: number; ucl: number; lcl: number };
    // 离差平方和 = 9+1+1+1+0+0+4+16 = 32；除以 7 得方差
    expect(limits.center).toBe(5);
    expect(limits.ucl).toBeCloseTo(5 + 3 * Math.sqrt(32 / 7), 10);
    expect(limits.lcl).toBeCloseTo(5 - 3 * Math.sqrt(32 / 7), 10);
  });

  it('少于 2 个点时返回 null', () => {
    expect(controlLimits([])).toBeNull();
    expect(controlLimits([5])).toBeNull();
    expect(controlLimits([NaN, 1])).toBeNull(); // NaN 不算有效的点
  });

  it('一组完全相同的数值：三条线重合', () => {
    expect(controlLimits([7, 7, 7, 7])).toEqual({ center: 7, ucl: 7, lcl: 7 });
  });

  it('NaN、Infinity 不参与计算', () => {
    expect(controlLimits([10, 12, NaN, Infinity, -Infinity])).toEqual(controlLimits([10, 12]));
  });
});

describe('outOfControlIndices 超出控制限的点', () => {
  const limits = { center: 5, ucl: 11, lcl: -1 };

  it('返回超出上限或低于下限的点的序号（从 0 开始）', () => {
    expect(outOfControlIndices([2, 4, 4, 4, 5, 5, 7, 20], limits)).toEqual([7]);
    expect(outOfControlIndices([-5, 4, 4, 4, 5, 5, 7, 9], limits)).toEqual([0]);
    expect(outOfControlIndices([2, 12, 4, -2, 5, 11.5, 7, 9], limits)).toEqual([1, 3, 5]);
  });

  it('正好落在控制限上、以及在控制限之内的点都算正常', () => {
    expect(outOfControlIndices([2, 4, 4, 4, 5, 5, 7, 9], limits)).toEqual([]);
    expect(outOfControlIndices([-1, 11], limits)).toEqual([]);
    expect(outOfControlIndices([], limits)).toEqual([]);
  });

  it('一组完全相同的数值不会被误判为超限（均值有浮点误差时也一样）', () => {
    // 三个 0.1 的平均值算出来比 0.1 大一点点；不做处理的话每个点都会被当成低于下控制限
    for (const values of [[0.1, 0.1, 0.1], Array(8).fill(0.1), Array(12).fill(10.1)]) {
      const computed = controlLimits(values) as { center: number; ucl: number; lcl: number };
      expect(outOfControlIndices(values, computed)).toEqual([]);
    }
  });

  it('无效数值（NaN、Infinity）不会被标成超限点', () => {
    expect(outOfControlIndices([NaN, 50, Infinity], limits)).toEqual([1]);
  });
});

describe('spcStatus 过程是否稳定', () => {
  it(`少于 ${MIN_SPC_POINTS} 个点时不下结论`, () => {
    expect(MIN_SPC_POINTS).toBe(8);
    expect(spcStatus([])).toBe('数据不足');
    expect(spcStatus([10, 10, 10, 10, 10, 10, 10])).toBe('数据不足');
    // 即使有一个明显偏离的点，点数不够也不下结论
    expect(spcStatus([10, 10, 10, 10, 10, 10, 999])).toBe('数据不足');
  });

  it('NaN、Infinity 不算点数', () => {
    expect(spcStatus([10, 10, 10, 10, 10, 10, 10, NaN])).toBe('数据不足');
  });

  it('点数够、没有超限点：正常', () => {
    expect(spcStatus([10, 10.2, 9.8, 10.1, 9.9, 10, 10.3, 9.7])).toBe('正常');
    expect(spcStatus(Array(20).fill(5))).toBe('正常');
  });

  it('点数够、有超限点：有超限点', () => {
    expect(spcStatus([10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 30])).toBe('有超限点');
    expect(spcStatus([10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, -40])).toBe('有超限点');
  });
});

describe('parseMeasurement 从跟踪记录里读出数值', () => {
  it('取「结果」里出现的第一个数字，单位、百分号不影响', () => {
    expect(parseMeasurement(record('r', '2026-01-01', '10.25'))).toBe(10.25);
    expect(parseMeasurement(record('r', '2026-01-01', '10.25mm'))).toBe(10.25);
    expect(parseMeasurement(record('r', '2026-01-01', '98.5%'))).toBe(98.5);
    expect(parseMeasurement(record('r', '2026-01-01', '≤0.3'))).toBe(0.3);
    expect(parseMeasurement(record('r', '2026-01-01', '第 3 批 10.2'))).toBe(3);
  });

  it('支持负数、千分位和科学计数', () => {
    expect(parseMeasurement(record('r', '2026-01-01', '-0.5'))).toBe(-0.5);
    expect(parseMeasurement(record('r', '2026-01-01', '1,025.5 件'))).toBe(1025.5);
    expect(parseMeasurement(record('r', '2026-01-01', '1e3'))).toBe(1000);
  });

  it('只读「结果」：记录内容里的文字和数字（例如「第 3 批」）不算测量值', () => {
    // 记录内容通常是说明文字，里面的数字不代表测量结果；读进来会在图上多出错误的点
    expect(parseMeasurement(record('r', '2026-01-01', '', '今日实测 12.8，外观正常'))).toBeNull();
    expect(parseMeasurement(record('r', '2026-01-01', '合格', '尺寸 10.01'))).toBeNull();
    expect(parseMeasurement(record('r', '2026-01-01', '', '第 3 批外观正常'))).toBeNull();
    expect(parseMeasurement(record('r', '2026-01-01', '合格率 99', '第 3 批'))).toBe(99);
  });

  it('「结果」里的日期和时间不是测量值，会被跳过', () => {
    expect(parseMeasurement(record('r', '2026-01-01', '2026-01-02 09:30 复测 10.2'))).toBe(10.2);
    expect(parseMeasurement(record('r', '2026-01-01', '2026年1月2日测得 8'))).toBe(8);
    expect(parseMeasurement(record('r', '2026-01-01', '2026/1/2 测得 6.5'))).toBe(6.5);
  });

  it('「结果」里没有数字，或记录本身有问题时返回 null', () => {
    expect(parseMeasurement(record('r', '2026-01-01', '合格'))).toBeNull();
    expect(parseMeasurement(record('r', '2026-01-01', ''))).toBeNull();
    expect(parseMeasurement({ result: '   ' })).toBeNull();
    expect(parseMeasurement(null)).toBeNull();
    expect(parseMeasurement(undefined)).toBeNull();
    expect(parseMeasurement({} as { result: string })).toBeNull();
  });
});

describe('spcPoints 整理成控制图的点', () => {
  it('只保留读得出数值的记录，并按记录日期从早到晚排序，序号是排序后的位置', () => {
    const points = spcPoints([
      record('b', '2026-01-03', '10.2'),
      record('a', '2026-01-01', '10.0'),
      record('c', '2026-01-02', '', '外观正常，无数值'),
      record('d', '2026-01-02', '10.1'),
    ]);
    expect(points).toEqual([
      { index: 0, value: 10, recordId: 'a', date: '2026-01-01' },
      { index: 1, value: 10.1, recordId: 'd', date: '2026-01-02' },
      { index: 2, value: 10.2, recordId: 'b', date: '2026-01-03' },
    ]);
  });

  it('记录日期相同（或没有填日期）时按创建时间先后排', () => {
    const points = spcPoints([
      record('late', '2026-01-02', '2', '', '2026-01-02T10:00:00.000Z'),
      record('early', '', '1', '', '2026-01-02T09:00:00.000Z'),
    ]);
    expect(points.map(point => point.recordId)).toEqual(['early', 'late']);
    expect(points[0].date).toBe('2026-01-02'); // 没有记录日期时取创建日期
  });

  it('日期没有补零也能正确排序', () => {
    const points = spcPoints([record('x', '2026-01-10', '2'), record('y', '2026-1-9', '1')]);
    expect(points.map(point => point.recordId)).toEqual(['y', 'x']);
    expect(points[0].date).toBe('2026-01-09'); // 统一成补零的格式
    expect(points[1].date).toBe('2026-01-10');
  });

  it('没有记录或数据有问题时返回空数组', () => {
    expect(spcPoints([])).toEqual([]);
    expect(spcPoints(null)).toEqual([]);
    expect(spcPoints(undefined)).toEqual([]);
    expect(spcPoints('坏数据' as unknown as TrackingRecord[])).toEqual([]);
  });
});

describe('pickSpcTask 找出数值最多的任务', () => {
  const records = (count: number, projectId: string | null, id: string, extra: Partial<Task> = {}) =>
    task(id, projectId, Array.from({ length: count }, (_, index) => record(`${id}-${index}`, `2026-01-0${(index % 9) + 1}`, '10')), extra);

  it('只在这个项目的任务里找，取数值最多的那个', () => {
    const tasks = [records(3, 'p1', 'a'), records(8, 'p1', 'b'), records(9, 'p2', 'c')];
    expect(pickSpcTask(tasks, 'p1')?.task.id).toBe('b');
    expect(pickSpcTask(tasks, 'p1')?.points).toHaveLength(8);
    expect(pickSpcTask(tasks, 'p2')?.task.id).toBe('c');
  });

  it('已删除的任务不算', () => {
    const tasks = [records(3, 'p1', 'a'), records(9, 'p1', 'b', { deletedAt: '2026-01-01T00:00:00.000Z' })];
    expect(pickSpcTask(tasks, 'p1')?.task.id).toBe('a');
  });

  it('数值一样多时取排在前面的任务', () => {
    const tasks = [records(5, 'p1', 'a'), records(5, 'p1', 'b')];
    expect(pickSpcTask(tasks, 'p1')?.task.id).toBe('a');
  });

  it('项目下有任务但都读不出数值时，返回第一个任务和 0 个点', () => {
    const source = pickSpcTask([task('a', 'p1', [record('r', '2026-01-01', '合格', '正常')])], 'p1');
    expect(source?.task.id).toBe('a');
    expect(source?.points).toEqual([]);
  });

  it('项目下没有任务，或传入的数据有问题时返回 null', () => {
    expect(pickSpcTask([records(3, 'p2', 'a')], 'p1')).toBeNull();
    expect(pickSpcTask([], 'p1')).toBeNull();
    expect(pickSpcTask(null, 'p1')).toBeNull();
    expect(pickSpcTask(undefined, 'p1')).toBeNull();
    expect(pickSpcTask([records(3, 'p1', 'a')], '')).toBeNull();
  });
});

describe('formatNumber 图上显示的数值', () => {
  it('最多保留 3 位小数，去掉末尾的 0', () => {
    expect(formatNumber(10.02)).toBe('10.02');
    expect(formatNumber(10)).toBe('10');
    expect(formatNumber(10.123456)).toBe('10.123');
    expect(formatNumber(-0.5)).toBe('-0.5');
    expect(formatNumber(0)).toBe('0');
  });

  it('100 以上只保留 1 位小数；很小的数改用 3 位有效数字', () => {
    expect(formatNumber(1234.567)).toBe('1234.6');
    expect(formatNumber(100)).toBe('100');
    expect(formatNumber(99.996)).toBe('99.996');
    expect(formatNumber(0.0001234)).toBe('0.000123');
  });

  it('无效数值显示为占位符', () => {
    expect(formatNumber(NaN)).toBe('—');
    expect(formatNumber(Infinity)).toBe('—');
  });
});
