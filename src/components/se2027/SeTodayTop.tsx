/**
 * 施耐德2027 在工作台「我的今日」里的三个图层。这个文件按需加载：没有选施耐德2027、
 * 或者三个图层都关闭时，调用处不会加载它。
 *
 * - SeTodayTop：电脑端（现有布局和新布局）显示在原有卡片之前。横幅和成长面板并排，下面是五栏快捷入口。
 * - SeTodayMobileBefore：手机端显示在原有卡片之前的深色横幅（紧凑样式）。
 * - SeTodayMobileAfter：手机端显示在原有卡片之后的一行快捷入口和成长面板。
 *
 * 数据范围：横幅和成长面板里的数字都只统计与当前用户有关的记录（本人负责或参与的任务、
 * 提到我的评论、保存在本人浏览器里的成长数据）。管理员正在查看某位成员时不显示成长面板，
 * 因为那是成员本人的数据。
 */
import { useMemo } from 'react';
import { BookOpen, CheckSquare, FolderKanban, Sun, Target } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { useSe27, type Se27Layers } from '@/hooks/useSe27';
import { todayISO } from '@/lib/assistant/core';
import { levelOf, loadGrowth, summarizeByKind } from '@/lib/assistant/growth';
import { loadWins, mergeWins } from '@/lib/assistant/feedback';
import { computeWeeklyProgress, computeWins, myTasks } from '@/lib/assistant/priorities';
import { receivedRecognitions } from '@/lib/interactions';
import './se2027.css';

interface Facts {
  name: string;
  dueToday: number;
  overdue: number;
  earliestOverdue: string;
  unread: number;
  doneToday: number;
  xp: number;
  level: string;
  weekDone: number;
  wins: number;
  thanks: number;
  learning: number;
}

function greetingWord(now: Date = new Date()): string {
  const hour = now.getHours();
  return hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好';
}

/** 横幅和成长面板要用的数字，全部只与当前用户有关 */
function useFacts(): Facts {
  const { state } = useStore();
  const me = state.currentUser;
  const myId = me?.id;
  const name = me?.nickname || me?.name || '';
  const { tasks, comments, notifications } = state;
  return useMemo(() => {
    const today = todayISO();
    const mine = myTasks(tasks, myId);
    const open = mine.filter(task => task.status !== 'done' && task.status !== 'cancelled' && !!task.dueDate);
    const overdueList = open
      .filter(task => (task.dueDate as string) < today)
      .sort((a, b) => (a.dueDate as string).localeCompare(b.dueDate as string));
    const growth = loadGrowth();
    const wins = mergeWins(loadWins(), computeWins(mine, 3, today));
    return {
      name,
      dueToday: open.filter(task => task.dueDate === today).length,
      overdue: overdueList.length,
      earliestOverdue: overdueList[0]?.title ?? '',
      unread: (comments ?? []).filter(comment => comment.mentionedMemberIds?.includes(myId ?? '') && !comment.isRead).length,
      doneToday: mine.filter(task => task.status === 'done' && typeof task.completedAt === 'string' && task.completedAt.slice(0, 10) === today).length,
      xp: growth.xp,
      level: levelOf(growth.xp).n,
      weekDone: computeWeeklyProgress(mine, today).completedThisWeek,
      wins: wins.length,
      thanks: receivedRecognitions(notifications, myId).length,
      learning: summarizeByKind(growth.events).learning,
    };
  }, [tasks, comments, notifications, myId, name]);
}

function GrowthPanel() {
  const facts = useFacts();
  const tiles: [string, number | string, string][] = [
    ['成长值', facts.xp, ''],
    ['等级', facts.level, ''],
    ['本周完成', facts.weekDone, '件'],
    ['做成的事', facts.wins, '件'],
    ['收到的感谢', facts.thanks, '次'],
    ['学习成长值', facts.learning, ''],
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
          <circle cx="46" cy="46" r="34" fill="none" stroke="#3dcd58" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(circumference * percent / 100).toFixed(1)} ${circumference.toFixed(1)}`} transform="rotate(-90 46 46)" />
        </svg>
        <b data-testid="se27-ring-num">{facts.doneToday}/{total}</b>
        <span>今日完成</span>
      </div>
    </section>
  );
}

const ENTRIES: { icon: typeof Target; title: string; page: string; links: { label: string; page: string }[] }[] = [
  { icon: Target, title: '目标', page: 'goals', links: [{ label: '进行中的目标', page: 'goals' }, { label: '目标类别', page: 'goals' }, { label: '新建目标', page: 'goals' }] },
  { icon: FolderKanban, title: '项目', page: 'projects', links: [{ label: '进行中的项目', page: 'projects' }, { label: '已结项的项目', page: 'projects' }, { label: '项目甘特图', page: 'projects' }] },
  { icon: CheckSquare, title: '任务', page: 'tasks', links: [{ label: '今天到期', page: 'tasks' }, { label: '已逾期', page: 'tasks' }, { label: '批量操作', page: 'tasks' }] },
  { icon: BookOpen, title: '知识', page: 'knowledge', links: [{ label: '笔记', page: 'knowledge' }, { label: '质量问题库', page: 'knowledge' }, { label: '模版', page: 'knowledge' }] },
  { icon: Sun, title: '成长', page: 'growth', links: [{ label: '成长值与等级', page: 'growth' }, { label: '本周做成的事', page: 'growth' }, { label: '收到的感谢', page: 'growth' }] },
];

/** 「成长」一栏指向本页的成长面板；其余入口跳到对应的页面 */
function goFromEntry(page: string, onNavigate: (page: string) => void) {
  if (page === 'growth') {
    const panel = document.querySelector('[data-se27-el="growth"]');
    if (panel && typeof panel.scrollIntoView === 'function') panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  onNavigate(page);
}

/** 电脑端：横幅和成长面板并排，下面是五栏快捷入口 */
function TopBlock({ on, onNavigate, showGrowth }: { on: Se27Layers; onNavigate: (page: string) => void; showGrowth: boolean }) {
  const band = on.band;
  const growth = on.growth && showGrowth;
  const single = (band ? 1 : 0) + (growth ? 1 : 0);
  return (
    <div data-testid="se27-top" className="se27-root">
      {single > 0 && (
        <div className={`se27-top${single === 1 ? ' single' : ''}`}>
          {band ? <Band onOpenTasks={() => onNavigate('tasks')} /> : null}
          {growth ? <GrowthPanel /> : null}
        </div>
      )}
      {on.hub && (
        <section className="se27-card" data-se27-el="hub" data-testid="se27-hub-card" aria-label="快捷入口">
          <h3>快捷入口</h3>
          <div className="se27-hub">
            {ENTRIES.map(({ icon: Icon, title, links }) => (
              <div key={title}>
                <h4><Icon size={18} aria-hidden="true" />{title}</h4>
                {links.map(link => <button type="button" key={link.label} onClick={() => goFromEntry(link.page, onNavigate)}>{link.label}</button>)}
              </div>
            ))}
          </div>
          <div className="se27-hub-mini">
            {ENTRIES.map(({ icon: Icon, title, page }) => (
              <button type="button" key={title} onClick={() => goFromEntry(page, onNavigate)}><Icon size={20} aria-hidden="true" />{title}</button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/**
 * 电脑端显示的整块。三个图层都关闭时什么都不显示。
 * viewingOther：管理员正在查看某位成员的界面。这时不显示成长面板（那是成员本人的数据）。
 */
export function SeTodayTop({ onNavigate, viewingOther = false }: { onNavigate: (page: string) => void; viewingOther?: boolean }) {
  const on = useSe27();
  if (!on.band && !on.growth && !on.hub) return null;
  return <TopBlock on={on} onNavigate={onNavigate} showGrowth={!viewingOther} />;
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
  if (!on.hub && !on.growth) return null;
  return (
    <div className="se27-root" data-testid="se27-mobile-after">
      {on.hub && (
        <section className="se27-card" data-se27-el="hub" data-testid="se27-hub-card" aria-label="快捷入口">
          <h3>快捷入口</h3>
          <div className="se27-hub-mini">
            {ENTRIES.map(({ icon: Icon, title, page }) => (
              <button type="button" key={title} onClick={() => goFromEntry(page, onNavigate)}><Icon size={20} aria-hidden="true" />{title}</button>
            ))}
          </div>
        </section>
      )}
      {on.growth ? <GrowthPanel /> : null}
    </div>
  );
}
