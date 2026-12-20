/**
 * 目标、项目中心、任务中心的默认视图：清单。
 * 这一项是已确认的默认值，不受功能开关控制；用户自己选过的视图仍然保留。
 */
import { schedulePrefsPush } from '@/lib/assistant/prefsCloud';
export const DEFAULT_VIEW_MODE = 'list';

/** 任务中心保存视图选择的本地存储键（与原来的键相同，旧版本存的内容继续可读） */
export const TASKS_VIEW_MODE_KEY = 'tbh-tasks-view-mode';
/** 新版本里本人主动选择过视图的标记 */
export const TASKS_VIEW_CHOSEN_KEY = 'tbh-tasks-view-chosen';
/** 旧版本的默认视图。旧版本只要打开过任务中心就会把它存下来，所以无法分辨是不是本人选的 */
export const LEGACY_DEFAULT_VIEW = 'board';

/**
 * 任务中心应该显示哪个视图。
 * - 本人在新版本里主动选过：用选的
 * - 没有主动选过，但旧版本存的是「看板」以外的视图：那是本人当时选的，继续沿用
 * - 其余情况（没有存过，或旧版本存的是当时的默认值「看板」）：用清单
 */
export function resolveTasksViewMode(chosen: string | null | undefined, stored: string | null | undefined, valid: readonly string[]): string {
  if (chosen && valid.includes(chosen)) return chosen;
  if (stored && stored !== LEGACY_DEFAULT_VIEW && valid.includes(stored)) return stored;
  return DEFAULT_VIEW_MODE;
}

/** 记下本人在任务中心主动选择的视图。新旧两个键都写，切回旧版本时也能沿用 */
export function saveTasksViewChoice(mode: string): void {
  try {
    localStorage.setItem(TASKS_VIEW_MODE_KEY, mode);
    localStorage.setItem(TASKS_VIEW_CHOSEN_KEY, mode); schedulePrefsPush();
  } catch { /* 存储不可用时，本次打开期间仍然有效 */ }
}
