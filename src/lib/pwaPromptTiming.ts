/**
 * 「添加到主屏幕」提示什么时候出现（只放规则，不依赖界面）
 *
 * 规则（2026-12 员工反馈优化 · 登录提速）：
 * - 第一次使用不出现；
 * - 从第二次打开应用开始，并且进入应用至少 30 秒以后才出现。
 * 原有的其他规则不变（见 pwaInstall.ts）：已经安装不再提示；点过「暂不需要」后 7 天内不自动出现。
 *
 * 「打开一次应用」记为一次访问（刷新或重新打开都算一次）。同一次打开里，界面切换导致提示组件重新挂载
 * 不重复计数，进入应用的时间也不重新计算。存储不可用时无法判断是第几次访问，按「不显示」处理。
 */
export const INSTALL_PROMPT_MIN_VISITS = 2;
/** 进入应用后至少等待的时间 */
export const INSTALL_PROMPT_DELAY_MS = 30 * 1000;
/** 满足条件后至少再等的时间，与原来进入应用 1.5 秒后出现的节奏一致 */
export const INSTALL_PROMPT_SETTLE_MS = 1500;

/** 打开过多少次应用（保存在本地，重新打开应用后仍在） */
export const APP_VISITS_KEY = 'tbh-app-visits';
/** 本次打开应用的信息：进入应用的时间（只保存在本次打开期间） */
export const APP_SESSION_KEY = 'tbh-app-session';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** 本次打开应用的信息 */
export interface AppVisit {
  /** 这是第几次打开应用；无法计数时为 null */
  visit: number | null;
  /** 进入应用的时间（毫秒时间戳） */
  enteredAt: number | null;
}

function safeStore(name: 'localStorage' | 'sessionStorage'): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window[name] : null;
  } catch {
    return null; // 隐私模式等情况下访问存储会报错
  }
}

function readVisits(storage: StorageLike): number {
  const raw = storage.getItem(APP_VISITS_KEY);
  const n = raw === null ? 0 : Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * 记录一次访问并返回本次打开应用的信息。
 * - 同一次打开里再次调用：返回已记录的信息，不重复计数，进入时间不变
 * - 本次打开留下的信息读不出来：按「这次打开已经记过」处理，只重新记下进入时间（宁可少提示，不在第一次使用时打扰）
 * - 存储不可用或读写失败：返回 null（无法判断是第几次访问，不显示提示）
 */
export function recordAppVisit(opts: { storage?: StorageLike | null; session?: StorageLike | null; now?: number } = {}): AppVisit | null {
  const storage = opts.storage === undefined ? safeStore('localStorage') : opts.storage;
  const session = opts.session === undefined ? safeStore('sessionStorage') : opts.session;
  if (!storage || !session) return null;
  const now = opts.now ?? Date.now();
  try {
    const raw = session.getItem(APP_SESSION_KEY);
    if (raw !== null) {
      let enteredAt: number | null = null;
      try {
        const saved = JSON.parse(raw) as { enteredAt?: unknown } | null;
        if (saved && typeof saved.enteredAt === 'number' && Number.isFinite(saved.enteredAt)) enteredAt = saved.enteredAt;
      } catch { /* 留下的信息读不出来，下面重新记录 */ }
      if (enteredAt === null) {
        enteredAt = now;
        session.setItem(APP_SESSION_KEY, JSON.stringify({ enteredAt: now }));
      }
      return { visit: readVisits(storage), enteredAt };
    }
    const visit = readVisits(storage) + 1;
    storage.setItem(APP_VISITS_KEY, String(visit));
    session.setItem(APP_SESSION_KEY, JSON.stringify({ enteredAt: now }));
    return { visit, enteredAt: now };
  } catch {
    return null;
  }
}

/**
 * 现在能不能显示提示：从第二次访问开始，并且进入应用已满 30 秒。
 * 信息不完整（无法计数，或不知道进入时间）时不显示。
 */
export function canShowInstallPrompt(visit: AppVisit | null, now: number): boolean {
  return installPromptDelayMs(visit, now) === 0;
}

/**
 * 距离可以显示提示还要等多长时间（毫秒）：不满足「第几次访问」的条件时为 null（这次打开不显示）。
 * 进入应用已满 30 秒时返回 0。
 */
export function installPromptDelayMs(visit: AppVisit | null, now: number): number | null {
  if (!visit || visit.visit === null || visit.enteredAt === null) return null;
  if (visit.visit < INSTALL_PROMPT_MIN_VISITS) return null;
  return Math.max(0, INSTALL_PROMPT_DELAY_MS - Math.max(0, now - visit.enteredAt));
}

/**
 * 提示组件挂载后应该等待多久再显示提示（毫秒）：这次打开不显示时为 null。
 * 满足访问次数的条件后，至少等 INSTALL_PROMPT_SETTLE_MS（给浏览器一点时间准备好安装事件）。
 */
export function installPromptWaitMs(visit: AppVisit | null, now: number): number | null {
  const delay = installPromptDelayMs(visit, now);
  return delay === null ? null : Math.max(delay, INSTALL_PROMPT_SETTLE_MS);
}
