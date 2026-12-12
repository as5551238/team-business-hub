/**
 * TBH 助手层 · 即时反馈
 *
 * - celebrate  完成一件事情后的庆祝动画（彩纸）
 * - notify     轻提示（几秒后自动消失）
 * - pushWin / loadWins  「最近我做成的事」记录（只保存在本机，按账号保存，只有本人可见）
 *
 * 这些不是界面组件，单独存放，页面和规则代码都可以直接调用。
 */
import { loadJSON } from './core';
import { loadPersonalJSON, savePersonalJSON } from './personal';

export interface WinRecord { ts: number; title: string; when: string; goalId: string | null; taskId?: string }
const WINS_KEY = 'tbh-wins';

/** 「做成的事」在界面上的一条；taskId 是由哪条任务来的（有它的条目可以点开那条任务） */
export interface WinItem { id: string; title: string; when: string; goalId: string | null; kind: 'record' | 'task' | 'goal'; taskId?: string }

export function loadWins(): WinRecord[] {
  const v = loadPersonalJSON<WinRecord[]>(WINS_KEY, []);
  if (!Array.isArray(v)) return [];
  // 逐条校验：损坏的条目直接忽略
  return v.filter(w => w && typeof w === 'object' && typeof w.title === 'string' && typeof w.ts === 'number')
    .map(w => ({ ts: w.ts, title: w.title, when: typeof w.when === 'string' ? w.when : '', goalId: w.goalId ?? null, taskId: w.taskId }));
}
export function pushWin(title: string, goalId: string | null = null, taskId?: string): WinRecord[] {
  const list = [{ ts: Date.now(), title, when: '刚才', goalId, taskId }, ...loadWins()].slice(0, 30);
  savePersonalJSON(WINS_KEY, list); return list;
}
/** 把时间戳写成「刚才 / 今天 / 昨天 / N 天前」 */
export function whenText(ts: number, now: number = Date.now()): string {
  const day = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const diff = Math.round((new Date(day(now) + 'T00:00:00').getTime() - new Date(day(ts) + 'T00:00:00').getTime()) / 86400000);
  if (diff <= 0) return now - ts < 60 * 60 * 1000 ? '刚才' : '今天';
  if (diff === 1) return '昨天';
  if (diff < 30) return `${diff} 天前`;
  return day(ts);
}
/**
 * 合并「做成的事」：已记录的条目 + 从今天完成的任务推算出来的条目。
 * 同一件事只显示一次：已记录里按任务编号或标题能对上的，不再重复推算。
 */
export function mergeWins(stored: WinRecord[], computed: { id: string; title: string; goalId: string | null; when: string }[], now: number = Date.now()): WinItem[] {
  const out: WinItem[] = stored.map(w => ({ id: `w${w.ts}`, title: w.title, when: whenText(w.ts, now), goalId: w.goalId, kind: 'record', ...(w.taskId ? { taskId: w.taskId } : {}) }));
  const seenTasks = new Set(stored.map(w => w.taskId).filter(Boolean));
  // 没有记录任务编号的旧条目，按标题判断；时间范围与「从任务推算」的范围一致（最近 3 天）
  const seenTitles = new Set(stored.filter(w => now - w.ts < 3 * 86400000).map(w => w.title));
  for (const c of computed) {
    // 推算条目的编号就是任务编号
    if (seenTasks.has(c.id) || seenTitles.has(c.title)) continue;
    out.push({ id: c.id, title: c.title, when: c.when, goalId: c.goalId, kind: 'task' });
  }
  return out;
}

/** 庆祝动画：从屏幕顶部落下的彩纸，约两秒后自动清理；不拦截任何点击 */
export function celebrate(): void {
  let box = document.getElementById('tbh-celebrate');
  if (!box) {
    box = document.createElement('div'); box.id = 'tbh-celebrate';
    // 用 left/top/width/height 而不是 inset，兼容不支持 inset 的旧内核
    box.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;pointer-events:none;z-index:9999;overflow:hidden';
    document.body.appendChild(box);
  }
  box.innerHTML = ''; // 短时间内连续触发时，先清掉上一轮，避免越叠越多
  const colors = ['#1e40af', '#6d28d9', '#047857', '#c2410c', '#be185d'];
  for (let i = 0; i < 36; i++) {
    const s = document.createElement('span');
    s.style.cssText = `position:absolute;top:-16px;left:${Math.random() * 100}vw;width:9px;height:14px;border-radius:2px;background:${colors[i % 5]};animation:tbh-fall 1.5s ease-in ${Math.random() * 0.4}s forwards`;
    box.appendChild(s);
  }
  setTimeout(() => { box!.innerHTML = ''; }, 2100);
}

/** 轻提示：屏幕下方居中，约三秒后淡出；不拦截任何点击 */
export function notify(msg: string): void {
  let t = document.getElementById('tbh-assistant-toast');
  if (!t) {
    t = document.createElement('div'); t.id = 'tbh-assistant-toast';
    t.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:9998;padding:9px 16px;border-radius:10px;font-size:13px;background:#1e293b;color:#fff;opacity:0;transition:opacity .25s;pointer-events:none;max-width:70vw';
    document.body.appendChild(t);
  }
  t.textContent = msg; t.style.opacity = '1';
  clearTimeout((t as HTMLDivElement & { _h?: number })._h);
  (t as HTMLDivElement & { _h?: number })._h = window.setTimeout(() => { t!.style.opacity = '0'; }, 3200);
}

if (typeof document !== 'undefined' && !document.getElementById('tbh-fall-style')) {
  const st = document.createElement('style'); st.id = 'tbh-fall-style';
  st.textContent = '@keyframes tbh-fall{to{transform:translateY(105vh) rotate(720deg);opacity:.9}}';
  document.head.appendChild(st);
}
