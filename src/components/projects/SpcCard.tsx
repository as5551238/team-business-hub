/**
 * 跟踪：SPC 控制图——方法面板里的一节，只在优化布局下显示（随方法面板一起挂载）
 *
 * - 数据来自项目下各个任务的「跟踪记录」：把「结果」里的数字当作测量值，取数值最多的那个任务，至少 8 个点才画图
 * - 中心线实线，上下控制限红色虚线，数据点连线；超出控制限的点用红色大点标出序号和数值
 * - 有超限点时只提示，等本人决定：「生成调查任务」或「先观察」。处理过的记录记在本机，不重复提示
 */
import { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { cn } from '@/lib/utils';
import { Section } from '@/components/detail-shared';
import { MIN_SPC_POINTS, controlLimits, outOfControlIndices, spcStatus, pickSpcTask, formatNumber } from '@/lib/spc';
import type { ControlLimits, SpcPoint } from '@/lib/spc';
import {
  getSpcHints, markSpcObserved, markSpcTaskGenerated, investigationTaskPayload, todayKey,
  type SpcHints,
} from '@/lib/projectMethods';

/** 最多同时显示几张「超出控制限」的提示卡，其余的只报个数 */
const MAX_HINT_CARDS = 3;

/** 图的逻辑尺寸：宽度跟随面板缩放，比例不变 */
const CHART = { width: 320, height: 168, left: 12, right: 50, top: 20, bottom: 26 };

const HINT_CARD = 'rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5';
const HINT_TEXT = 'text-sm leading-relaxed text-amber-900';
const PRIMARY_BUTTON = 'inline-flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
const QUIET_BUTTON = 'inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border border-border bg-card text-foreground hover:bg-muted/50 transition-colors';

const STATUS_STYLE: Record<ReturnType<typeof spcStatus>, string> = {
  '数据不足': 'bg-muted text-muted-foreground',
  '正常': 'bg-green-100 text-green-700',
  '有超限点': 'bg-red-100 text-red-700',
};

/** 日期显示成「月-日」，图下方的刻度更省地方 */
function shortDate(date: string): string {
  return date.length >= 10 ? date.slice(5) : date;
}

/** 控制图。points 已经按时间排好序；outOfControl 里是超出控制限的点的序号 */
function ControlChart({ points, limits, outOfControl }: { points: SpcPoint[]; limits: ControlLimits; outOfControl: number[] }) {
  const innerWidth = CHART.width - CHART.left - CHART.right;
  const innerHeight = CHART.height - CHART.top - CHART.bottom;
  const values = points.map(point => point.value);

  // 纵向范围：控制限和数据点都要在图里，上下各留一点空白
  let low = Math.min(limits.lcl, ...values);
  let high = Math.max(limits.ucl, ...values);
  if (low === high) { low -= 1; high += 1; }
  const padding = (high - low) * 0.12;
  low -= padding;
  high += padding;

  const xAt = (index: number) => CHART.left + (points.length <= 1 ? innerWidth / 2 : (innerWidth * index) / (points.length - 1));
  const yAt = (value: number) => CHART.top + innerHeight * (1 - (value - low) / (high - low));
  const linePath = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${xAt(index).toFixed(1)},${yAt(point.value).toFixed(1)}`).join(' ');
  const baseY = CHART.top + innerHeight;

  // 横轴最多标 4 个日期：第一个、最后一个，以及中间均匀取两个
  const tickIndexes = Array.from(new Set([0, 1, 2, 3].map(k => Math.round((k * (points.length - 1)) / 3))));
  const outOfControlSet = new Set(outOfControl);

  const rules = [
    { value: limits.ucl, label: `上控制限 ${formatNumber(limits.ucl)}`, className: 'text-red-600', dashed: true },
    { value: limits.center, label: `中心线 ${formatNumber(limits.center)}`, className: 'text-muted-foreground', dashed: false },
    { value: limits.lcl, label: `下控制限 ${formatNumber(limits.lcl)}`, className: 'text-red-600', dashed: true },
  ];

  return (
    <svg
      viewBox={`0 0 ${CHART.width} ${CHART.height}`}
      role="img"
      aria-label={`SPC 控制图：共 ${points.length} 个点，中心线 ${formatNumber(limits.center)}，上控制限 ${formatNumber(limits.ucl)}，下控制限 ${formatNumber(limits.lcl)}${outOfControl.length > 0 ? `，第 ${outOfControl.map(index => index + 1).join('、')} 个点超出控制限` : '，没有超出控制限的点'}`}
      className="w-full h-auto"
    >
      {/* 三条线：上下控制限是红色虚线，中心线是实线 */}
      {rules.map(rule => (
        <g key={rule.label} className={rule.className}>
          <line
            x1={CHART.left} x2={CHART.left + innerWidth} y1={yAt(rule.value)} y2={yAt(rule.value)}
            stroke="currentColor" strokeWidth={1} strokeDasharray={rule.dashed ? '5 4' : undefined}
          />
          <text x={CHART.left + innerWidth + 4} y={yAt(rule.value)} dy="0.35em" fontSize={8} fill="currentColor">{rule.label}</text>
        </g>
      ))}

      {/* 横轴 */}
      <g className="text-muted-foreground">
        <line x1={CHART.left} x2={CHART.left + innerWidth} y1={baseY} y2={baseY} stroke="currentColor" strokeWidth={1} />
        {tickIndexes.map(index => (
          <text
            key={index}
            x={xAt(index)} y={baseY + 13}
            // 第一个刻度左对齐、最后一个右对齐，避免超出图的边缘
            textAnchor={index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle'}
            fontSize={8} fill="currentColor"
          >
            {shortDate(points[index].date)}
          </text>
        ))}
      </g>

      {/* 数据点连线 */}
      <path d={linePath} fill="none" stroke="currentColor" strokeWidth={1.5} className="text-primary" />

      {/* 数据点：超出控制限的用红色大点，并标出序号和数值 */}
      {points.map((point, index) => {
        const isOut = outOfControlSet.has(index);
        const cx = xAt(index);
        const cy = yAt(point.value);
        // 靠近图顶部的点，标注写在点的下方，免得被截掉
        const labelAbove = (cy - CHART.top) / innerHeight > 0.2;
        return (
          <g key={`${point.recordId}-${index}`}>
            <circle cx={cx} cy={cy} r={isOut ? 4.5 : 3} className={isOut ? 'fill-red-600' : 'fill-card stroke-primary'} strokeWidth={1.5} />
            <title>{`${point.date}：${formatNumber(point.value)}${isOut ? '（超出控制限）' : ''}`}</title>
            {isOut && (
              <text
                x={cx} y={labelAbove ? cy - 9 : cy + 14}
                textAnchor="middle" fontSize={9} fontWeight={600} className="fill-red-700"
              >
                {`${index + 1}: ${formatNumber(point.value)}`}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/**
 * 跟踪：SPC 控制图。projectId 变化时请通过 key 让它重新挂载
 * （方法面板本身就是按项目 id 重新挂载的）
 */
export function SpcCard({ projectId }: { projectId: string }) {
  const { state, dispatch } = useStore();
  // 已经处理过的提示（生成过调查任务、点过先观察）。每次操作后用函数返回值刷新
  const [hints, setHints] = useState<SpcHints>(() => getSpcHints(projectId));

  const projectTitle = state.projects.find(project => project.id === projectId && !project.deletedAt)?.title ?? '这个项目';
  const source = useMemo(() => pickSpcTask(state.tasks, projectId), [state.tasks, projectId]);
  const values = useMemo(() => source?.points.map(point => point.value) ?? [], [source]);
  const limits = useMemo(() => controlLimits(values), [values]);
  const status = spcStatus(values);
  const outOfControl = limits ? outOfControlIndices(values, limits) : [];

  const task = source?.task;
  const points = source?.points ?? [];
  const taskId = task?.id ?? '';
  const generated = new Set(hints.generated[taskId] ?? []);
  const observed = new Set(hints.observed[taskId] ?? []);

  // 还需要本人处理的超限点：点过「先观察」的不再提示；还没生成调查任务的排在前面，保证新的提示不会被旧卡片挤掉
  const pending = outOfControl
    .filter(index => !observed.has(points[index].recordId))
    .sort((a, b) => Number(generated.has(points[a].recordId)) - Number(generated.has(points[b].recordId)));
  const shown = pending.slice(0, MAX_HINT_CARDS);
  const hiddenCount = pending.length - shown.length;

  const generate = (point: SpcPoint) => {
    if (!task || !state.currentUser) return;
    dispatch({
      type: 'ADD_TASK',
      payload: investigationTaskPayload({
        projectTitle,
        taskTitle: task.title,
        recordIndex: point.index,
        value: point.value,
        leaderId: state.currentUser.id,
        today: todayKey(),
      }),
    });
    setHints(markSpcTaskGenerated(projectId, task.id, point.recordId));
  };

  const observe = (point: SpcPoint) => {
    if (!task) return;
    setHints(markSpcObserved(projectId, task.id, point.recordId));
  };

  return (
    <Section
      title="跟踪：SPC 控制图"
      action={<span className={cn('text-[10px] px-1.5 py-0.5 rounded font-medium', STATUS_STYLE[status])}>{status}</span>}
    >
      {points.length >= MIN_SPC_POINTS && limits ? (
        <>
          <p className="text-xs text-muted-foreground leading-relaxed">
            任务「{task?.title}」的 {points.length} 个测量记录，按记录日期先后排列。
          </p>
          <div className="mt-2 text-foreground">
            <ControlChart points={points} limits={limits} outOfControl={outOfControl} />
          </div>
          <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
            实线是中心线（均值），红色虚线是上下控制限（均值加减 3 倍标准差），红色大点是超出控制限的记录。
          </p>

          {shown.map(index => {
            const point = points[index];
            const isGenerated = generated.has(point.recordId);
            return (
              <div key={`${point.recordId}-${index}`} role="status" className={cn(HINT_CARD, 'mt-3')}>
                <p className={HINT_TEXT}>
                  第 {index + 1} 个点超出控制限（{formatNumber(point.value)}），过程里可能出现了特殊原因。伙伴只提示，不会自己行动。
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isGenerated || !state.currentUser}
                    onClick={() => generate(point)}
                    title={state.currentUser ? undefined : '没有当前用户，无法指定负责人'}
                    className={PRIMARY_BUTTON}
                  >
                    {isGenerated ? <><Check size={13} /> 已生成调查任务</> : '生成调查任务'}
                  </button>
                  {!isGenerated && (
                    <button type="button" onClick={() => observe(point)} className={QUIET_BUTTON}>先观察</button>
                  )}
                </div>
              </div>
            );
          })}
          {hiddenCount > 0 && (
            <p className="mt-3 text-xs text-muted-foreground">另有 {hiddenCount} 个点也超出控制限，处理完上面的提示后会继续显示。</p>
          )}
        </>
      ) : (
        <div className="rounded-lg bg-muted/40 px-3 py-2.5">
          <p className="text-sm font-medium">需要至少 {MIN_SPC_POINTS} 个测量记录</p>
          <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
            {source
              ? `任务「${task?.title}」目前有 ${points.length} 个带数值的跟踪记录。`
              : '这个项目下的任务还没有带数值的跟踪记录。'}
            可以在任务的「跟踪」页签里添加记录，并在「结果」里填上数值（例如 10.25），伙伴会把它当作测量值画到图上。
          </p>
        </div>
      )}
    </Section>
  );
}
