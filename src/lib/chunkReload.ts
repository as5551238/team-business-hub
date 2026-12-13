/**
 * 页面加载失败时的自动恢复
 *
 * 应用里有些页面是「用到时才加载」的，每次发布后这些文件会换一个新的文件名。
 * 如果一位成员在发布之后还开着发布前打开的页面，他点开某个页面时，旧页面去找旧文件，
 * 而旧文件已经被新文件替换，就会取不到文件。这时自动重新加载一次，重新加载后拿到的是新版本。
 *
 * 为了不在文件确实缺失时反复刷新：10 分钟内最多自动重新加载 2 次，并且两次之间至少间隔 30 秒。
 * 超过次数后不再自动加载，由界面提示用户手动刷新。
 */

/** 是不是「按需加载的页面文件取不到」 */
export function isChunkLoadError(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error == null ? '' : error);
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading (?:CSS )?chunk .* failed|Loading (?:module )?script failed|Failed to fetch module|Unable to preload CSS/i.test(text);
}

/** 自动重新加载次数用完、仍然取不到文件时，界面上的提示 */
export const CHUNK_MISSING_TEXT = '应用刚刚更新过，这个页面的文件需要重新加载。请刷新页面。';

/** 这个出错是不是「页面文件取不到」（包括按需加载时换成的上面那句说明） */
export function isChunkMissing(error: unknown): boolean {
  return isChunkLoadError(error) || (error instanceof Error && error.message === CHUNK_MISSING_TEXT);
}

const HISTORY_KEY = 'tbh-chunk-reload-history';
const MIN_INTERVAL_MS = 30000;
const WINDOW_MS = 10 * 60 * 1000;
const MAX_RELOADS = 2;
/** 会话存储和本地存储都不可用时，只在内存里记录 */
let memoryHistory: number[] = [];
/** 这个页面已经要求过重新加载。重新加载之后是一个新的页面，这个标记自然回到「没有」 */
let reloadRequested = false;

/** 最近自动重新加载的时间（只保留时间窗口内的） */
function readHistory(now: number): number[] {
  let raw: string | null = null;
  let storageAvailable = true;
  try {
    raw = sessionStorage.getItem(HISTORY_KEY) ?? localStorage.getItem(HISTORY_KEY);
  } catch {
    storageAvailable = false;
  }
  // 存储可用时以存储里的记录为准（没有记录就是空）；存储不可用时才用内存里的记录
  let list: unknown = storageAvailable ? [] : memoryHistory;
  if (storageAvailable && raw) {
    try { list = JSON.parse(raw); } catch { list = []; }
  }
  return (Array.isArray(list) ? list : []).filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && now - value < WINDOW_MS);
}

function writeHistory(list: number[]): void {
  memoryHistory = list;
  const raw = JSON.stringify(list);
  try { sessionStorage.setItem(HISTORY_KEY, raw); } catch { /* 会话存储不可用 */ }
  try { localStorage.setItem(HISTORY_KEY, raw); } catch { /* 本地存储不可用 */ }
}

/** 这个页面是不是已经在等着重新加载了 */
export function isReloadRequested(): boolean { return reloadRequested; }

/**
 * 重新加载页面以取得新版本。返回 true 表示已经安排重新加载（或者这个页面之前已经安排过）；
 * 返回 false 表示自动加载的次数或间隔已经达到限制，这次不再自动加载（由界面提示用户手动刷新）。
 */
export function reloadForNewVersion(now: number = Date.now()): boolean {
  // 已经安排过重新加载：页面马上会重新加载，不用再安排一次
  if (reloadRequested) return true;
  const history = readHistory(now);
  if (history.length >= MAX_RELOADS) return false;
  if (history.length > 0 && now - history[history.length - 1] < MIN_INTERVAL_MS) return false;
  history.push(now);
  writeHistory(history);
  reloadRequested = true;
  try {
    window.location.reload();
  } catch {
    // 浏览器没有执行重新加载（很少见）：撤销这次的记录，改为提示用户手动刷新
    reloadRequested = false;
    writeHistory(history.slice(0, -1));
    return false;
  }
  return true;
}

/** 开始监听页面文件加载失败。返回取消监听的函数 */
export function setupChunkReloadGuard(): () => void {
  // 构建工具在预加载文件失败时会发出这个事件。这里只安排重新加载，不阻止默认处理：
  // 阻止之后错误会被吞掉，加载的结果变成空的，界面上反而会出现一句看不懂的报错。
  // 错误照常交给发起加载的一方：按需加载的页面会等到重新加载（见 lib/lazyLoad）
  const onPreloadError = () => { reloadForNewVersion(); };
  const onRejection = (event: PromiseRejectionEvent) => {
    if (!isChunkLoadError(event.reason)) return;
    // 只有确实要重新加载时，才不再把它当作没有处理的错误
    if (reloadForNewVersion()) event.preventDefault();
  };
  window.addEventListener('vite:preloadError', onPreloadError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener('vite:preloadError', onPreloadError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}
