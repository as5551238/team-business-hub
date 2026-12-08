/**
 * 个人空间（纯逻辑）：成长目标 / 习惯 / 倒数日 / 挂接提示
 *
 * 硬性规则：个人内容只保存在本人设备的 localStorage 里，绝不写进全局 store 或云端。
 * - 所有 key 以 `tbh-personal-` 开头并带用户 id，不同成员之间互不可见
 * - 所有读写都对损坏数据容错：解析失败或结构不对时当作空数据
 * - 日期统一用 `YYYY-MM-DD`（本地日历日）并由调用方传入，结果可预期、方便测试
 */

export interface GrowthGoal {
  id: string;
  title: string;
  /** 0–100 */
  progress: number;
  /** 挂接的团队目标 id；未挂接为 null */
  on: string | null;
  createdAt: string;
}

/** 可以修改的成长目标字段（id 和创建时间不可改） */
export type GrowthGoalPatch = Partial<Pick<GrowthGoal, 'title' | 'progress' | 'on'>>;

export interface Habit {
  id: string;
  name: string;
  /** 目标说明，例如「每天 20 分钟」 */
  target: string;
  /** 打卡记录：`YYYY-MM-DD` 数组 */
  checks: string[];
  createdAt: string;
}

export interface Countdown {
  id: string;
  name: string;
  /** `YYYY-MM-DD` */
  date: string;
  createdAt: string;
}

export const PERSONAL_PREFIX = 'tbh-personal-';

/** 某类个人数据的存储 key：`tbh-personal-{name}-{uid}` */
export function personalKey(name: 'goals' | 'habits' | 'countdowns' | 'nudge', uid: string): string {
  return `${PERSONAL_PREFIX}${name}-${uid}`;
}

// ---------- 通用读写 ----------

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const asText = (v: unknown): string => (typeof v === 'string' ? v : '');

/** 把进度收进 0–100 的整数；不是有效数字时返回 null（表示「保持原值」） */
function clampProgress(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return Math.min(100, Math.max(0, Math.round(v)));
}

function newId(existing: ReadonlyArray<{ id: string }>): string {
  let id = '';
  do {
    id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  } while (existing.some(x => x.id === id));
  return id;
}

/**
 * 读出一个列表并逐项修复。不是数组或解析失败 → 空列表；
 * 单项里无法修复的（没有 id 或没有名称）丢弃，其余字段补默认值。
 */
function load<T>(key: string, revive: (raw: Record<string, unknown>) => T | null): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: T[] = [];
    for (const item of parsed) {
      const ok = isRecord(item) ? revive(item) : null;
      if (ok) out.push(ok);
    }
    return out;
  } catch {
    return [];
  }
}

/** 写入失败（存储已满、隐私模式）时静默：调用方拿到的返回值在本次会话内仍然可用 */
function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 忽略：本次会话内仍然生效 */
  }
}

// ---------- 日期（按日历计算，不受时区和夏令时影响） ----------

const DAY_MS = 86400000;

/** 本地日历的「今天」。不用 toISOString()，避免东八区早上 8 点前被算成前一天 */
export function isoToday(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 取 `YYYY-MM-DD` 部分；不是这个格式返回空串 */
function dayKey(value: unknown): string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : '';
}

/** 一个日期对应的天数；日期无效（含 2 月 30 日这类）返回 NaN */
function dayNumber(value: unknown): number {
  const key = dayKey(value);
  if (!key) return NaN;
  const [y, m, d] = key.split('-').map(Number);
  const ms = Date.UTC(y, m - 1, d);
  return new Date(ms).toISOString().slice(0, 10) === key ? ms / DAY_MS : NaN;
}

/** 日期加减 n 天；日期无效返回空串 */
export function addDays(day: string, n: number): string {
  const num = dayNumber(day);
  if (Number.isNaN(num)) return '';
  return new Date((num + n) * DAY_MS).toISOString().slice(0, 10);
}

/** day 所在那一周（周一到周日）的 7 个日期；日期无效返回空数组 */
export function weekDays(day: string): string[] {
  const num = dayNumber(day);
  if (Number.isNaN(num)) return [];
  const weekday = new Date(num * DAY_MS).getUTCDay(); // 0 = 周日
  const monday = addDays(day, -((weekday + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

// ---------- 成长目标 ----------

function reviveGoal(raw: Record<string, unknown>): GrowthGoal | null {
  const id = asText(raw.id);
  const title = asText(raw.title);
  if (!id || !title) return null;
  return {
    id,
    title,
    progress: clampProgress(raw.progress) ?? 0,
    on: asText(raw.on) || null,
    createdAt: asText(raw.createdAt),
  };
}

export function listGrowthGoals(uid: string): GrowthGoal[] {
  if (!uid) return [];
  return load(personalKey('goals', uid), reviveGoal);
}

/** 新增成长目标（标题必填），返回更新后的完整列表 */
export function addGrowthGoal(uid: string, input: { title: string; on?: string | null }): GrowthGoal[] {
  if (!uid) return [];
  const list = listGrowthGoals(uid);
  const title = (input?.title ?? '').trim();
  if (!title) return list;
  const next = [...list, { id: newId(list), title, progress: 0, on: input.on || null, createdAt: new Date().toISOString() }];
  save(personalKey('goals', uid), next);
  return next;
}

/** 修改成长目标（进度 / 标题 / 挂接），返回更新后的完整列表 */
export function updateGrowthGoal(uid: string, id: string, patch: GrowthGoalPatch): GrowthGoal[] {
  if (!uid) return [];
  const list = listGrowthGoals(uid);
  const next = list.map(g => {
    if (g.id !== id) return g;
    const progress = clampProgress(patch.progress);
    return {
      ...g,
      // 标题必填：空白标题不覆盖原标题
      title: patch.title !== undefined ? patch.title.trim() || g.title : g.title,
      progress: progress ?? g.progress,
      on: patch.on !== undefined ? patch.on || null : g.on,
    };
  });
  if (next.some((g, i) => g !== list[i])) save(personalKey('goals', uid), next);
  return next;
}

export function removeGrowthGoal(uid: string, id: string): GrowthGoal[] {
  if (!uid) return [];
  const list = listGrowthGoals(uid);
  const next = list.filter(g => g.id !== id);
  if (next.length !== list.length) save(personalKey('goals', uid), next);
  return next;
}

// ---------- 习惯 ----------

function reviveHabit(raw: Record<string, unknown>): Habit | null {
  const id = asText(raw.id);
  const name = asText(raw.name);
  if (!id || !name) return null;
  return {
    id,
    name,
    target: asText(raw.target),
    checks: Array.isArray(raw.checks) ? raw.checks.filter((c): c is string => typeof c === 'string') : [],
    createdAt: asText(raw.createdAt),
  };
}

export function listHabits(uid: string): Habit[] {
  if (!uid) return [];
  return load(personalKey('habits', uid), reviveHabit);
}

/** 新增习惯（名称必填），返回更新后的完整列表 */
export function addHabit(uid: string, input: { name: string; target: string }): Habit[] {
  if (!uid) return [];
  const list = listHabits(uid);
  const name = (input?.name ?? '').trim();
  if (!name) return list;
  const next = [...list, { id: newId(list), name, target: (input.target ?? '').trim(), checks: [], createdAt: new Date().toISOString() }];
  save(personalKey('habits', uid), next);
  return next;
}

/** 给某个习惯在「今天」打卡；已经打过则取消。返回更新后的完整列表 */
export function toggleHabitToday(uid: string, id: string, today: string = isoToday()): Habit[] {
  if (!uid) return [];
  const list = listHabits(uid);
  const day = dayKey(today);
  if (!day) return list;
  const next = list.map(h => {
    if (h.id !== id) return h;
    return { ...h, checks: habitCheckedOn(h, day) ? h.checks.filter(c => dayKey(c) !== day) : [...h.checks, day] };
  });
  if (next.some((h, i) => h !== list[i])) save(personalKey('habits', uid), next);
  return next;
}

/** 删除习惯（连同它的打卡记录），返回更新后的完整列表 */
export function removeHabit(uid: string, id: string): Habit[] {
  if (!uid) return [];
  const list = listHabits(uid);
  const next = list.filter(h => h.id !== id);
  if (next.length !== list.length) save(personalKey('habits', uid), next);
  return next;
}

/** 某一天是否打过卡 */
export function habitCheckedOn(habit: Habit, day: string): boolean {
  const key = dayKey(day);
  const checks = Array.isArray(habit?.checks) ? habit.checks : [];
  return !!key && checks.some(c => dayKey(c) === key);
}

/**
 * 连续打卡天数：从今天（今天没打卡则从昨天）往前数，直到出现没打卡的一天为止。
 */
export function habitStreak(habit: Habit, today: string): number {
  const checks = Array.isArray(habit?.checks) ? habit.checks : [];
  const checked = new Set(checks.map(dayKey).filter(Boolean));
  let cursor = dayKey(today);
  if (!cursor) return 0;
  if (!checked.has(cursor)) cursor = addDays(cursor, -1);
  let streak = 0;
  while (cursor && checked.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

// ---------- 倒数日 ----------

function reviveCountdown(raw: Record<string, unknown>): Countdown | null {
  const id = asText(raw.id);
  const name = asText(raw.name);
  if (!id || !name) return null;
  return { id, name, date: dayKey(raw.date), createdAt: asText(raw.createdAt) };
}

export function listCountdowns(uid: string): Countdown[] {
  if (!uid) return [];
  return load(personalKey('countdowns', uid), reviveCountdown);
}

/** 距离 date 还有几天：未来为正、当天为 0、过去为负；日期无效返回 NaN */
export function daysLeft(date: string, today: string): number {
  const target = dayNumber(date);
  const base = dayNumber(today);
  return Number.isNaN(target) || Number.isNaN(base) ? NaN : Math.round(target - base);
}

/** 新增倒数日（名称和日期必填且日期有效），返回更新后的完整列表 */
export function addCountdown(uid: string, input: { name: string; date: string }): Countdown[] {
  if (!uid) return [];
  const list = listCountdowns(uid);
  const name = (input?.name ?? '').trim();
  const date = dayKey(input?.date);
  if (!name || Number.isNaN(dayNumber(date))) return list;
  const next = [...list, { id: newId(list), name, date, createdAt: new Date().toISOString() }];
  save(personalKey('countdowns', uid), next);
  return next;
}

export function removeCountdown(uid: string, id: string): Countdown[] {
  if (!uid) return [];
  const list = listCountdowns(uid);
  const next = list.filter(c => c.id !== id);
  if (next.length !== list.length) save(personalKey('countdowns', uid), next);
  return next;
}

// ---------- 鼓励挂接的提示 ----------

/** 上次关闭提示的日期；没有关闭过或记录损坏时返回空串 */
function lastDismissed(uid: string): string {
  try {
    const raw = localStorage.getItem(personalKey('nudge', uid));
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return isRecord(parsed) ? dayKey(parsed.dismissedOn) : '';
  } catch {
    return '';
  }
}

/**
 * 是否该显示「把成长目标挂到团队目标上」的提示：
 * 存在没有挂接的成长目标，且距离上次关闭提示超过 7 天（含从未关闭）。
 */
export function shouldNudge(uid: string, today: string): boolean {
  if (!uid) return false;
  if (!listGrowthGoals(uid).some(g => g.on === null)) return false;
  const dismissed = dayNumber(lastDismissed(uid));
  const base = dayNumber(today);
  return Number.isNaN(dismissed) ? !Number.isNaN(base) : base - dismissed > 7;
}

/** 记录「今天关闭了提示」 */
export function dismissNudge(uid: string, today: string): void {
  if (!uid || !dayKey(today)) return;
  save(personalKey('nudge', uid), { dismissedOn: dayKey(today) });
}
