/**
 * 版本号的显示与「检查更新」（「版本号与检查更新」开关）。
 *
 * 构建时注入的版本标记完整形式是「提交号-时间戳」（例如 596b0753f-mxq9la5e）。界面上只显示前面的提交号那一段，
 * 电脑端侧边栏底部、手机端「我的」页面和「系统健康」页面底部的「构建版本」显示的都是这一个版本号，
 * 这样发布之后可以自己确认是不是最新版本。
 */
import { activateWaitingSW } from '@/lib/swUpdate';

/** 从版本标记里取出提交号那一段（没有版本标记时为空） */
export function commitPart(versionMark: string | undefined): string {
  const mark = (versionMark || '').trim();
  return mark ? mark.split('-')[0] : '';
}

/** 界面上显示的版本号：版本标记里提交号的那一段；没有版本标记时（例如本地开发）显示 dev */
export function appVersionLabel(): string {
  try {
    const commit = commitPart(typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : undefined);
    if (commit) return commit;
  } catch { /* 未定义时走默认 */ }
  return 'dev';
}

export type UpdateCheckResult =
  /** 已经是最新版本 */
  | 'latest'
  /** 发现新版本，页面随后自动刷新 */
  | 'updating'
  /** 发现新版本，需要手动刷新页面（页面此前不受离线缓存脚本控制，不会自动刷新） */
  | 'reload'
  /** 新版本还在下载，稍后刷新页面即可 */
  | 'downloading'
  /** 当前浏览器不支持、没有注册过离线缓存脚本，或者检查过程出错 */
  | 'unavailable';

/** 等新的离线缓存脚本安装完成（最多等这么久） */
const WAIT_INSTALL_MS = 8000;

async function waitForWaitingWorker(reg: ServiceWorkerRegistration): Promise<ServiceWorker | null> {
  const start = Date.now();
  while (!reg.waiting && reg.installing && Date.now() - start < WAIT_INSTALL_MS) await new Promise(resolve => setTimeout(resolve, 300));
  return reg.waiting || null;
}

/**
 * 手动检查更新：请浏览器到服务器取一次最新的离线缓存脚本。
 * - 有新版本：让它立即接管。页面此前受离线缓存脚本控制时会自动刷新（见 swUpdate 的「控制权变更重载」），返回 updating；
 *   否则返回 reload，由使用者刷新页面。
 * - 新版本还在下载：返回 downloading。
 * - 没有新版本返回 latest；不支持、没有注册过或检查出错时返回 unavailable（刷新页面同样可以取得新版本）。
 */
export async function checkForUpdate(): Promise<UpdateCheckResult> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return 'unavailable';
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return 'unavailable';
    await reg.update();
    if (!(await waitForWaitingWorker(reg))) return reg.installing ? 'downloading' : 'latest';
    activateWaitingSW();
    return navigator.serviceWorker.controller ? 'updating' : 'reload';
  } catch {
    return 'unavailable';
  }
}
