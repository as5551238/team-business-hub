/**
 * H5Layout — 微信/飞书/鸿蒙内嵌 H5 页面的完整布局
 * 特性：底部导航栏（含知识库）、FAB快速创建、通知权限引导、safe-area适配
 * 对齐主 Layout 核心功能；项目/报告/管理入口提示在浏览器打开后可用
 * 「帮助与更新说明」可以从「我的」打开（入口受同名开关控制），其他页面仍提示在浏览器打开后可用
 */
import React, { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import { getRoleLabel } from '@/lib/roleUtils';
import { useStore } from '@/store/useStore';
import { noteVisibleTo } from '@/store/hooks';
import { isNoteDeleted } from '@/store/noteMeta';
import { useAssistantFeatures } from '@/lib/assistant/core';
import { QuickCreateModal } from '@/components/QuickCreateModal';
import { PWAInstallPrompt } from '@/components/PWAInstallPrompt';
import { requestNotificationPermission, isNotificationSupported } from '@/lib/browserNotify';
import { useTheme } from '@/hooks/useTheme';
import { isInWeChat } from '@/lib/pwaInstall';
import { stripHtml } from '@/lib/h5Mode';
import { ordinaryNotes } from '@/lib/noteList';
import DOMPurify from 'dompurify';
import { Sun, CheckSquare, Target, User, Plus, Bell, BellOff, Settings, Moon, BookOpen, ExternalLink, Smartphone, X, Search, ChevronRight, CircleHelp } from 'lucide-react';

// 「帮助与更新说明」按需加载：不打开它的时候不加载这部分代码
const HelpPage = lazy(() => import('@/pages/HelpPage'));

interface H5LayoutProps {
  children?: React.ReactNode;
}

type H5Tab = 'today' | 'tasks' | 'goals' | 'knowledge' | 'me';

export function H5Layout({ children }: H5LayoutProps) {
  const { state, dispatch } = useStore();
  // 初始 Tab 跟随 hash 路由：#/knowledge → 知识，#/tasks → 任务 …
  const [activeTab, setActiveTab] = useState<H5Tab>(() => {
    const h = (typeof window !== 'undefined' ? window.location.hash : '').replace(/^#\/?/, '').split(/[/?]/)[0];
    const map: Record<string, H5Tab> = { dashboard: 'today', tasks: 'tasks', goals: 'goals', knowledge: 'knowledge', me: 'me', profile: 'me' };
    return map[h] ?? 'today';
  });
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [quickCreateType, setQuickCreateType] = useState<'task' | 'goal' | 'project' | 'note'>('task');
  const [notifyPermission, setNotifyPermission] = useState<NotificationPermission | 'default'>('default');
  const [readingNote, setReadingNote] = useState<any | null>(null);
  const { theme, toggleTheme } = useTheme();
  const features = useAssistantFeatures();
  // 「帮助与更新说明」：所有角色都能用，入口受同名开关控制
  const helpOn = features.master && features.on.help;
  const [helpOpen, setHelpOpen] = useState(false);

  const userId = state.currentUser?.id;
  const today = new Date().toISOString().slice(0, 10);
  const myTasks = userId ? state.tasks.filter(t =>
    (t.leaderId === userId || (t.supporterIds ?? []).includes(userId)) &&
    t.status !== 'done' && t.status !== 'cancelled'
  ) : [];
  const dueToday = myTasks.filter(t => t.dueDate === today);
  const overdue = myTasks.filter(t => t.dueDate && t.dueDate < today);
  // 知识库：逐守 noteVisibleTo 权限（共享区全员可见、私人区仅本人）
  // 质量问题库的记录也是笔记：质量问题库开关打开时只在质量问题库里显示，不混在笔记列表、搜索和数量角标里
  const visibleNotes = ordinaryNotes(state.notes)
    .filter(n => noteVisibleTo(n, userId))
    .filter(n => !isNoteDeleted(n.tags))
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

  useEffect(() => {
    if ('Notification' in window) {
      setNotifyPermission(Notification.permission);
    }
  }, []);

  const handleRequestNotify = useCallback(async () => {
    const result = await requestNotificationPermission();
    setNotifyPermission(result ? 'granted' : 'denied');
  }, []);

  const handleToggleTask = useCallback((taskId: string, currentStatus: string) => {
    const newStatus = currentStatus === 'done' ? 'in_progress' : 'done';
    dispatch({ type: 'UPDATE_TASK', payload: { id: taskId, updates: { status: newStatus } } });
  }, [dispatch]);

  const tabs: { key: H5Tab; label: string; icon: typeof Sun; badge?: number }[] = [
    { key: 'today', label: '今日', icon: Sun, badge: dueToday.length + overdue.length },
    { key: 'tasks', label: '任务', icon: CheckSquare, badge: myTasks.length },
    { key: 'goals', label: '目标', icon: Target },
    { key: 'knowledge', label: '知识', icon: BookOpen, badge: visibleNotes.length || undefined },
    { key: 'me', label: '我的', icon: User },
  ];

  return (
    <div className="shell-viewport flex flex-col bg-background">
      {/* Header */}
      <div className="flex-shrink-0 px-4 pt-3 pb-2 border-b border-border safe-area-top">
        <div className="flex items-center justify-between">
          <h1 className="text-base font-semibold">
            {helpOpen ? '帮助与更新说明' : (
              activeTab === 'today' ? '我的今日' : activeTab === 'tasks' ? '我的任务' : activeTab === 'goals' ? '我的目标' : activeTab === 'knowledge' ? '知识库' : '个人中心'
            )}
          </h1>
          <div className="flex items-center gap-2">
            {helpOpen && (
              <button onClick={() => setHelpOpen(false)} className="px-3 py-2 -mr-3 text-sm text-primary rounded-md hover:bg-muted transition-colors" aria-label="返回">
                返回
              </button>
            )}
            {activeTab === 'me' && !helpOpen && (
              <>
                <button onClick={toggleTheme} className="p-1.5 rounded-md hover:bg-muted transition-colors" aria-label="切换主题">
                  {theme === 'dark' ? <Moon size={16} /> : <Sun size={16} />}
                </button>
                {isNotificationSupported() && (
                  <button onClick={handleRequestNotify} className="p-1.5 rounded-md hover:bg-muted transition-colors" aria-label="通知设置">
                    {notifyPermission === 'granted' ? <Bell size={16} /> : <BellOff size={16} />}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-4 py-3 pb-20">
        {helpOpen ? (
          <Suspense fallback={<div className="py-10 text-center text-sm text-muted-foreground">加载中…</div>}><HelpPage /></Suspense>
        ) : (
          <>
            {activeTab === 'today' && (
              <H5TodayView tasks={myTasks} dueToday={dueToday} overdue={overdue} onToggleTask={handleToggleTask} />
            )}
            {activeTab === 'tasks' && (
              <H5TaskList tasks={myTasks} onToggleTask={handleToggleTask} />
            )}
            {activeTab === 'goals' && (
              <H5GoalList goals={userId ? state.goals.filter(g =>
                g.leaderId === userId || (g.supporterIds ?? []).includes(userId)
              ) : []} />
            )}
            {activeTab === 'knowledge' && (
              <H5NoteList notes={visibleNotes} onOpen={setReadingNote} />
            )}
            {activeTab === 'me' && (
              <H5MeView notifyPermission={notifyPermission} onRequestNotify={handleRequestNotify} onOpenHelp={helpOn ? () => setHelpOpen(true) : undefined} />
            )}
          </>
        )}
      </div>

      {/* FAB — Quick create */}
      <button
        onClick={() => { setQuickCreateType('task'); setQuickCreateOpen(true); }}
        className="fixed right-4 z-50 w-12 h-12 rounded-full bg-primary text-white shadow-lg flex items-center justify-center active:scale-95 transition-transform"
        style={{ bottom: 'calc(4rem + env(safe-area-inset-bottom, 0px) + 0.5rem)' }}
        aria-label="快速创建"
      >
        <Plus size={22} />
      </button>

      {/* Bottom Tab Bar */}
      <div className="flex-shrink-0 bg-card border-t border-border flex items-center justify-around" style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
        {tabs.map(t => (
          <button
            key={t.key}
            onClick={() => setActiveTab(t.key)}
            className={`flex flex-col items-center px-4 py-2 text-xs transition-colors ${
              activeTab === t.key ? 'text-primary' : 'text-muted-foreground'
            }`}
          >
            <div className="relative">
              <t.icon size={20} />
              {t.badge ? (
                <span className="absolute -top-1 -right-2 min-w-[14px] h-[14px] flex items-center justify-center text-[9px] font-bold text-white bg-red-500 rounded-full px-0.5">
                  {t.badge > 9 ? '9+' : t.badge}
                </span>
              ) : null}
            </div>
            <span className="mt-0.5">{t.label}</span>
          </button>
        ))}
      </div>

      <QuickCreateModal open={quickCreateOpen} onClose={() => setQuickCreateOpen(false)} initialType={quickCreateType} />
      <H5NoteReader note={readingNote} onClose={() => setReadingNote(null)} />
      <PWAInstallPrompt />
    </div>
  );
}

// --- Sub-components ---

function H5TodayView({ tasks, dueToday, overdue, onToggleTask }: { tasks: any[]; dueToday: any[]; overdue: any[]; onToggleTask: (id: string, status: string) => void }) {
  return (
    <div className="space-y-4">
      {overdue.length > 0 && (
        <section>
          <h3 className="text-sm font-semibold text-red-600 mb-2">逾期 ({overdue.length})</h3>
          {overdue.slice(0, 5).map(t => (
            <div key={t.id} className="flex items-center gap-2 p-2.5 mb-1 rounded-lg bg-red-50 dark:bg-red-900/10 border border-red-100" onClick={() => onToggleTask(t.id, t.status)}>
              <CheckSquare size={14} className="text-red-500 shrink-0" />
              <span className="text-sm truncate flex-1">{t.title}</span>
              <span className="text-[10px] text-red-400">{t.dueDate?.slice(5)}</span>
            </div>
          ))}
        </section>
      )}
      <section>
        <h3 className="text-sm font-semibold mb-2">今日到期 ({dueToday.length})</h3>
        {dueToday.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4 text-center">今日无到期任务</p>
        ) : (
          dueToday.slice(0, 8).map(t => (
            <div key={t.id} className="flex items-center gap-2 p-2.5 mb-1 rounded-lg bg-card border border-border" onClick={() => onToggleTask(t.id, t.status)}>
              <CheckSquare size={14} className="text-blue-500 shrink-0" />
              <span className="text-sm truncate flex-1">{t.title}</span>
              <span className="text-[10px] text-muted-foreground shrink-0">{t.priority === 'urgent' ? '紧急' : t.priority === 'high' ? '高' : ''}</span>
            </div>
          ))
        )}
      </section>
      {tasks.filter(t => t.status === 'in_progress').length > 0 && (
        <section>
          <h3 className="text-sm font-semibold mb-2">进行中</h3>
          {tasks.filter(t => t.status === 'in_progress').slice(0, 5).map(t => (
            <div key={t.id} className="flex items-center gap-2 p-2.5 mb-1 rounded-lg bg-card border border-border" onClick={() => onToggleTask(t.id, t.status)}>
              <CheckSquare size={14} className="text-green-500 shrink-0" />
              <span className="text-sm truncate">{t.title}</span>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function H5TaskList({ tasks, onToggleTask }: { tasks: any[]; onToggleTask: (id: string, status: string) => void }) {
  const groups: Record<string, any[]> = { todo: [], in_progress: [], blocked: [] };
  tasks.forEach(t => { if (groups[t.status]) groups[t.status].push(t); });
  const labels: Record<string, string> = { todo: '待处理', in_progress: '进行中', blocked: '阻塞' };

  return (
    <div className="space-y-4">
      {Object.entries(groups).filter(([, v]) => v.length > 0).map(([status, items]) => (
        <section key={status}>
          <h3 className="text-sm font-semibold mb-2">{labels[status]} ({items.length})</h3>
          {items.slice(0, 10).map(t => (
            <div key={t.id} className="flex items-center gap-2 p-2.5 mb-1 rounded-lg bg-card border border-border" onClick={() => onToggleTask(t.id, t.status)}>
              <CheckSquare size={14} className="shrink-0 text-muted-foreground" />
              <span className="text-sm truncate flex-1">{t.title}</span>
              {t.dueDate && <span className="text-[10px] text-muted-foreground shrink-0">{t.dueDate.slice(5)}</span>}
            </div>
          ))}
        </section>
      ))}
      {tasks.length === 0 && <p className="text-sm text-muted-foreground py-8 text-center">暂无任务</p>}
    </div>
  );
}

function H5GoalList({ goals }: { goals: any[] }) {
  const active = goals.filter(g => g.status === 'in_progress');
  const done = goals.filter(g => g.status === 'done');

  return (
    <div className="space-y-4">
      <section>
        <h3 className="text-sm font-semibold mb-2">进行中 ({active.length})</h3>
        {active.slice(0, 8).map(g => (
          <div key={g.id} className="p-3 mb-2 rounded-lg bg-card border border-border">
            <div className="flex items-center justify-between mb-1">
              <span className="text-sm font-medium truncate">{g.title}</span>
              <span className="text-xs text-primary font-medium">{g.progress}%</span>
            </div>
            <div className="h-1.5 bg-muted rounded-full overflow-hidden">
              <div className="h-full bg-primary rounded-full transition-all" style={{ width: `${g.progress}%` }} />
            </div>
          </div>
        ))}
      </section>
      {done.length > 0 && (
        <section>
          <h3 className="text-sm font-semibold mb-2 text-muted-foreground">已完成 ({done.length})</h3>
          {done.slice(0, 5).map(g => (
            <div key={g.id} className="p-3 mb-2 rounded-lg bg-muted/30 border border-border">
              <span className="text-sm text-muted-foreground truncate">{g.title}</span>
            </div>
          ))}
        </section>
      )}
      {goals.length === 0 && <p className="text-sm text-muted-foreground py-8 text-center">暂无目标</p>}
    </div>
  );
}

function H5NoteList({ notes, onOpen }: { notes: any[]; onOpen: (note: any) => void }) {
  const [query, setQuery] = useState('');
  const [folder, setFolder] = useState<string>('');
  const folders = Array.from(new Set(notes.map(n => n.folder).filter(Boolean))) as string[];

  const q = query.trim().toLowerCase();
  const filtered = notes.filter(n => {
    if (folder && n.folder !== folder) return false;
    if (!q) return true;
    const plain = stripHtml(n.content || '', 400).toLowerCase();
    return (n.title || '').toLowerCase().includes(q) || plain.includes(q);
  });
  const pinned = filtered.filter(n => n.isPinned);
  const rest = filtered.filter(n => !n.isPinned);

  const Card = ({ n }: { n: any }) => (
    <div
      key={n.id}
      role="button"
      tabIndex={0}
      onClick={() => onOpen(n)}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(n); } }}
      className="p-3 mb-1 rounded-lg bg-card border border-border cursor-pointer active:bg-muted transition-colors"
    >
      <div className="flex items-center gap-2">
        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: n.color || '#3b82f6' }} />
        <span className="text-sm truncate flex-1">{n.title || '无标题'}</span>
        {n.folder && <span className="text-[10px] text-muted-foreground shrink-0">{n.folder}</span>}
      </div>
      {n.content && <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{stripHtml(n.content, 80)}</p>}
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="搜索笔记..."
            className="w-full pl-8 pr-3 py-1.5 text-sm border border-border rounded-lg bg-card focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>
        {folders.length > 0 && (
          <select
            value={folder}
            onChange={e => setFolder(e.target.value)}
            className="text-xs border border-border rounded-lg px-2 py-1.5 bg-card focus:outline-none"
            aria-label="按文件夹筛选"
          >
            <option value="">全部</option>
            {folders.map(f => <option key={f} value={f}>{f}</option>)}
          </select>
        )}
      </div>

      {notes.length === 0 && <p className="text-sm text-muted-foreground py-8 text-center">暂无笔记，点击 + 号快速创建</p>}
      {notes.length > 0 && filtered.length === 0 && <p className="text-sm text-muted-foreground py-8 text-center">没有匹配的笔记</p>}

      {pinned.length > 0 && (
        <section>
          <h3 className="text-sm font-semibold mb-2">置顶 ({pinned.length})</h3>
          {pinned.map(n => <Card key={n.id} n={n} />)}
        </section>
      )}
      {rest.length > 0 && (
        <section>
          <h3 className="text-sm font-semibold mb-2">全部笔记 ({rest.length})</h3>
          {rest.map(n => <Card key={n.id} n={n} />)}
        </section>
      )}
    </div>
  );
}

/** 笔记只读阅读器：H5 嵌入环境下点击笔记后弹出 */
function H5NoteReader({ note, onClose }: { note: any | null; onClose: () => void }) {
  if (!note) return null;
  const clean = DOMPurify.sanitize(note.content || '', { USE_PROFILES: { html: true } });
  return (
    <div className="fixed inset-0 z-[100] bg-black/50 flex items-end sm:items-center justify-center" onClick={onClose} role="dialog" aria-modal="true" aria-label={note.title || '笔记'}>
      <div
        className="bg-card w-full max-w-lg max-h-[85vh] rounded-t-2xl sm:rounded-2xl flex flex-col shadow-xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start gap-2 p-4 border-b border-border flex-shrink-0">
          <span className="w-2.5 h-2.5 rounded-full shrink-0 mt-1.5" style={{ backgroundColor: note.color || '#3b82f6' }} />
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-semibold leading-snug break-words">{note.title || '无标题'}</h2>
            {note.folder && <p className="text-xs text-muted-foreground mt-0.5">{note.folder}</p>}
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md hover:bg-muted shrink-0" aria-label="关闭">
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 text-sm leading-relaxed prose prose-sm max-w-none break-words" dangerouslySetInnerHTML={{ __html: clean }} />
      </div>
    </div>
  );
}

function H5MeView({ notifyPermission, onRequestNotify, onOpenHelp }: { notifyPermission: string; onRequestNotify: () => void; onOpenHelp?: () => void }) {
  const { state } = useStore();
  const user = state.currentUser;
  if (!user) return null;
  const wechat = isInWeChat();

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 p-4 rounded-xl bg-card border border-border">
        <div className="w-12 h-12 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-lg font-bold">
          {user.avatar || user.name.charAt(0)}
        </div>
        <div>
          <p className="text-base font-semibold">{user.name}</p>
          <p className="text-xs text-muted-foreground">{getRoleLabel(user.role)}</p>
        </div>
      </div>

      {/* 帮助与更新说明：更新说明、上手指南和反馈入口（新增功能关闭时不显示） */}
      {onOpenHelp && (
        <button onClick={onOpenHelp} className="w-full flex items-center gap-3 p-4 rounded-xl bg-card border border-border text-left active:bg-muted transition-colors" data-testid="h5-nav-help">
          <CircleHelp size={20} className="text-primary shrink-0" />
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-medium">帮助与更新说明</span>
            <span className="block text-xs text-muted-foreground">更新说明、上手指南，可以在这里提交反馈</span>
          </span>
          <ChevronRight size={16} className="text-muted-foreground/50 shrink-0" />
        </button>
      )}

      {/* Notification permission prompt */}
      {isNotificationSupported() && notifyPermission !== 'granted' && (
        <div className="p-4 rounded-xl bg-card border border-primary/20">
          <div className="flex items-center gap-2 mb-2">
            <Bell size={16} className="text-primary" />
            <span className="text-sm font-medium">开启消息通知</span>
          </div>
          <p className="text-xs text-muted-foreground mb-3">接收任务到期、风险预警等提醒</p>
          <button
            onClick={onRequestNotify}
            className="w-full px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors"
          >
            {notifyPermission === 'denied' ? '通知已被禁止，请在系统设置中开启' : '开启通知'}
          </button>
        </div>
      )}

      {/* 微信内嵌：引导在系统浏览器打开，解锁项目/报告/管理及添加桌面 */}
      {wechat && (
        <div className="p-4 rounded-xl bg-card border border-primary/20">
          <div className="flex items-center gap-2 mb-2">
            <Smartphone size={16} className="text-primary" />
            <span className="text-sm font-medium">解锁全部功能</span>
          </div>
          <p className="text-xs text-muted-foreground mb-3 leading-relaxed">
            微信内可查看今日/任务/目标/知识库。点击右上角「···」→「在浏览器打开」，即可：
          </p>
          <ul className="text-xs text-muted-foreground space-y-1.5 mb-3">
            <li className="flex items-center gap-1.5"><ExternalLink size={12} className="text-primary" />访问项目中心、数据洞察、管理中心</li>
            <li className="flex items-center gap-1.5"><ExternalLink size={12} className="text-primary" />添加到手机桌面，像 App 一样全屏使用</li>
          </ul>
        </div>
      )}
    </div>
  );
}
