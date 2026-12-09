import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { emptyQualityCase, type QualityCase, type QualityCaseData } from '@/lib/qualityCase';
import QualityCaseCharts from './QualityCaseCharts';

const T = '2026-12-09';

const asCase = (id: string, over: Partial<QualityCaseData> = {}): QualityCase => ({
  id, ownerId: 'u1', createdAt: '2026-11-02T00:00:00.000Z', updatedAt: '2026-11-03T00:00:00.000Z',
  data: { ...emptyQualityCase(T), no: id, defect: '外观划伤', occurredOn: '2026-11-02', ...over },
});

// 测试环境没有 ResizeObserver，图表容器靠它获取尺寸
class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }

describe('质量问题库：图表分析页', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    // 测试环境里图表容器没有尺寸，图表库每次都会提示「宽度高度应大于 0」，这里不打印这类提示
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('按产线汇总，显示柱状图、占比图、明细和一句结论', () => {
    const cases = [
      asCase('a', { line: '总装线' }),
      asCase('b', { line: '总装线' }),
      asCase('c', { line: '注塑线' }),
      asCase('d', { line: '' }),
    ];
    render(<QualityCaseCharts cases={cases} scopeLabel="本人的记录" today={T} onBack={() => {}} />);
    expect(screen.getByTestId('qcase-insight').textContent).toBe('最多的产线：总装线（2 件）');
    expect(screen.getByTestId('qcase-bar')).toBeTruthy();
    expect(screen.getByTestId('qcase-pie')).toBeTruthy();
    expect(screen.getAllByTestId('qcase-chart-row').map(el => el.textContent)).toEqual([
      '总装线2 件（50%）', '注塑线1 件（25%）', '未填写1 件（25%）',
    ]);
  });

  it('可以切换汇总方式', () => {
    const cases = [asCase('a', { supplier: '华信精密', trackPoints: [{ date: '2026-12-01', result: '' }] }), asCase('b', { supplier: '' })];
    render(<QualityCaseCharts cases={cases} scopeLabel="本人的记录" today={T} onBack={() => {}} />);
    fireEvent.change(screen.getByTestId('qcase-dim'), { target: { value: 'supplier' } });
    expect(screen.getByTestId('qcase-insight').textContent).toBe('各供应商的记录数相同（各 1 件）');
    fireEvent.change(screen.getByTestId('qcase-dim'), { target: { value: 'status' } });
    expect(screen.getAllByTestId('qcase-chart-row').map(el => el.textContent)).toEqual(['处理中1 件（50%）', '跟踪中0 件（0%）', '待跟进1 件（50%）', '已关闭0 件（0%）']);
    expect(screen.getByTestId('qcase-insight').textContent).toBe('最多的状态：处理中、待跟进（各 1 件）');
  });

  it('可以按时间范围筛选，自定义时填写起止日期', () => {
    const cases = [asCase('a', { occurredOn: '2026-12-01' }), asCase('b', { occurredOn: '2026-06-01' }), asCase('c', { occurredOn: '' })];
    render(<QualityCaseCharts cases={cases} scopeLabel="本人的记录" today={T} onBack={() => {}} />);
    expect(screen.getByTestId('qcase-insight').textContent).toBe('最多的产线：未填写（3 件）');
    fireEvent.change(screen.getByTestId('qcase-range'), { target: { value: 'm3' } });
    expect(screen.getByTestId('qcase-insight').textContent).toBe('最多的产线：未填写（1 件）');
    fireEvent.change(screen.getByTestId('qcase-range'), { target: { value: 'custom' } });
    fireEvent.change(screen.getByLabelText('开始日期'), { target: { value: '2026-05-01' } });
    fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2026-07-01' } });
    expect(screen.getByTestId('qcase-insight').textContent).toBe('最多的产线：未填写（1 件）');
    fireEvent.change(screen.getByLabelText('开始日期'), { target: { value: '2027-01-01' } });
    fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2027-02-01' } });
    expect(screen.getByTestId('qcase-insight').textContent).toBe('这个范围内还没有记录');
    expect(screen.queryByTestId('qcase-bar')).toBeNull();
  });
});
