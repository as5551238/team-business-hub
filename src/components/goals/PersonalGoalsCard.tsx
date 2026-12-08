/**
 * 我的目标（仅本人可见）
 *
 * 成长目标 / 习惯 / 倒数日全部保存在本人设备的 localStorage（见 lib/personalSpace），
 * 不写全局 store、不上云。这里只用 useStore() 读取「当前用户 id」和「团队目标列表」。
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Check, Flame, Link2, Lock, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { useStore } from '@/store/useStore';
import ViewModeSwitch from '@/components/ViewModeSwitch';
import { cn } from '@/lib/utils';
import type { Goal } from '@/types';
import {
  addCountdown, addGrowthGoal, addHabit, daysLeft, dismissNudge, habitCheckedOn, habitStreak,
  isoToday, listCountdowns, listGrowthGoals, listHabits, removeCountdown, removeGrowthGoal, removeHabit,
  shouldNudge, toggleHabitToday, updateGrowthGoal, weekDays,
  type Countdown, type GrowthGoal, type Habit,
} from '@/lib/personalSpace';

type Tab = 'growth' | 'life';

const TABS = [
  { value: 'growth', label: '成长目标' },
  { value: 'life', label: '习惯与生活' },
];

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];
const PRIVACY_NOTE = '习惯、倒数日和个人成长目标只保存在你的设备上，不计入任何团队统计。';
const NUDGE_TEXT = '把成长目标挂到团队目标上，你的学习和团队的方向就对上了。挂不挂由你决定。';

const INPUT = 'border border-border rounded-lg px-3 py-2 text-sm bg-card focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary';
const BTN_PRIMARY = 'inline-flex items-center gap-1.5 bg-primary text-primary-foreground px-3 py-2 rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
const BTN_PLAIN = 'inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-border hover:bg-muted transition-colors';
const BTN_ICON_DELETE = 'p-1 rounded text-muted-foreground hover:text-destructive hover:bg-muted transition-colors shrink-0';

function countdownLabel(left: number): { text: string; cls: string } {
  if (Number.isNaN(left)) return { text: '日期无效', cls: 'text-muted-foreground' };
  if (left === 0) return { text: '就是今天', cls: 'text-primary font-medium' };
  if (left > 0) return { text: `还有 ${left} 天`, cls: left <= 7 ? 'text-primary font-medium' : 'text-muted-foreground' };
  return { text: `已过去 ${-left} 天`, cls: 'text-muted-foreground' };
}

/** 最近 7 天里的一天：今天可点，过去的只读，未来的灰掉 */
function DayCell({ day, weekday, today, checked, onToggle }: {
  day: string;
  weekday: string;
  today: string;
  checked: boolean;
  onToggle: () => void;
}) {
  const isToday = day === today;
  const isFuture = day > today;
  const label = `${Number(day.slice(5, 7))}月${Number(day.slice(8, 10))}日`;
  return (
    <div className="flex flex-col items-center gap-1">
      <span className="text-[10px] text-muted-foreground">{weekday}</span>
      {isToday ? (
        <button
          type="button"
          onClick={onToggle}
          aria-pressed={checked}
          aria-label={`${label}（今天）${checked ? '已打卡，点击取消' : '打卡'}`}
          title={checked ? '点击取消今天的打卡' : '给今天打卡'}
          className={cn(
            'w-8 h-8 rounded-full border-2 flex items-center justify-center transition-colors',
            checked ? 'bg-primary border-primary text-primary-foreground' : 'border-primary text-primary hover:bg-primary/10',
          )}
        >
          {checked && <Check size={14} />}
        </button>
      ) : (
        <span
          role="img"
          aria-label={`${label}${checked ? '已打卡' : isFuture ? '还没到' : '未打卡'}`}
          title={checked ? '已打卡' : isFuture ? '还没到' : '未打卡（过去的日期不能补打卡）'}
          className={cn(
            'w-8 h-8 rounded-full border-2 flex items-center justify-center',
            checked ? 'bg-primary/60 border-primary/60 text-primary-foreground' : isFuture ? 'border-border/50 bg-muted/40' : 'border-border text-muted-foreground',
          )}
        >
          {checked && <Check size={14} />}
        </span>
      )}
    </div>
  );
}

export function PersonalGoalsCard() {
  const uid = useStore().state.currentUser?.id;
  // 没有登录用户时，没有「个人内容」可显示
  if (!uid) return null;
  // 以 uid 作为 key：换了登录用户时整块重建，不会残留上一个人的个人内容
  return <PersonalGoalsBody key={uid} uid={uid} />;
}

function PersonalGoalsBody({ uid }: { uid: string }) {
  const teamGoals: Goal[] = useStore().state.goals;
  const [tab, setTab] = useState<Tab>('growth');
  const [today, setToday] = useState(isoToday);
  const [goals, setGoals] = useState<GrowthGoal[]>(() => listGrowthGoals(uid));
  const [habits, setHabits] = useState<Habit[]>(() => listHabits(uid));
  const [countdowns, setCountdowns] = useState<Countdown[]>(() => listCountdowns(uid));
  const [nudge, setNudge] = useState<boolean>(() => shouldNudge(uid, today));
  const [linkTarget, setLinkTarget] = useState<GrowthGoal | null>(null);
  const [linkChoice, setLinkChoice] = useState('');
  const [newGoal, setNewGoal] = useState('');
  const [newHabit, setNewHabit] = useState({ name: '', target: '' });
  const [newCountdown, setNewCountdown] = useState({ name: '', date: '' });

  // 页面切回前台时重新取「今天」，避免页面开着过了零点还按前一天计算；顺带重新判断挂接提示
  useEffect(() => {
    const refresh = () => {
      const t = isoToday();
      setToday(t);
      setNudge(shouldNudge(uid, t));
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [uid]);

  /** 成长目标每次变化后，同时重新判断是否需要显示挂接提示 */
  const applyGoals = (next: GrowthGoal[]) => {
    setGoals(next);
    setNudge(shouldNudge(uid, today));
  };

  /** 可以挂接的团队目标：未完成（不是已完成 / 已取消）、未删除 */
  const openGoals = useMemo(
    () => teamGoals.filter(g => !g.deletedAt && g.status !== 'done' && g.status !== 'cancelled'),
    [teamGoals],
  );
  const week = useMemo(() => weekDays(today), [today]);
  /** 倒数日按远近排列（无效日期排在最后） */
  const sortedCountdowns = useMemo(() => {
    const left = (c: Countdown) => {
      const n = daysLeft(c.date, today);
      return Number.isNaN(n) ? Infinity : n;
    };
    return [...countdowns].sort((a, b) => left(a) - left(b));
  }, [countdowns, today]);

  const openLinkDialog = (g: GrowthGoal) => {
    // 原来挂的团队目标如果已经不在可选范围里，就回到「不挂接」
    setLinkChoice(g.on && openGoals.some(t => t.id === g.on) ? g.on : '');
    setLinkTarget(g);
  };

  const confirmLink = () => {
    if (linkTarget) applyGoals(updateGrowthGoal(uid, linkTarget.id, { on: linkChoice || null }));
    setLinkTarget(null);
  };

  const removeGoal = (g: GrowthGoal) => {
    if (confirm(`确认删除成长目标「${g.title}」？`)) applyGoals(removeGrowthGoal(uid, g.id));
  };

  /** 删除习惯会连同打卡记录一起删除，所以先确认 */
  const removeHabitItem = (h: Habit) => {
    if (confirm(`确认删除习惯「${h.name}」？打卡记录会一起删除。`)) setHabits(removeHabit(uid, h.id));
  };

  const dismissNudgeNow = () => {
    dismissNudge(uid, today);
    setNudge(false);
  };

  const submitGoal = (e: React.FormEvent) => {
    e.preventDefault();
    applyGoals(addGrowthGoal(uid, { title: newGoal }));
    setNewGoal('');
  };

  const submitHabit = (e: React.FormEvent) => {
    e.preventDefault();
    setHabits(addHabit(uid, newHabit));
    setNewHabit({ name: '', target: '' });
  };

  const submitCountdown = (e: React.FormEvent) => {
    e.preventDefault();
    setCountdowns(addCountdown(uid, newCountdown));
    setNewCountdown({ name: '', date: '' });
  };

  const unlinked = goals.find(g => !g.on);

  return (
    <section className="bg-card rounded-xl border p-4 md:p-5 space-y-4" aria-label="我的目标">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-base font-semibold">我的目标</h2>
          <span
            className="inline-flex items-center gap-1 text-[10px] text-muted-foreground border border-border rounded-full px-2 py-0.5 shrink-0"
            title="只保存在你的设备上，其他人看不到"
          >
            <Lock size={10} /> 仅本人可见
          </span>
        </div>
        <ViewModeSwitch items={TABS} value={tab} onChange={v => setTab(v as Tab)} size="sm" />
      </div>

      {tab === 'growth' ? (
        <div className="space-y-3">
          {nudge && (
            <div role="status" className="flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs">
              <Sparkles size={14} className="text-primary mt-0.5 shrink-0" />
              <div className="flex-1 min-w-0">
                <p>{NUDGE_TEXT}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" onClick={() => { if (unlinked) openLinkDialog(unlinked); }} className={BTN_PRIMARY}>
                    看看可以挂到哪里
                  </button>
                  <button type="button" onClick={dismissNudgeNow} className={BTN_PLAIN}>
                    暂时不用
                  </button>
                </div>
              </div>
            </div>
          )}

          <form onSubmit={submitGoal} className="flex gap-2">
            <input
              value={newGoal}
              onChange={e => setNewGoal(e.target.value)}
              placeholder="写一条想提升的方向，例：学会用数据说话"
              aria-label="新的成长目标"
              className={cn(INPUT, 'flex-1 min-w-0')}
            />
            <button type="submit" disabled={!newGoal.trim()} className={BTN_PRIMARY}>
              <Plus size={16} /> 添加
            </button>
          </form>

          {goals.length === 0 ? (
            <p className="text-xs text-muted-foreground py-2">还没有成长目标。写下一件你想学会、或想做得更好的事。</p>
          ) : (
            <ul className="space-y-2">
              {goals.map(g => {
                const linked = g.on ? teamGoals.find(t => t.id === g.on && !t.deletedAt) : undefined;
                return (
                  <li key={g.id} className="rounded-lg border p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-medium break-all">{g.title}</span>
                      <button type="button" aria-label={`删除成长目标「${g.title}」`} onClick={() => removeGoal(g)} className={BTN_ICON_DELETE}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={g.progress}
                        aria-label={`「${g.title}」的进度`}
                        onChange={e => applyGoals(updateGrowthGoal(uid, g.id, { progress: Number(e.target.value) }))}
                        className="flex-1 accent-primary"
                      />
                      <span className="w-10 text-right text-xs text-muted-foreground tabular-nums">{g.progress}%</span>
                    </div>
                    {linked ? (
                      <p className="text-xs text-muted-foreground break-all">
                        已挂到「{linked.title}」· 挂接只记录在你的设备上，其他人看不到
                        <button type="button" onClick={() => openLinkDialog(g)} className="ml-2 text-primary hover:underline">
                          更改
                        </button>
                      </p>
                    ) : (
                      <button type="button" onClick={() => openLinkDialog(g)} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                        <Link2 size={12} /> {g.on ? '原来挂的团队目标已不在，重新挂接' : '挂接到团队目标'}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">习惯</h3>
            <form onSubmit={submitHabit} className="flex flex-wrap gap-2">
              <input
                value={newHabit.name}
                onChange={e => setNewHabit({ ...newHabit, name: e.target.value })}
                placeholder="习惯，例：阅读"
                aria-label="习惯名称"
                className={cn(INPUT, 'flex-1 min-w-[120px]')}
              />
              <input
                value={newHabit.target}
                onChange={e => setNewHabit({ ...newHabit, target: e.target.value })}
                placeholder="目标，例：每天 20 分钟"
                aria-label="习惯目标"
                className={cn(INPUT, 'flex-1 min-w-[140px]')}
              />
              <button type="submit" disabled={!newHabit.name.trim()} className={BTN_PRIMARY}>
                <Plus size={16} /> 添加
              </button>
            </form>
            {habits.length === 0 ? (
              <p className="text-xs text-muted-foreground py-1">还没有习惯。从一个小到不会失败的动作开始。</p>
            ) : (
              <ul className="space-y-2">
                {habits.map(h => (
                  <li key={h.id} className="rounded-lg border p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-sm font-medium break-all">{h.name}</span>
                          {h.target && <span className="ml-2 text-xs text-muted-foreground break-all">{h.target}</span>}
                        </div>
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground shrink-0">
                          <Flame size={12} /> 连续 {habitStreak(h, today)} 天
                        </span>
                        <button type="button" aria-label={`删除习惯「${h.name}」`} onClick={() => removeHabitItem(h)} className={BTN_ICON_DELETE}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                    <div className="flex justify-between">
                      {week.map((day, i) => (
                        <DayCell
                          key={day}
                          day={day}
                          weekday={WEEKDAYS[i]}
                          today={today}
                          checked={habitCheckedOn(h, day)}
                          onToggle={() => setHabits(toggleHabitToday(uid, h.id, today))}
                        />
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <Calendar size={14} className="text-muted-foreground" /> 倒数日
            </h3>
            <form onSubmit={submitCountdown} className="flex flex-wrap gap-2">
              <input
                value={newCountdown.name}
                onChange={e => setNewCountdown({ ...newCountdown, name: e.target.value })}
                placeholder="名称，例：年会"
                aria-label="倒数日名称"
                className={cn(INPUT, 'flex-1 min-w-[120px]')}
              />
              <input
                type="date"
                value={newCountdown.date}
                onChange={e => setNewCountdown({ ...newCountdown, date: e.target.value })}
                aria-label="倒数日日期"
                className={cn(INPUT, 'min-w-[150px]')}
              />
              <button type="submit" disabled={!newCountdown.name.trim() || !newCountdown.date} className={BTN_PRIMARY}>
                <Plus size={16} /> 添加
              </button>
            </form>
            {sortedCountdowns.length === 0 ? (
              <p className="text-xs text-muted-foreground py-1">还没有倒数日。记下值得期待的一天。</p>
            ) : (
              <ul className="divide-y rounded-lg border">
                {sortedCountdowns.map(c => {
                  const label = countdownLabel(daysLeft(c.date, today));
                  return (
                    <li key={c.id} className="flex items-center justify-between gap-2 px-3 py-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">{c.name}</div>
                        <div className="text-xs text-muted-foreground">{c.date}</div>
                      </div>
                      <span className={cn('text-xs shrink-0 tabular-nums', label.cls)}>{label.text}</span>
                      <button type="button" aria-label={`删除倒数日「${c.name}」`} onClick={() => setCountdowns(removeCountdown(uid, c.id))} className={BTN_ICON_DELETE}>
                        <Trash2 size={14} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      <p className="text-[11px] text-muted-foreground">{PRIVACY_NOTE}</p>

      {linkTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/50" onClick={() => setLinkTarget(null)} />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="挂接到团队目标"
            onKeyDown={e => { if (e.key === 'Escape') setLinkTarget(null); }}
            className="relative bg-card rounded-xl shadow-xl border w-full max-w-md animate-slide-up"
          >
            <div className="px-5 md:px-6 py-4 border-b flex items-center justify-between">
              <h3 className="font-semibold">挂接到团队目标</h3>
              <button type="button" aria-label="关闭" onClick={() => setLinkTarget(null)} className="p-1 rounded hover:bg-muted">
                <X size={16} />
              </button>
            </div>
            <div className="px-5 md:px-6 py-4 space-y-3">
              <p className="text-xs text-muted-foreground break-all">为「{linkTarget.title}」选择一个团队目标。挂不挂由你决定。</p>
              <select
                autoFocus
                value={linkChoice}
                onChange={e => setLinkChoice(e.target.value)}
                aria-label="选择团队目标"
                className={cn(INPUT, 'w-full')}
              >
                <option value="">不挂接</option>
                {openGoals.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
              </select>
              {openGoals.length === 0 && (
                <p className="text-xs text-muted-foreground">现在没有未完成的团队目标可以挂接。</p>
              )}
            </div>
            <div className="px-5 md:px-6 py-4 border-t flex justify-end gap-3">
              <button type="button" onClick={() => setLinkTarget(null)} className="text-xs px-4 py-2 rounded-lg hover:bg-muted transition-colors">取消</button>
              <button type="button" onClick={confirmLink} className="text-xs px-4 py-2 rounded-lg font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors">确定</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
