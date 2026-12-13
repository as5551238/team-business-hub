/**
 * 施耐德2027 在工作台「我的今日」里的三个图层。这个文件按需加载：没有选施耐德2027、
 * 或者三个图层都关闭时，调用处不会加载它。
 *
 * - SeTodayTop：电脑端（现有布局和新布局）显示在原有卡片之前。横幅和成长面板并排，下面是五栏快捷入口。
 * - SeTodayMobileBefore：手机端显示在原有卡片之前的深色横幅（紧凑样式）。
 * - SeTodayMobileAfter：手机端显示在原有卡片之后的一行快捷入口和成长面板。
 *
 * 数据范围：横幅和成长面板里的数字都只统计与当前用户有关的记录（本人负责或参与的任务、
 * 提到我的评论、保存在本人浏览器里的成长数据）。
 * 管理员正在查看某位成员时，成长面板不显示（那是成员本人的数据，这里能显示的只会是管理员自己的），
 * 指向成长面板的「成长」入口也一并隐藏，不留点了没有反应的入口。
 * 「是否正在查看别人」由本组件读取应用状态自己判断，不依赖每个调用处记得传入。
 */
import { useEffect, useMemo, useState } from 'react';
import { BookOpen, CheckSquare, FolderKanban, Sun, Target } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { useSe27 } from '@/hooks/useSe27';
import { todayISO } from '@/lib/assistant/core';
import { loadGrowth } from '@/lib/assistant/growth';
import { computeWeeklyProgress, myTasks } from '@/lib/assistant/priorities';
import { loadPartnerTalks } from '@/lib/assistant/partnerTalks';
import { receivedRecognitions } from '@/lib/interactions';
import { toLocalDateISO } from '@/lib/localDate';
import { isItemDeleted } from '@/lib/deletedItems';
import { isNoteDeleted } from '@/store/noteMeta';
import './se2027.css';

interface Facts {
  name: string;
  dueToday: number;
  overdue: number;
  earliestOverdue: string;
  unread: number;
  doneToday: number;
  xp: number;
  /** 本周完成的任务数 */
  weekWins: number;
  /** 连续专注：连续每天都有完成任务的天数（今天还没有完成时，从昨天往前数） */
  focusStreak: number;
  /** 本人写的、归在「学习」下的笔记数 */
  learningNotes: number;
  thanks: number;
  partnerTalks: number;
}

function greetingWord(now: Date = new Date()): string {
  const hour = now.getHours();
  return hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好';
}

/** 当前是否正在查看别人（管理员查看某位成员的界面）。查看自己或没有查看对象时为否 */
function useViewingOther(myId: string | undefined): boolean {
  const { state } = useStore();
  const viewing = state.viewingMemberId;
  return !!viewing && viewing !== myId;
}

/** 横幅和成长面板要用的数字，全部只与当前用户有关 */
function useFacts(): Facts {
  const { state } = useStore();
  const me = state.currentUser;
  const myId = me?.id;
  const name = me?.nickname || me?.name || '';
  const { tasks, comments, notifications } = state;
  // 与伙伴对话的次数保存在本机：有新的对话后界面会收到通知，这里重新读取一次
  const [refreshed, setRefreshed] = useState(0);
  useEffect(() => {
    const refresh = () => setRefreshed(value => value + 1);
    window.addEventListener('tbh-assistant-changed', refresh);
    window.addEventListener('focus', refresh);
    return () => { window.removeEventListener('tbh-assistant-changed', refresh); window.removeEventListener('focus', refresh); };
  }, []);
  return useMemo(() => {
    const today = todayISO();
    const mine = myTasks(tasks, myId);
    const open = mine.filter(task => task.status !== 'done' && task.status !== 'cancelled' && !!task.dueDate);
    const overdueList = open
      .filter(task => (task.dueDate as string) < today)
      .sort((a, b) => (a.dueDate as string).localeCompare(b.dueDate as string));
    const growth = loadGrowth();
    // 每个有完成任务的日期（按本地日期）
    const doneDays = new Set<string>();
    for (const task of mine) {
      if (task.status !== 'done' || typeof task.completedAt !== 'string') continue;
      const completed = new Date(task.completedAt);
      if (!Number.isNaN(completed.getTime())) doneDays.add(toLocalDateISO(completed));
    }
    const cursor = new Date();
    if (!doneDays.has(toLocalDateISO(cursor))) cursor.setDate(cursor.getDate() - 1);
    let focusStreak = 0;
    while (focusStreak < 3660 && doneDays.has(toLocalDateISO(cursor))) {
      focusStreak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    // 回收站里的笔记不算（笔记的删除标记有两种写法，都要识别）
    const learningNotes = state.notes.filter(note => note.createdBy === myId && !isItemDeleted(note) && !isNoteDeleted(note.tags) && (note.folder === '学习' || note.category === '学习' || note.tags.includes('学习'))).length;
    return {
      name,
      dueToday: open.filter(task => task.dueDate === today).length,
      overdue: overdueList.length,
      earliestOverdue: overdueList[0]?.title ?? '',
      unread: (comments ?? []).filter(comment => comment.mentionedMemberIds?.includes(myId ?? '') && !comment.isRead).length,
      // 完成时间按世界时保存：这里要换成本地日期再比较，否则北京时间 0 点到 8 点完成的任务会算到前一天
      doneToday: mine.filter(task => {
        if (task.status !== 'done' || typeof task.completedAt !== 'string') return false;
        const completed = new Date(task.completedAt);
        return !Number.isNaN(completed.getTime()) && toLocalDateISO(completed) === today;
      }).length,
      xp: growth.xp,
      weekWins: computeWeeklyProgress(mine, today).completedThisWeek,
      focusStreak,
      learningNotes,
      thanks: receivedRecognitions(notifications, myId).length,
      partnerTalks: loadPartnerTalks(),
    };
    // refreshed：通知到来后重新计算
  }, [tasks, comments, notifications, state.notes, myId, name, refreshed]);
}

function GrowthPanel() {
  const facts = useFacts();
  // 六个数据格与演示一致，每一格都有真实的数据来源
  const tiles: [string, number | string, string][] = [
    ['成长值', facts.xp, ''],
    ['本周做成的事', facts.weekWins, '件'],
    ['连续专注', facts.focusStreak, '天'],
    ['学习笔记', facts.learningNotes, '条'],
    ['收到的感谢', facts.thanks, '次'],
    ['与伙伴对话', facts.partnerTalks, '次'],
  ];
  return (
    <section className="se27-growth" data-se27-el="growth" data-testid="se27-growth" aria-label="我的成长">
      <h3>我的成长 <span className="se27-private" data-testid="se27-growth-private">仅本人可见</span></h3>
      <div className="se27-tiles">
        {tiles.map(([label, value, unit]) => (
          <div className="se27-tile" key={label}>
            <small>{label}</small>
            <b data-testid={`se27-tile-${label}`}>{value}</b>
            {unit ? <span>{unit}</span> : null}
          </div>
        ))}
      </div>
    </section>
  );
}

/** 深色横幅：问候、三条今日要点、今日完成环、主按钮 */
function Band({ onOpenTasks }: { onOpenTasks?: () => void }) {
  const facts = useFacts();
  const total = facts.dueToday + facts.overdue;
  const percent = facts.doneToday + total > 0 ? Math.round((facts.doneToday / (facts.doneToday + total)) * 100) : 0;
  const circumference = 2 * Math.PI * 34;
  const points: { tone: 'r' | 'a' | ''; text: string; testId?: string }[] = [
    facts.overdue > 0
      ? { tone: 'r', text: `${facts.overdue} 项已逾期，先处理最早的「${facts.earliestOverdue}」`, testId: 'se27-band-overdue' }
      : { tone: '', text: '没有逾期的事项' },
    facts.dueToday > 0
      ? { tone: 'a', text: `${facts.dueToday} 项今天到期`, testId: 'se27-band-today' }
      : { tone: '', text: '今天没有到期的事项' },
    facts.unread > 0 ? { tone: '', text: `${facts.unread} 条提到我的内容还没有看` } : { tone: '', text: '没有还没看的提及' },
  ];
  return (
    <section className="se27-band" data-se27-el="band" data-testid="se27-band" aria-label="今日要点">
      <div>
        <h2>{greetingWord()}{facts.name ? `，${facts.name}` : ''}</h2>
        <p>我是你的伙伴。今天最值得先做的事，我帮你排好了。</p>
        <ul data-testid="se27-band-points">
          {points.map(point => (
            <li key={point.text} className={point.tone} data-testid={point.testId}><i aria-hidden="true" /><span>{point.text}</span></li>
          ))}
        </ul>
        {onOpenTasks && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="se27-life" data-testid="se27-band-go" onClick={onOpenTasks}>去任务中心</button>
          </div>
        )}
      </div>
      <div className="se27-ring" data-testid="se27-band-ring">
        <svg width="92" height="92" viewBox="0 0 92 92" aria-hidden="true">
          <circle cx="46" cy="46" r="34" fill="none" stroke="#434b4d" strokeWidth="8" />
          {/* 进度大于 0 才画绿色弧线；为 0 时不画，避免圆头端点看起来像有一点进度 */}
          {percent > 0 && (
            <circle cx="46" cy="46" r="34" fill="none" stroke="#3dcd58" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(circumference * percent / 100).toFixed(1)} ${circumference.toFixed(1)}`} transform="rotate(-90 46 46)" />
          )}
        </svg>
        <b data-testid="se27-ring-num">{facts.doneToday}/{total}</b>
        <span>今日完成</span>
      </div>
    </section>
  );
}

interface Entry { icon: typeof Target; title: string; page: string; links: { label: string; page: string }[] }

const ENTRIES: Entry[] = [
  { icon: Target, title: '目标', page: 'goals', links: [{ label: '进行中的目标', page: 'goals' }, { label: '目标类别', page: 'goals' }, { label: '新建目标', page: 'goals' }] },
  { icon: FolderKanban, title: '项目', page: 'projects', links: [{ label: '进行中的项目', page: 'projects' }, { label: '已结项的项目', page: 'projects' }, { label: '项目甘特图', page: 'projects' }] },
  { icon: CheckSquare, title: '任务', page: 'tasks', links: [{ label: '今天到期', page: 'tasks' }, { label: '已逾期', page: 'tasks' }, { label: '批量操作', page: 'tasks' }] },
  { icon: BookOpen, title: '知识', page: 'knowledge', links: [{ label: '笔记', page: 'knowledge' }, { label: '质量问题库', page: 'knowledge' }, { label: '模版', page: 'knowledge' }] },
  { icon: Sun, title: '成长', page: 'growth', links: [{ label: '成长值与等级', page: 'growth' }, { label: '本周做成的事', page: 'growth' }, { label: '收到的感谢', page: 'growth' }] },
];

/** 成长面板显示在页面上时才提供「成长」入口：这些入口指向本页的成长面板，面板不在时入口一并隐藏 */
function entriesFor(growthShown: boolean): Entry[] {
  return growthShown ? ENTRIES : ENTRIES.filter(entry => entry.page !== 'growth');
}

function goFromEntry(page: string, onNavigate: (page: string) => void) {
  if (page === 'growth') {
    const panel = document.querySelector('[data-se27-el="growth"]');
    if (panel && typeof panel.scrollIntoView === 'function') panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  onNavigate(page);
}

/**
 * 快捷入口：电脑端是五栏（每栏三个入口）；窗口较窄时改成一行五个入口。
 * 两种排布都在页面里，由样式按窗口宽度决定显示哪一种（新布局在手机宽度下也用这个组件）。
 */
function HubSection({ entries, onNavigate }: { entries: Entry[]; onNavigate: (page: string) => void }) {
  return (
    <section className="se27-card" data-se27-el="hub" data-testid="se27-hub-card" aria-label="快捷入口">
      <h3>快捷入口</h3>
      <div className="se27-hub">
        {entries.map(({ icon: Icon, title, links }) => (
          <div key={title}>
            <h4><Icon size={18} aria-hidden="true" />{title}</h4>
            {links.map(link => <button type="button" key={link.label} onClick={() => goFromEntry(link.page, onNavigate)}>{link.label}</button>)}
          </div>
        ))}
      </div>
      <div className="se27-hub-mini">
        {entries.map(({ icon: Icon, title, page }) => (
          <button type="button" key={title} onClick={() => goFromEntry(page, onNavigate)}><Icon size={20} aria-hidden="true" />{title}</button>
        ))}
      </div>
    </section>
  );
}

/** 电脑端：横幅和成长面板并排，下面是五栏快捷入口。三个图层都关闭时什么都不显示 */
export function SeTodayTop({ onNavigate }: { onNavigate: (page: string) => void }) {
  const on = useSe27();
  const { state } = useStore();
  const band = on.band;
  const growth = on.growth && !useViewingOther(state.currentUser?.id);
  const entries = entriesFor(growth);
  if (!band && !growth && !on.hub) return null;
  const single = (band ? 1 : 0) + (growth ? 1 : 0);
  return (
    <div data-testid="se27-top" className="se27-root">
      {single > 0 && (
        <div className={`se27-top${single === 1 ? ' single' : ''}`}>
          {band ? <Band onOpenTasks={() => onNavigate('tasks')} /> : null}
          {growth ? <GrowthPanel /> : null}
        </div>
      )}
      {on.hub && <HubSection entries={entries} onNavigate={onNavigate} />}
    </div>
  );
}

/** 手机端：原有卡片之前的横幅 */
export function SeTodayMobileBefore({ onOpenTasks }: { onOpenTasks?: () => void }) {
  const on = useSe27();
  if (!on.band) return null;
  return <div className="se27-root"><Band onOpenTasks={onOpenTasks} /></div>;
}

/** 手机端：原有卡片之后的一行快捷入口和成长面板 */
export function SeTodayMobileAfter({ onNavigate }: { onNavigate: (page: string) => void }) {
  const on = useSe27();
  const { state } = useStore();
  const growth = on.growth && !useViewingOther(state.currentUser?.id);
  const entries = entriesFor(growth);
  if (!on.hub && !growth) return null;
  return (
    <div className="se27-root" data-testid="se27-mobile-after">
      {on.hub && <HubSection entries={entries} onNavigate={onNavigate} />}
      {growth ? <GrowthPanel /> : null}
    </div>
  );
}
