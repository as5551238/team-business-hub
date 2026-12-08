/**
 * 习惯打卡（今日看板底部的一条；只随今日看板出现在优化布局下）
 *
 * 显示本人每个习惯的名称、目标、最近 7 天（今天所在的这一周，周一到周日）的打卡圆点和连续天数。
 * 今天的圆点可以点，点一下打卡、再点一下取消；过去的日子只能看；还没到的日子灰掉。
 * 习惯和打卡记录只保存在本人设备的 localStorage 里（见 src/lib/personalSpace.ts），所以标注「仅本人可见」。
 * 这里只调用 personalSpace.ts 已有的函数读写，不把任何个人内容写进全局 store。
 */
import { useEffect, useMemo, useState } from 'react';
import { Check, Flame, Lock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useStore } from '@/store/useStore';
import { useViewingMember } from '@/store/hooks';
import { useNavLayout } from '@/lib/navLayout';
import { habitCheckedOn, habitStreak, isoToday, listHabits, toggleHabitToday, weekDays, type Habit } from '@/lib/personalSpace';

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

/** 最近 7 天里的一天：今天可点，过去的只读，还没到的灰掉 */
function DayDot({ day, weekday, today, checked, name, onToggle }: {
  day: string;
  weekday: string;
  today: string;
  checked: boolean;
  name: string;
  onToggle: () => void;
}) {
  const label = `${Number(day.slice(5, 7))}月${Number(day.slice(8, 10))}日`;
  const isToday = day === today;
  const isFuture = day > today;
  return (
    <div className="flex flex-col items-center gap-0.5">
      <span className="text-[10px] text-muted-foreground leading-none">{weekday}</span>
      {isToday ? (
        <button
          type="button"
          onClick={onToggle}
          aria-pressed={checked}
          aria-label={`${label}（今天）${checked ? '已打卡，点击取消' : '打卡'}`}
          title={checked ? '点击取消今天的打卡' : `给「${name}」打卡`}
          data-testid="habit-check-today"
          className={cn(
            'w-6 h-6 rounded-full border-2 flex items-center justify-center transition-colors',
            checked ? 'bg-primary border-primary text-primary-foreground' : 'border-primary text-primary hover:bg-primary/10',
          )}
        >
          {checked && <Check size={12} />}
        </button>
      ) : (
        <span
          role="img"
          aria-label={`${name} ${label}${checked ? '已打卡' : isFuture ? '还没到' : '未打卡'}`}
          title={checked ? '已打卡' : isFuture ? '还没到' : '未打卡（过去的日期不能补打卡）'}
          className={cn(
            'w-6 h-6 rounded-full border-2 flex items-center justify-center',
            checked ? 'bg-primary/60 border-primary/60 text-primary-foreground' : isFuture ? 'border-border/50 bg-muted/40' : 'border-border text-muted-foreground',
          )}
        >
          {checked && <Check size={12} />}
        </span>
      )}
    </div>
  );
}

export default function HabitStrip() {
  const uid = useStore().state.currentUser?.id;
  const { viewingMemberId } = useViewingMember();
  const [layout] = useNavLayout();
  // 双保险：今日看板只在优化布局下挂载，这里再确认一次；没有登录用户、或者管理员切到「查看某位成员」时不显示
  if (layout !== 'optimized' || !uid) return null;
  if (viewingMemberId && viewingMemberId !== uid) return null;
  // 以 uid 作为 key：换了登录用户时整块重建，不会残留上一个人的习惯
  return <HabitStripBody key={uid} uid={uid} />;
}

function HabitStripBody({ uid }: { uid: string }) {
  const [today, setToday] = useState(isoToday);
  const [habits, setHabits] = useState<Habit[]>(() => listHabits(uid));
  const week = useMemo(() => weekDays(today), [today]);

  // 页面切回前台时重新取「今天」并重读习惯：避免页面开着过了零点还按前一天计算，也同步在其他页面添加的习惯
  useEffect(() => {
    const refresh = () => {
      setToday(isoToday());
      setHabits(listHabits(uid));
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [uid]);

  return (
    <div data-testid="habit-strip" aria-label="习惯打卡">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <h3 className="text-sm font-semibold m-0 flex items-center gap-1.5">
          <Flame size={14} className="text-orange-500" />
          习惯打卡
        </h3>
        <span
          className="inline-flex items-center gap-1 text-[10px] text-muted-foreground border border-border rounded-full px-2 py-0.5"
          title="习惯和打卡记录只保存在你的设备上，其他人看不到"
          data-testid="habit-privacy"
        >
          <Lock size={10} />
          仅本人可见
        </span>
        <span className="text-xs font-normal text-muted-foreground">最近 7 天：今天可以点，过去的日子只能看</span>
      </div>

      {habits.length === 0 ? (
        <p className="text-xs text-muted-foreground m-0" data-testid="habit-empty">
          还没有习惯。到「目标」页的「我的目标 › 习惯与生活」里添加。
        </p>
      ) : (
        <ul className="m-0 p-0 list-none grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2">
          {habits.map(habit => (
            <li key={habit.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1" data-testid="habit-item">
              <div className="min-w-0 flex-1 basis-36">
                <span className="text-sm font-medium break-all">{habit.name}</span>
                {habit.target && <span className="ml-2 text-xs text-muted-foreground break-all">{habit.target}</span>}
              </div>
              <div className="flex items-center gap-1" role="group" aria-label={`「${habit.name}」最近 7 天的打卡`}>
                {week.map((day, index) => (
                  <DayDot
                    key={day}
                    day={day}
                    weekday={WEEKDAYS[index]}
                    today={today}
                    checked={habitCheckedOn(habit, day)}
                    name={habit.name}
                    onToggle={() => setHabits(toggleHabitToday(uid, habit.id, today))}
                  />
                ))}
              </div>
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground shrink-0 tabular-nums" data-testid="habit-streak">
                <Flame size={12} />
                连续 {habitStreak(habit, today)} 天
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
