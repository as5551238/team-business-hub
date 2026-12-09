/**
 * 质量问题库 · 图表分析
 * 按产线、供应商、不良区分、状态或月份汇总，生成柱状图和占比图，并给出一句结论。
 * 这个文件用到图表库，按需加载（打开「图表分析」时才读取）。
 */
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  QUALITY_CASE_RANGE_PRESETS, QUALITY_CHART_DIMS, computeQualityChart,
  type QualityCase, type QualityCaseRangePreset, type QualityChartDim,
} from '@/lib/qualityCase';
import { QualityViewHeader } from './QualityCaseUi';
import ResponsiveTable from './QualityCaseTable';
import { QC_CARD, QC_CHART_COLORS, QC_INPUT, QC_NOTE_INFO } from './qualityCaseStyles';

interface Props {
  cases: ReadonlyArray<QualityCase>;
  /** 这次统计的范围说明，如「本人的记录」 */
  scopeLabel: string;
  today: string;
  onBack: () => void;
}

/** 柱状图最多画 12 根，再多时只画前面的，完整数据在下面的明细里 */
const MAX_BARS = 12;
const shortLabel = (s: string) => (s.length > 8 ? `${s.slice(0, 8)}…` : s);

export default function QualityCaseCharts({ cases, scopeLabel, today, onBack }: Props) {
  const [dim, setDim] = useState<QualityChartDim>('line');
  const [preset, setPreset] = useState<QualityCaseRangePreset>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const result = computeQualityChart(cases, dim, { today, range: { preset, from, to } });
  const bars = result.rows.slice(0, MAX_BARS);
  const barData = bars.map(r => ({ name: shortLabel(r.label), full: r.label, count: r.count }));
  const barHeight = Math.max(120, Math.min(bars.length, MAX_BARS) * 34 + 36);
  const colorOf = (i: number) => QC_CHART_COLORS[i % QC_CHART_COLORS.length];

  return (
    <div className="flex flex-1 flex-col min-h-0 min-w-0">
      <QualityViewHeader title="图表分析" subtitle={scopeLabel} onBack={onBack} />
      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3">
        <div className={`${QC_CARD} space-y-3`}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block min-w-0">
              <span className="mb-1 block text-xs text-muted-foreground">汇总方式</span>
              <select className={QC_INPUT} value={dim} onChange={e => setDim(e.target.value as QualityChartDim)} data-testid="qcase-dim">
                {QUALITY_CHART_DIMS.map(d => <option key={d.key} value={d.key}>{d.label}</option>)}
              </select>
            </label>
            <label className="block min-w-0">
              <span className="mb-1 block text-xs text-muted-foreground">时间范围（按发生日期）</span>
              <select className={QC_INPUT} value={preset} onChange={e => setPreset(e.target.value as QualityCaseRangePreset)} data-testid="qcase-range">
                {QUALITY_CASE_RANGE_PRESETS.map(r => <option key={r.key} value={r.key}>{r.label}</option>)}
              </select>
            </label>
            {preset === 'custom' && (
              <>
                <label className="block min-w-0">
                  <span className="mb-1 block text-xs text-muted-foreground">开始日期</span>
                  <input type="date" className={QC_INPUT} value={from} onChange={e => setFrom(e.target.value)} />
                </label>
                <label className="block min-w-0">
                  <span className="mb-1 block text-xs text-muted-foreground">结束日期</span>
                  <input type="date" className={QC_INPUT} value={to} onChange={e => setTo(e.target.value)} />
                </label>
              </>
            )}
          </div>
        </div>

        <div className={QC_NOTE_INFO} data-testid="qcase-insight">{result.insight}</div>

        {result.total > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className={`${QC_CARD} min-w-0`} data-testid="qcase-bar">
              <div className="mb-2 text-sm font-semibold">柱状图</div>
              <div className="w-full min-w-0" style={{ height: barHeight }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={barData} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" horizontal={false} />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} />
                    <YAxis type="category" dataKey="name" width={96} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="count" name="记录数" fill="#1e40af" radius={[0, 4, 4, 0]} barSize={18} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              {result.rows.length > MAX_BARS && <div className="mt-2 text-xs text-muted-foreground">柱状图只显示前 {MAX_BARS} 项，完整数据见下面的明细。</div>}
            </div>

            <div className={`${QC_CARD} min-w-0`} data-testid="qcase-pie">
              <div className="mb-2 text-sm font-semibold">占比图</div>
              <div className="flex flex-col sm:flex-row items-center gap-3">
                <div className="w-40 h-40 shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={result.rows} dataKey="count" nameKey="label" cx="50%" cy="50%" innerRadius={52} outerRadius={76} paddingAngle={2} startAngle={90} endAngle={-270}>
                        {result.rows.map((r, i) => <Cell key={r.key} fill={colorOf(i)} />)}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <ul className="flex-1 min-w-0 w-full space-y-1 text-sm">
                  {result.rows.map((r, i) => (
                    <li key={r.key} className="flex items-center gap-2 min-w-0" data-testid="qcase-chart-row">
                      <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: colorOf(i) }} />
                      <span className="flex-1 min-w-0 truncate">{r.label}</span>
                      <span className="tabular-nums text-muted-foreground shrink-0">{r.count} 件（{r.pct}%）</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        {result.total > 0 && (
          <div className={QC_CARD}>
            <div className="mb-2 text-sm font-semibold">明细</div>
            <ResponsiveTable
              columns={[
                { key: 'label', label: '名称', render: (r: { label: string; count: number; pct: number }) => r.label },
                { key: 'count', label: '件数', render: r => r.count },
                { key: 'pct', label: '占比', render: r => `${r.pct}%` },
              ]}
              rows={result.rows}
              rowKey={r => r.label}
              emptyText="没有数据"
              minWidth={320}
            />
          </div>
        )}
      </div>
    </div>
  );
}
