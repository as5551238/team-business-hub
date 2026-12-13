/**
 * 页面加载失败时的自动恢复
 *
 * 应用里有些页面是「用到时才加载」的，每次发布后这些文件会换一个新的文件名。
 * 如果一位成员在发布之后还开着发布前打开的页面，他点开某个页面时，旧页面去找旧文件，
 * 而旧文件已经被新文件替换，就会看到「Failed to fetch dynamically imported module」这样的报错。
 *
 * 处理办法：遇到这种错误时自动重新加载一次，重新加载后拿到的是新版本，页面就能打开。
 * 30 秒内只自动重新加载一次：如果文件确实缺失（不是版本更新造成的），不会反复刷新。
 */

/** 是不是「按需加载的页面文件取不到」 */
export function isChunkLoadError(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error == null ? '' : error);
  return /dynamically imported module|Importing a module script failed|Loading (?:CSS )?chunk .* failed|Loading (?:module )?script failed|Failed to fetch module/i.test(text);
}

const RELOAD_KEY = 'tbh-chunk-reload-at';
const MIN_INTERVAL_MS = 30000;
let lastReloadAt = 0;

/**
 * 重新加载页面以取得新版本。返回 true 表示已经触发重新加载；
 * 返回 false 表示 30 秒内已经因为同样的原因重新加载过，这次不再自动加载（由界面提示用户手动刷新）。
 */
export function reloadForNewVersion(now: number = Date.now()): boolean {
  let last = lastReloadAt;
  try {
    last = Math.max(last, Number(sessionStorage.getItem(RELOAD_KEY) || 0) || 0);
  } catch {
    // 浏览器不允许读取会话存储：只按这次打开期间的记录判断
  }
  if (now - last < MIN_INTERVAL_MS) return false;
  lastReloadAt = now;
  try {
    sessionStorage.setItem(RELOAD_KEY, String(now));
  } catch {
    // 同上
  }
  window.location.reload();
  return true;
}

/** 开始监听页面文件加载失败。返回取消监听的函数 */
export function setupChunkReloadGuard(): () => void {
  // 构建工具在预加载文件失败时会发出这个事件
  const onPreloadError = (event: Event) => {
    try { (event as CustomEvent).preventDefault(); } catch { /* 忽略 */ }
    reloadForNewVersion();
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    if (!isChunkLoadError(event.reason)) return;
    event.preventDefault();
    reloadForNewVersion();
  };
  window.addEventListener('vite:preloadError', onPreloadError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener('vite:preloadError', onPreloadError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}
