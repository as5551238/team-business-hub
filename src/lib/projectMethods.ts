/**
 * 每个项目用了什么方法、做到哪一步（纯逻辑 + 本设备存储）
 *
 * - 只保存在本设备的 localStorage，不进全局 store、不上云
 * - 所有 key 以 `tbh-project-method-` 开头并带项目 id，不同项目互不影响
 * - 所有读写都对损坏数据容错：读不出来或方法已不存在时，当作「没有使用方法」；
 *   进度里有问题的值一律按「未完成」处理
 */

import { getMethod, isClosed, type Method, type MethodState } from './methods';

export const PROJECT_METHOD_PREFIX = 'tbh-project-method-';

/** 某个项目的方法进度存储 key：`tbh-project-method-{项目 id}` */
export function projectMethodKey(projectId: string): string {
  return `${PROJECT_METHOD_PREFIX}${projectId}`;
}

/** 某个项目的方法进度 */
export interface ProjectMethodState extends MethodState {
  methodId: string;
  /**
   * 是否标记过闭环。真正算不算「已闭环」还要看闭环条件是否仍然满足，
   * 判断请用 isProjectClosed / isClosedState，不要直接读这个字段
   */
  closed: boolean;
}

/** 读出某个项目的方法进度；没有使用方法（或数据已损坏、无法读取）时返回 null */
export function getMethodState(projectId: string): ProjectMethodState | null {
  if (!projectId) return null;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(projectMethodKey(projectId));
  } catch {
    return null;
  }
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  // 方法不存在（数据损坏，或这个方法已经下线）：当作没有使用方法
  const method = typeof record.methodId === 'string' ? getMethod(record.methodId) : undefined;
  if (!method) return null;
  return revive(method, record);
}

/** 按方法的步骤数整理进度：多出来的丢掉，缺少的和非 true 的值都按未完成处理 */
function revive(method: Method, record: Record<string, unknown>): ProjectMethodState {
  const stored = Array.isArray(record.done) ? record.done : [];
  return {
    methodId: method.id,
    done: method.steps.map((_, index) => stored[index] === true),
    shared: record.shared === true,
    closed: record.closed === true,
  };
}

/** 写入失败（存储已满、隐私模式）时静默：调用方拿到的返回值在本次会话内仍然可用 */
function save(projectId: string, state: ProjectMethodState): void {
  try {
    localStorage.setItem(projectMethodKey(projectId), JSON.stringify(state));
  } catch {
    /* 忽略：本次会话内返回值仍然可用 */
  }
}

/** 读出当前进度并修改后保存。项目没有使用方法时什么都不做，返回 null */
function update(projectId: string, change: (state: ProjectMethodState) => ProjectMethodState): ProjectMethodState | null {
  const current = getMethodState(projectId);
  if (!current) return null;
  const next = change(current);
  save(projectId, next);
  return next;
}

function methodOf(state: ProjectMethodState): Method | undefined {
  return getMethod(state.methodId);
}

/**
 * 给项目指定一种方法：所有步骤为未完成，经验未沉淀，未闭环。
 * 重新指定（换一种方法，或同一种方法再来一轮）会从头开始。
 * 方法不存在或项目 id 为空时什么都不做，返回 null。
 */
export function applyMethod(projectId: string, methodId: string): ProjectMethodState | null {
  const method = getMethod(methodId);
  if (!projectId || !method) return null;
  const state: ProjectMethodState = {
    methodId: method.id,
    done: method.steps.map(() => false),
    shared: false,
    closed: false,
  };
  save(projectId, state);
  return state;
}

/** 勾选或取消勾选某一步（按步骤序号，从 0 开始），返回更新后的进度。序号无效时不改变进度 */
export function toggleStep(projectId: string, index: number): ProjectMethodState | null {
  return update(projectId, state => {
    if (!Number.isInteger(index) || index < 0 || index >= state.done.length) return state;
    const done = [...state.done];
    done[index] = !done[index];
    return { ...state, done };
  });
}

/** 把经验标记为已沉淀（目前只有 8D 的闭环需要），返回更新后的进度 */
export function markShared(projectId: string): ProjectMethodState | null {
  return update(projectId, state => (state.shared ? state : { ...state, shared: true }));
}

/** 某份进度是否处于「已闭环」：标记过闭环，并且闭环条件现在仍然全部满足 */
export function isClosedState(method: Method | undefined, state: ProjectMethodState | null): boolean {
  return !!method && !!state && state.closed === true && isClosed(method, state);
}

/** 某个项目的方法是否已闭环。没有使用方法的项目不算已闭环 */
export function isProjectClosed(projectId: string): boolean {
  const state = getMethodState(projectId);
  return isClosedState(state ? methodOf(state) : undefined, state);
}

/**
 * 把项目标记为已闭环：只有闭环条件全部满足时才生效。
 * 返回操作之后项目是否处于已闭环。
 */
export function closeProject(projectId: string): boolean {
  const updated = update(projectId, state => {
    const method = methodOf(state);
    return method && isClosed(method, state) ? { ...state, closed: true } : state;
  });
  return isClosedState(updated ? methodOf(updated) : undefined, updated);
}

/** 清除项目使用的方法和全部进度 */
export function clearMethod(projectId: string): void {
  if (!projectId) return;
  try {
    localStorage.removeItem(projectMethodKey(projectId));
  } catch {
    /* 忽略：读的时候同样会容错 */
  }
}
