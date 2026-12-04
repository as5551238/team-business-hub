/**
 * TBH 助手层 · 即时反馈
 *
 * - celebrate  完成一件事情后的庆祝动画（彩纸）
 * - notify     轻提示（几秒后自动消失）
 * - pushWin / loadWins  「最近我做成的事」记录（只保存在本机，只有本人可见）
 *
 * 这些不是界面组件，单独存放，页面和规则代码都可以直接调用。
 */
import { loadJSON, saveJSON } from './core';

export interface WinRecord { ts: number; title: string; when: string; goalId: string | null }
const WINS_KEY = 'tbh-wins';

export function loadWins(): WinRecord[] { return loadJSON<WinRecord[]>(WINS_KEY, []); }
export function pushWin(title: string, goalId: string | null = null): WinRecord[] {
  const list = [{ ts: Date.now(), title, when: '刚才', goalId }, ...loadWins()].slice(0, 30);
  saveJSON(WINS_KEY, list); return list;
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
