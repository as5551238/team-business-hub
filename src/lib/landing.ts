/**
 * 「打开应用时先显示哪个页面」的判断（手机端壳层使用）。
 *
 * 用户确认（2026-12-19）：手机上每次打开应用（包括从桌面图标打开）都先显示任务四象限。
 * 从桌面图标打开时，地址可能还是添加图标时所在的页面（例如知识库），所以不能只看「当前是不是今日页」。
 * 例外：这次打开应用是由一条提醒通知带进来的，通知要求打开的页面（任务、目标、项目）要保留。
 */
let notifyLandingPage: string | null = null;
/** 同时记在会话存储里：从云端恢复设置后页面会重新加载一次，重新加载之后仍然要记得这次是通知带进来的 */
const SESSION_KEY = 'tbh-notify-landing';

/** 记下这次打开应用是由提醒通知带进来的，以及通知要求打开的页面 */
export function rememberNotifyLanding(page: string): void {
  notifyLandingPage = page;
  try { sessionStorage.setItem(SESSION_KEY, page); } catch { /* 存储不可用时只在内存里记住 */ }
}
/** 这次打开应用时，这个页面是不是提醒通知指定要打开的 */
export function isNotifyLandingPage(page: string): boolean {
  if (notifyLandingPage === null) { try { notifyLandingPage = sessionStorage.getItem(SESSION_KEY); } catch { /* 忽略 */ } }
  return notifyLandingPage !== null && notifyLandingPage === page;
}
/** 用过一次之后清除（只对紧接着的那次打开有效） */
export function consumeNotifyLanding(): void {
  notifyLandingPage = null;
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* 忽略 */ }
}
/** 仅供测试：清空记录 */
export function resetNotifyLandingForTest(): void { notifyLandingPage = null; try { sessionStorage.removeItem(SESSION_KEY); } catch { /* 忽略 */ } }

/**
 * 手机上打开应用时，当前页面要不要保留：任务页本身就是要去的地方；通知指定的页面保留；其余一律进入任务页。
 */
export function shouldLandOnTasks(currentPage: string): boolean {
  return !(currentPage === 'tasks' || isNotifyLandingPage(currentPage));
}
