/**
 * TBH 助手层 · 个人数据按账号保存
 *
 * 成长值、做成的事、与伙伴对话的次数这类「只有本人可见」的数据，以前保存在浏览器里的固定位置，
 * 不区分账号：共用一台电脑换账号登录，会看到上一位的数据。
 * 现在每条数据的存储位置带上当前登录人的编号（例如 tbh-growth:成员编号），
 * 换账号后读到的是另一个位置，互相看不到。
 *
 * - 应用得知当前登录人后调用 setPersonalDataOwner（登录、切换用户、退出登录时都会调用）。
 * - 没有登录人时，数据只放在内存里，不写入本机：退出登录后不会再把数据写到公共位置。
 * - 以前按浏览器保存的旧数据（不带账号的那份）保持原样，不读取也不删除。
 */

let owner: string | null = null;

/** 没有登录人时用的内存存储，只在这次打开期间有效 */
const memory = new Map<string, string>();

/** 设置个人数据属于哪位成员；传 null 表示没有登录人。换了人之后，之前放在内存里的数据不再使用 */
export function setPersonalDataOwner(id: string | null): void {
  const next = id || null;
  if (next === owner) return;
  owner = next;
  memory.clear();
}

/** 个人数据在本机存储里实际使用的键名 */
export function personalDataKey(key: string): string {
  return `${key}:${owner}`;
}

export function hasPersonalDataOwner(): boolean {
  return owner !== null;
}

/** 读取当前登录人的个人数据；没有保存过、内容损坏或浏览器不允许读取时返回 fallback */
export function loadPersonalJSON<T>(key: string, fallback: T): T {
  try {
    const raw = owner !== null ? localStorage.getItem(personalDataKey(key)) : memory.get(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** 把数据保存到当前登录人的位置 */
export function savePersonalJSON(key: string, value: unknown): void {
  const raw = JSON.stringify(value);
  if (owner === null) {
    memory.set(key, raw);
    return;
  }
  try {
    localStorage.setItem(personalDataKey(key), raw);
  } catch {
    // 存储已满或隐私模式：这次的数据没有保存下来
  }
}
