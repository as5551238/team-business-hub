/**
 * 「方向一栏」的存储（默认关闭）
 *
 * 愿景 / 价值观 / 三年战略只保存在本设备的 localStorage 里，不进全局 store、不上云。
 * 所有 key 以 `tbh-direction-` 开头；损坏数据一律容错。
 */

export interface DirectionContent {
  vision: string;
  values: string;
  strategy: string;
}

export const DIRECTION_PREFIX = 'tbh-direction-';

const ON_KEY = `${DIRECTION_PREFIX}on`;
const CONTENT_KEY = `${DIRECTION_PREFIX}content`;

export const EMPTY_DIRECTION: DirectionContent = { vision: '', values: '', strategy: '' };

/** 「方向一栏」是否打开；默认关闭，只认约定的 `1` */
export function isDirectionOn(): boolean {
  try {
    return localStorage.getItem(ON_KEY) === '1';
  } catch {
    return false;
  }
}

export function setDirectionOn(on: boolean): void {
  try {
    localStorage.setItem(ON_KEY, on ? '1' : '0');
  } catch {
    /* 写入失败不影响使用：本次会话内仍然生效 */
  }
}

/** 读取方向内容；解析失败或结构不对时回到空内容 */
export function getDirection(): DirectionContent {
  try {
    const raw = localStorage.getItem(CONTENT_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { ...EMPTY_DIRECTION };
    const o = parsed as Record<string, unknown>;
    const text = (v: unknown) => (typeof v === 'string' ? v : '');
    return { vision: text(o.vision), values: text(o.values), strategy: text(o.strategy) };
  } catch {
    return { ...EMPTY_DIRECTION };
  }
}

export function saveDirection(content: DirectionContent): void {
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  try {
    localStorage.setItem(CONTENT_KEY, JSON.stringify({
      vision: text(content?.vision),
      values: text(content?.values),
      strategy: text(content?.strategy),
    }));
  } catch {
    /* 写入失败不影响使用：本次会话内仍然生效 */
  }
}
