/**
 * 「本周和以后」卡片（工作台合并）
 *
 * 原「后续计划」页签里的「即将到期」并入「我的今日」后放在这里：
 * 列出今天以后到期的任务，先列近 7 天内到期的，再列更晚的。
 * 今天到期、已经逾期的任务在「我的今日」的其他卡片里，这里不重复。
 *
 * 列出谁的任务（数据范围与「我的今日」的其他卡片相同，见 pages/dashboard/shared.tsx 的 useFilteredData）：
 * - 管理员在团队整体视图下：整个团队的任务，每条写出负责人
 * - 管理员正在查看某位成员：只列这位成员的任务
 * - 其他人：只列自己负责或参与的任务，不写负责人
 * 点一条任务，打开它的详情。内容的分组规则见 weekAndBeyond.ts。
 *
 * 「今天」按本地日期算（lib/assistant/core 的 todayISO），与页面上其他按日期显示的内容一致；
 * 调用方也可以通过 today 传入。不能用世界时（UTC）的日期，否则在北京时间 0 点到 8 点之间会差一天。
 */
import { useMemo } from 'react';
import { CalendarDays } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { isAdminRole } from '@/lib/roleUtils';
import { todayISO } from '@/lib/assistant/core';
import { EmptyState } from '@/components/ui/EmptyState';
import { priorityColors, priorityLabels, statusLabels, useFilteredData } from '@/pages/dashboard/shared';
import { daysUntil, dueLabel, splitUpcoming } from './weekAndBeyond';

interface WeekAndBeyondCardProps {
  onOpenDetail: (id: string, type: 'goal' | 'project' | 'task') => void;
  /** 今天的日期（YYYY-MM-DD，按本地日期）；不传时取本地的今天 */
  today?: string;
}

/** 列表的一行会用到的任务字段 */
interface RowTask {
  id: string;
  title: string;
  dueDate: string;
  status: string;
  priority: string;
  leaderId?: string | null;
}

/** 近 7 天内到期的时间说明：越近越醒目 */
function soonTone(dueDate: string, today: string): string {
  const left = daysUntil(dueDate, today);
  return left <= 1 ? 'text-red-600 bg-red-50' : left <= 3 ? 'text-orange-600 bg-orange-50' : 'text-blue-600 bg-blue-50';
}

export default function WeekAndBeyondCard({ onOpenDetail, today: todayProp }: WeekAndBeyondCardProps) {
  const { state } = useStore();
  // 任务范围与「我的今日」的其他卡片相同：团队整体视图下是全部任务，查看某位成员时是这位成员负责或参与的任务
  const { memberTasks, isTeamView, getMemberName } = useFilteredData();
  // 「今天」按本地日期算，与「我的今日」的其他卡片用同一个「今天」：今天到期的任务只在「到期今日」里出现
  const today = todayProp ?? todayISO();
  const userId = state.currentUser?.id;
  const isAdmin = isAdminRole(state.currentUser?.role);
  // 管理员：传进来的任务已经按当前查看的范围筛过，这里不再按「与我有关」筛，所以能看到整个团队的任务。
  // 其他人：只列自己负责或参与的
  const everyone = isAdmin;
  // 管理员在团队整体视图下看的是整个团队的任务，每条写出负责人；只看一个人时不写
  const showOwner = isAdmin && isTeamView;
  const { soon, later } = useMemo(
    () => splitUpcoming(memberTasks, userId, today, { everyone }),
    [memberTasks, userId, today, everyone],
  );
  const total = soon.length + later.length;
  // 两组都有内容时，分别标出哪几条是近 7 天的、哪几条是更晚的
  const showGroupLabels = soon.length > 0 && later.length > 0;

  const row = (task: RowTask, group: 'soon' | 'later') => (
    <button
      key={task.id}
      type="button"
      onClick={() => onOpenDetail(task.id, 'task')}
      data-testid="week-and-beyond-item"
      data-group={group}
      className="w-full flex items-center gap-3 px-4 md:px-5 py-2.5 hover:bg-muted/30 transition-colors text-left"
    >
      <span className={`text-xs px-2 py-0.5 rounded-full font-medium shrink-0 ${group === 'soon' ? soonTone(task.dueDate, today) : 'text-muted-foreground bg-muted'}`}>
        {dueLabel(task.dueDate, today, group)}
      </span>
      <span className="flex-1 min-w-0 text-sm font-medium truncate" data-testid="week-and-beyond-item-title">{task.title}</span>
      {/* 整个团队的任务里写出负责人是谁，一眼能分清是谁的事 */}
      {showOwner && (
        <span className="text-xs text-muted-foreground shrink-0 max-w-[6em] truncate" data-testid="week-and-beyond-item-owner">
          {task.leaderId ? getMemberName(task.leaderId) : '未指定负责人'}
        </span>
      )}
      {/* 大部分任务是「待处理」，不逐行重复；只标出进行中、已阻塞这类需要知道的状态 */}
      {task.status !== 'todo' && statusLabels[task.status] && <span className="text-xs text-muted-foreground shrink-0">{statusLabels[task.status]}</span>}
      <span className={`text-[10px] px-1.5 py-0.5 rounded border shrink-0 ${priorityColors[task.priority] || ''}`}>{priorityLabels[task.priority] || task.priority}</span>
    </button>
  );

  return (
    <section className="bg-card rounded-xl border border-border shadow-sm" data-testid="week-and-beyond-card">
      <div className="flex items-center gap-2 px-4 md:px-5 py-4 border-b border-border">
        <CalendarDays size={18} className="text-rose-500" />
        <h2 className="font-semibold text-sm md:text-base">本周和以后</h2>
        {showOwner && <span className="text-xs text-muted-foreground" data-testid="week-and-beyond-scope">整个团队</span>}
        {total > 0 && <span className="text-xs text-muted-foreground">{total}项</span>}
      </div>
      {total === 0 ? (
        <EmptyState icon={CalendarDays} title="今天以后暂时没有到期的事项" variant="positive" compact />
      ) : (
        <div>
          {soon.length > 0 && (
            <div data-testid="week-and-beyond-soon">
              {showGroupLabels && <div className="px-4 md:px-5 pt-3 pb-1 text-xs text-muted-foreground">近 7 天内到期</div>}
              <div className="divide-y divide-border">{soon.map(task => row(task, 'soon'))}</div>
            </div>
          )}
          {later.length > 0 && (
            <div data-testid="week-and-beyond-later" className={soon.length > 0 ? 'border-t border-border' : undefined}>
              {showGroupLabels && <div className="px-4 md:px-5 pt-3 pb-1 text-xs text-muted-foreground">更晚到期</div>}
              <div className="divide-y divide-border">{later.map(task => row(task, 'later'))}</div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
