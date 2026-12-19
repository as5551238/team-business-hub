/**
 * 手机上任务中心一开始显示哪个视图。
 *
 * 「四象限新样式与手机端四象限首页」打开时，手机上每次打开应用都先显示四象限（2026-12-19 起）；
 * 本次打开应用期间本人选了别的视图（清单、看板）的，沿用选的，不会被改回四象限。
 * 「选过别的视图」这个标记只保存在内存里：应用重新打开后清空，下次打开仍然先显示四象限。
 * （以前这个标记保存在会话存储里，有些手机从桌面图标打开时会话存储一直不清，结果不再进入四象限。）
 */
import { useCallback, useSyncExternalStore } from 'react';
import { resolveTasksViewMode, TASKS_VIEW_CHOSEN_KEY, TASKS_VIEW_MODE_KEY } from './defaultViews';

/**
 * 现在是不是手机宽度（小于 768 像素）。
 * 手机端壳层和任务页判断「是否显示任务页的专注样式」时都用这一份，两边的判断保持一致
 * （例如手机横屏时宽度超过 768 像素：顶栏和页面都不按专注样式显示，而不是只有顶栏变了）。
 */
export function isPhoneWidth(): boolean { return typeof window !== 'undefined' && window.innerWidth < 768; }
function subscribePhoneWidth(listener: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => { /* 环境不支持时忽略 */ };
  const mql = window.matchMedia('(max-width: 767px)');
  mql.addEventListener('change', listener);
  return () => mql.removeEventListener('change', listener);
}
export function useIsPhoneWidth(): boolean {
  // 环境不支持 matchMedia 时用 resize 事件代替
  const useResize = useCallback((listener: () => void) => {
    if (typeof window === 'undefined') return () => { /* 忽略 */ };
    window.addEventListener('resize', listener);
    return () => window.removeEventListener('resize', listener);
  }, []);
  return useSyncExternalStore(
    useCallback((listener: () => void) => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? subscribePhoneWidth(listener) : useResize(listener)), [useResize]),
    isPhoneWidth,
    () => false,
  );
}

const VALID_VIEWS: readonly string[] = ['board', 'list', 'table', 'matrix', 'timeline'];
let pickedThisRun = false;

/** 本次打开应用期间，在手机上主动选了任务中心的视图 */
export function markMobileViewPicked(): void { pickedThisRun = true; }

function savedView(): string {
  try {
    return resolveTasksViewMode(localStorage.getItem(TASKS_VIEW_CHOSEN_KEY), localStorage.getItem(TASKS_VIEW_MODE_KEY), VALID_VIEWS);
  } catch {
    return 'list';
  }
}

/** 手机上任务中心应该显示的视图：本次打开期间没有主动选过时是四象限 */
export function mobileTasksView(): string {
  return pickedThisRun ? savedView() : 'matrix';
}

/** 仅供测试：把「本次打开期间选过视图」的标记清空 */
export function resetMobileViewPickedForTest(): void { pickedThisRun = false; }
