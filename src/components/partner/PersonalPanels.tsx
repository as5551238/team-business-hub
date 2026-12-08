/**
 * 个人伙伴的面板：只根据当前用户自己的任务、目标、项目计算，不修改任何数据
 */
import { useMemo, useState } from 'react';
import { RefreshCw, Sun, ClipboardList, BarChart3, Target } from 'lucide-react';
import { useStore } from '@/store/useStore';
import {
  buildTodayBrief, buildTracking, buildWeekStats, tutorPoints, tutorFeedback, buildPersonalReview,
  TODAY_TOP_SIZE, NO_TIME_LOG_TEXT,
  type BriefItem, type TrackingItem,
} from '@/lib/partnerAgents';
import { PartnerPanel, EmptyLine, Chip, ItemLine, StatTile } from './Panel';
import { BTN_PRIMARY, dataOf, usePartnerNow } from './shared';

function BriefLines({ items, tone }: { items: BriefItem[]; tone: 'neutral' | 'warn' | 'danger' }) {
  if (items.length === 0) return null;
  return (
    <ul className="divide-y divide-border/50">
      {items.map(item => (
        <ItemLine key={`${item.kind}-${item.id}`} label={item.reason} title={item.title} tone={tone} />
      ))}
    </ul>
  );
}

function TrackingGroup({ title, items }: { title: string; items: TrackingItem[] }) {
  return (
    <div>
      <h3 className="text-xs font-semibold text-muted-foreground mb-1">{title}{items.length > 0 && `（${items.length}）`}</h3>
      {items.length === 0 ? (
        <EmptyLine>没有需要留意的</EmptyLine>
      ) : (
        <ul className="divide-y divide-border/50">
          {items.map(item => (
            <ItemLine
              key={`${item.kind}-${item.id}`}
              label={item.status}
              title={item.title}
              detail={item.detail}
              tone={item.kind === 'task' ? 'danger' : 'warn'}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

/** 今日简报：点「生成」后才显示，生成后内容随数据实时更新 */
export function TodayBriefPanel() {
  const { state } = useStore();
  const now = usePartnerNow();
  const userId = state.currentUser?.id ?? '';
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const { tasks, goals, projects, members, comments } = state;

  const brief = useMemo(
    () => (generatedAt ? buildTodayBrief(dataOf({ tasks, goals, projects, members, comments }), userId, now) : null),
    [generatedAt, tasks, goals, projects, members, comments, userId, now],
  );

  return (
    <PartnerPanel
      title="今日简报"
      testId="partner-today-brief"
      actions={(
        <button type="button" className={BTN_PRIMARY} onClick={() => setGeneratedAt(new Date().toISOString())} data-testid="partner-brief-generate">
          <RefreshCw size={14} />
          生成
        </button>
      )}
    >
      {!brief ? (
        <EmptyLine>点击「生成」，伙伴会根据你自己的任务、目标和项目整理今天的重点。</EmptyLine>
      ) : (
        <div className="space-y-3" data-testid="partner-brief-result">
          <div className="flex items-center gap-2 flex-wrap">
            <Sun size={16} className="text-amber-500" />
            <span className="text-sm font-medium">{brief.dateText}</span>
            <span className="text-xs text-muted-foreground">生成于 {new Date(generatedAt ?? '').toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}，内容随数据更新</span>
          </div>

          <div>
            <h3 className="text-xs font-semibold text-muted-foreground mb-1">今天最重要的 {Math.min(brief.top.length, TODAY_TOP_SIZE)} 件事</h3>
            {brief.top.length === 0 ? (
              <EmptyLine>没有逾期或今天到期的事，适合推进重要的事。</EmptyLine>
            ) : (
              <ol className="divide-y divide-border/50">
                {brief.top.map((item, index) => (
                  <li key={`${item.kind}-${item.id}`} className="flex items-start gap-2 py-1.5 text-sm">
                    <span className="w-5 h-5 rounded-full bg-primary/10 text-primary text-xs font-bold flex items-center justify-center flex-shrink-0 mt-0.5">{index + 1}</span>
                    <Chip tone={item.reason.includes('逾期') || item.reason.includes('已过') ? 'danger' : 'warn'}>{item.reason}</Chip>
                    <span className="flex-1 min-w-0 break-words">{item.title}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <Chip tone={brief.waiting.length > 0 ? 'warn' : 'neutral'}>等你回应 {brief.waiting.length} 件</Chip>
              <Chip>明天到期 {brief.tomorrow.length} 件</Chip>
            </div>
            {brief.waiting.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold text-muted-foreground mb-1">等你回应</h4>
                <BriefLines items={brief.waiting} tone="warn" />
              </div>
            )}
            <div>
              <h4 className="text-xs font-semibold text-muted-foreground mb-1">提醒</h4>
              {brief.tomorrow.length === 0 ? <EmptyLine>明天没有到期的事</EmptyLine> : <BriefLines items={brief.tomorrow} tone="neutral" />}
            </div>
          </div>
        </div>
      )}
    </PartnerPanel>
  );
}

/** 替你跟踪：用现有数据推导出来的三张清单 */
export function TrackingPanel() {
  const { state } = useStore();
  const now = usePartnerNow();
  const userId = state.currentUser?.id ?? '';
  const { tasks, goals, projects, members, comments } = state;
  const list = useMemo(
    () => buildTracking(dataOf({ tasks, goals, projects, members, comments }), userId, now),
    [tasks, goals, projects, members, comments, userId, now],
  );

  const total = list.overdue.length + list.dueToday.length + list.staleProjects.length;
  return (
    <PartnerPanel title="替你跟踪" hint={total > 0 ? `有 ${total} 件事需要留意` : undefined} testId="partner-tracking">
      <div className="space-y-3">
        {total === 0 && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ClipboardList size={14} />
            没有逾期、今天到期或久未更新的事，一切正常。
          </div>
        )}
        <TrackingGroup title="我负责且已逾期的任务" items={list.overdue} />
        <TrackingGroup title="有参与人且今天到期的任务" items={list.dueToday} />
        <TrackingGroup title="我负责且超过 7 天没有更新的项目" items={list.staleProjects} />
      </div>
    </PartnerPanel>
  );
}

/** 本周替你处理的事：按现有记录统计，不估算耗时 */
export function WeekStatsPanel() {
  const { state } = useStore();
  const now = usePartnerNow();
  const userId = state.currentUser?.id ?? '';
  const { tasks, goals, projects, members, comments } = state;
  const stats = useMemo(
    () => buildWeekStats(dataOf({ tasks, goals, projects, members, comments }), userId, now),
    [tasks, goals, projects, members, comments, userId, now],
  );

  return (
    <PartnerPanel title="本周替你处理的事" hint="按本周的记录统计" testId="partner-week-stats">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatTile value={stats.completedTasks} label="本周完成的任务" />
        <StatTile value={stats.commentsInvolved} label="参与的评论" />
        <StatTile value={stats.goalsDone} label="完成的目标" />
        <StatTile value={stats.projectsDone} label="完成的项目" />
      </div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <BarChart3 size={14} />
        {NO_TIME_LOG_TEXT}
      </div>
    </PartnerPanel>
  );
}

/** 老师：方法要点 + 一个练习 */
export function TutorPanel() {
  const [practice, setPractice] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const points = useMemo(() => tutorPoints(), []);

  function submit() {
    if (!practice.trim()) return;
    setFeedback(tutorFeedback(points));
  }

  return (
    <PartnerPanel title="老师" hint="方法要点：8D 问题解决的第 2、4、6 步" testId="partner-tutor">
      <ul className="space-y-2">
        {points.map(point => (
          <li key={point.code} className="rounded-lg border border-border bg-background/50 p-3">
            <div className="text-sm font-medium">{point.code} {point.title}</div>
            <div className="text-xs text-muted-foreground mt-1">完成条件：{point.criteria}</div>
          </li>
        ))}
        {points.length === 0 && <EmptyLine>方法库里暂时没有找到「8D 问题解决」。</EmptyLine>}
      </ul>

      <div className="space-y-2">
        <label htmlFor="partner-tutor-practice" className="text-xs font-semibold text-muted-foreground">练习：用几句话描述你手头的一个问题</label>
        <textarea
          id="partner-tutor-practice"
          data-testid="partner-tutor-input"
          className="w-full border border-border rounded-lg px-3 py-2 text-sm bg-card focus:outline-none focus:ring-1 focus:ring-primary min-h-[72px]"
          placeholder="问题是什么、在哪里、什么时候发生、涉及多少"
          value={practice}
          onChange={e => setPractice(e.target.value)}
        />
        <div className="flex items-center gap-2">
          <button type="button" className={BTN_PRIMARY} onClick={submit} disabled={!practice.trim()} data-testid="partner-tutor-submit">提交练习</button>
          <span className="text-xs text-muted-foreground">提交后给出固定的自查提示，不会保存练习内容</span>
        </div>
        {feedback && (
          <div role="status" className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm whitespace-pre-wrap" data-testid="partner-tutor-feedback">
            {feedback}
          </div>
        )}
      </div>
    </PartnerPanel>
  );
}

/** 本周个人复盘：点「生成」后才显示 */
export function PersonalReviewPanel() {
  const { state } = useStore();
  const now = usePartnerNow();
  const userId = state.currentUser?.id ?? '';
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const { tasks, goals, projects, members, comments } = state;
  const review = useMemo(
    () => (generatedAt ? buildPersonalReview(dataOf({ tasks, goals, projects, members, comments }), userId, now) : null),
    [generatedAt, tasks, goals, projects, members, comments, userId, now],
  );

  return (
    <PartnerPanel
      title="本周个人复盘"
      testId="partner-personal-review"
      actions={(
        <button type="button" className={BTN_PRIMARY} onClick={() => setGeneratedAt(new Date().toISOString())} data-testid="partner-review-generate">
          <RefreshCw size={14} />
          生成
        </button>
      )}
    >
      {!review ? (
        <EmptyLine>点击「生成」，看看这一周完成了多少、重要的事占多少。</EmptyLine>
      ) : (
        <div className="space-y-3" data-testid="partner-review-result">
          <div className="grid grid-cols-3 gap-3">
            <StatTile value={review.completed} label="本周完成数" />
            <StatTile value={`${review.highPriorityRate}%`} label="高优先级任务占比" />
            <StatTile value={review.highPriorityCount} label="其中高优先级" />
          </div>
          <div className="flex items-start gap-2 text-sm">
            <Target size={16} className="text-primary mt-0.5 flex-shrink-0" />
            <span>
              <span className="font-medium">一条建议：</span>
              {review.suggestion}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">高优先级 = 优先级为「高」或「紧急」的任务；占比按本周完成的任务计算。</p>
        </div>
      )}
    </PartnerPanel>
  );
}
