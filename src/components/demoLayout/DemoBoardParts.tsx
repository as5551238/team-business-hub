/**
 * 工作台和目标两个演示页面共用的小组件。
 * 提示条、弹层、遮罩、进度条用同目录 DemoUi 里已有的（DemoToast / DemoModal / DemoMask / Pbar）。
 */
import { useEffect, useState, type ReactNode } from 'react';
import { daysLeft, habitCheckedOn, weekDays, type Countdown, type Habit } from '@/lib/personalSpace';
import type { KpiCounts } from './DemoBoardData';
import { useEscapeClose } from './DemoBoardView';

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

/** 业务 / 成长 / 生活 三种标签（演示里的 kindTag） */
export function KindTag({ kind }: { kind: '业务' | '成长' | '生活' }) {
  const tag = kind === '业务' ? 't-biz' : kind === '成长' ? 't-grow' : 't-life';
  return <span className={'tag ' + tag}>{kind}</span>;
}

/** 演示顶部的四个数字：逾期 / 今日到期 / 进行中 / 已完成 */
export function Kpis({ counts }: { counts: KpiCounts }) {
  return (
    <div className="kpis">
      <div className="kpi"><b>{counts.overdue}</b><span>逾期</span></div>
      <div className="kpi"><b>{counts.dueToday}</b><span>今日到期</span></div>
      <div className="kpi"><b>{counts.inProgress}</b><span>进行中</span></div>
      <div className="kpi"><b>{counts.done}</b><span>已完成</span></div>
    </div>
  );
}

/** 习惯这一周的打卡圆点（演示里的 habitDots）：只有今天可以点，点一下打卡、再点一下取消 */
export function HabitDots({ habit, today, onToggle }: { habit: Habit; today: string; onToggle: () => void }) {
  const week = weekDays(today);
  const todayIndex = week.indexOf(today);
  return (
    <span className="dots">
      {week.map((day, index) => {
        const checked = habitCheckedOn(habit, day);
        const isToday = index === todayIndex;
        return (
          <button
            key={day}
            type="button"
            className={'dot' + (checked ? ' on' : '') + (isToday ? ' today' : '')}
            disabled={!isToday}
            aria-label={`周${WEEKDAYS[index]}${checked ? '已完成' : '未完成'}`}
            onClick={onToggle}
          />
        );
      })}
    </span>
  );
}

/** 倒数日（演示里的「名称 · 日期 · 还有 N 天」） */
export function CountdownRows({ countdowns, today }: { countdowns: Countdown[]; today: string }) {
  return (
    <>
      {countdowns.map(countdown => {
        const left = daysLeft(countdown.date, today);
        let text: string;
        if (Number.isNaN(left)) text = '日期无效';
        else if (left > 0) text = `${countdown.date} · 还有 ${left} 天`;
        else if (left === 0) text = `${countdown.date} · 就是今天`;
        else text = `${countdown.date} · 已过去 ${-left} 天`;
        return (
          <div key={countdown.id} className="kv">
            <span>{countdown.name}</span>
            <span className="pill">{text}</span>
          </div>
        );
      })}
    </>
  );
}

/** 从右侧滑出的抽屉（演示里的 #drawer） */
export function DemoBoardDrawer({ open, onClose, label, children }: {
  open: boolean; onClose: () => void; label: string; children: ReactNode;
}) {
  useEscapeClose(open, onClose);
  // mounted：是否渲染在页面里；shown：是否加了 on（on 用来播放滑入动画）
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  // 打开时立即渲染并先不加 on；关闭时立即去掉 on（播放滑出动画）
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    setShown(false);
    if (open) setMounted(true);
  }
  // 打开：下一帧再加 on；关闭：等滑出动画结束后再从页面里移除（与演示的过渡一致）
  useEffect(() => {
    if (open) {
      let inner = 0;
      const outer = window.requestAnimationFrame(() => {
        inner = window.requestAnimationFrame(() => setShown(true));
      });
      return () => {
        window.cancelAnimationFrame(outer);
        window.cancelAnimationFrame(inner);
      };
    }
    const timer = window.setTimeout(() => setMounted(false), 240);
    return () => window.clearTimeout(timer);
  }, [open]);
  if (!mounted) return null;
  return (
    <div className={shown ? 'drawer on' : 'drawer'} role="dialog" aria-modal="true" aria-label={label}>
      <button type="button" className="x" aria-label="关闭" onClick={onClose}>✕</button>
      {children}
    </div>
  );
}
