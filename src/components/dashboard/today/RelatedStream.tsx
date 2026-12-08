/**
 * 「与我相关」信息流（今日看板的一块；只随今日看板出现在优化布局下）
 *
 * 三类内容合在一起、按时间倒序显示，每条写明谁、做了什么、针对哪条事项、什么时候：
 * - 别人在我的任务或目标下发表的评论；
 * - 我负责的、最近 7 天被别人更新过的任务（只列系统记录得下是谁做的那几类更新）；
 * - 我收到或发出的认可。
 * 挑哪些内容、怎么排序都在 src/lib/todayBoard.ts 的 buildRelatedStream 里；这里只负责展示。
 */
import { useMemo, useState } from 'react';
import { Award, MessageSquare, RefreshCw } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { useNavLayout } from '@/lib/navLayout';
import { dayKey } from '@/lib/interactions';
import { RELATED_SHOW_LIMIT, RELATED_UPDATE_DAYS, buildRelatedStream, type RelatedItem, type RelatedKind } from '@/lib/todayBoard';

const BTN = 'inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-border hover:bg-muted transition-colors';

const KIND_META: Record<RelatedKind, { icon: typeof MessageSquare; label: string; className: string }> = {
  comment: { icon: MessageSquare, label: '评论', className: 'bg-purple-50 text-purple-600 dark:bg-purple-900/20 dark:text-purple-300' },
  'task-update': { icon: RefreshCw, label: '更新', className: 'bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:text-blue-300' },
  recognition: { icon: Award, label: '认可', className: 'bg-pink-50 text-pink-600 dark:bg-pink-900/20 dark:text-pink-300' },
};

const TYPE_LABEL: Record<NonNullable<RelatedItem['itemType']>, string> = { goal: '目标', project: '项目', task: '任务' };

/** 今天只写时刻，昨天注明「昨天」，更早的写日期 */
function showTime(value: string, today: string): string {
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = new Date(time);
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (day === today) return clock;
  if (day === yesterdayOf(today)) return `昨天 ${clock}`;
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

/** 前一天的本地日期 YYYY-MM-DD（按日历计算，不受夏令时影响） */
function yesterdayOf(day: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return '';
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) - 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

export default function RelatedStream({ onOpenDetail }: { onOpenDetail?: (id: string, type: 'goal' | 'project' | 'task') => void }) {
  const { state } = useStore();
  const [layout] = useNavLayout();
  /** 默认只显示前几条，点「显示全部」后显示全部 */
  const [expanded, setExpanded] = useState(false);
  const userId = state.currentUser?.id ?? '';
  const { tasks, goals, projects, members, comments, notifications, activities } = state;
  const items = useMemo(
    () => buildRelatedStream({ tasks, goals, projects, members, comments, notifications, activities }, userId, new Date()),
    [tasks, goals, projects, members, comments, notifications, activities, userId],
  );

  // 双保险：今日看板只在优化布局下挂载，这里再确认一次
  if (layout !== 'optimized') return null;

  const todayKey = dayKey();
  const shown = expanded ? items : items.slice(0, RELATED_SHOW_LIMIT);
  const hidden = items.length - shown.length;

  return (
    <div data-testid="today-related">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <h3 className="text-sm font-semibold m-0 flex items-center gap-1.5">
          <MessageSquare size={14} className="text-teal-600" />
          与我相关
        </h3>
        <span className="text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded">{items.length}</span>
        <span className="text-xs font-normal text-muted-foreground">评论、别人对我负责的任务做过的更新（最近 {RELATED_UPDATE_DAYS} 天）、认可</span>
      </div>

      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground m-0" data-testid="related-empty">最近没有与你相关的新动态。</p>
      ) : (
        <ul className="space-y-1.5 m-0 p-0 list-none">
          {shown.map(item => {
            const meta = KIND_META[item.kind];
            const Icon = meta.icon;
            // 可以点开看的事项：目标、项目、任务（认可没有关联事项时为 null）
            const itemType = item.itemType === 'goal' || item.itemType === 'project' || item.itemType === 'task' ? item.itemType : null;
            const itemText = itemType && item.itemTitle ? ` · ${TYPE_LABEL[itemType]}「${item.itemTitle}」` : '';
            return (
              <li key={item.id} className="flex items-start gap-2 text-xs" data-testid="related-item" data-kind={item.kind}>
                <span className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${meta.className}`} title={meta.label}>
                  <Icon size={13} />
                </span>
                <div className="flex-1 min-w-0">
                  <p className="m-0 break-words">
                    <span className="text-foreground font-medium">{item.mine ? '你' : item.who}</span>
                    {` ${item.what}`}
                    {itemText && itemType && (onOpenDetail && item.itemId ? (
                      <button
                        type="button"
                        className="text-primary hover:underline break-all text-left"
                        onClick={() => { if (item.itemId) onOpenDetail(item.itemId, itemType); }}
                        title={`打开${TYPE_LABEL[itemType]}「${item.itemTitle}」`}
                      >
                        {itemText}
                      </button>
                    ) : (
                      <span className="text-muted-foreground break-all">{itemText}</span>
                    ))}
                  </p>
                  {item.detail && <p className="text-[11px] text-muted-foreground m-0 mt-0.5 line-clamp-2 break-words">{item.detail}</p>}
                </div>
                <span className="text-muted-foreground shrink-0 tabular-nums">{showTime(item.at, todayKey)}</span>
              </li>
            );
          })}
        </ul>
      )}

      {items.length > RELATED_SHOW_LIMIT && (
        <button type="button" className={`${BTN} mt-2`} onClick={() => setExpanded(value => !value)} data-testid="related-toggle">
          {expanded ? '只看最近几条' : `显示全部（还有 ${hidden} 条）`}
        </button>
      )}
    </div>
  );
}
