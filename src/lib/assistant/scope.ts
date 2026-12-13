/**
 * TBH 助手层 · 个人聚焦与可见范围（只放规则，不依赖界面）
 *
 * 规则（已经确认的方案）：
 * - 员工和经理相同，都只使用个人界面；只有管理员（role 为 admin）可以使用团队层面的功能。
 * - 「工作」文件夹的笔记对所有成员可见；其他文件夹的笔记只有创建者本人可见，管理员也不能查看他人的。
 * - 以上新增的行为都受开关 focus（个人聚焦与可见范围）控制：开关关闭时，除了笔记的文件夹规则，
 *   各个判断都返回「不限制」，界面和行为与原来完全一致。
 *   笔记的文件夹规则在开关出现之前就已经生效，所以不受开关影响；开关打开后只是不再允许管理员查看全部笔记。
 *
 * 各页面只调用这里的函数，不要各自写一套判断。
 */
import { isFeatureOn } from './core';

/** 发起查看的人；只需要编号和角色 */
export interface ScopeViewer { id?: string; role?: string }

/* ================= 团队层面的功能 ================= */

/**
 * 某角色能否使用团队层面的功能：团队整体视图、管理中心、整体业务、Agent 协作、
 * 业务现况、风险智能，以及团队层面的卡片（团队花园、团队主业务看板、团队喜讯等）。
 * 只有管理员可以；开关关闭时所有人都可以（与原来一致）。
 */
export function canUseTeamFeatures(viewer: ScopeViewer | null | undefined): boolean {
  if (!isFeatureOn('focus')) return true;
  return viewer?.role === 'admin';
}

/** 判断某个入口（页面、页签）是否只对管理员开放 */
function adminOnlyWhenFocused(key: string, adminOnlyKeys: readonly string[]): boolean {
  return isFeatureOn('focus') && adminOnlyKeys.includes(key);
}

/* ================= 页面与导航 ================= */

/** 只有管理员才能打开的页面 */
export const ADMIN_ONLY_PAGES: readonly string[] = ['admin', 'biz', 'agents'];

/** 某人能否打开某个页面。不能打开的页面由调用方显示一句说明，不渲染页面内容 */
export function canOpenPage(viewer: ScopeViewer | null | undefined, page: string): boolean {
  // 「帮助与更新说明」只对管理员开放（入口和页面都是），不受「个人聚焦」开关影响
  if (page === 'help') return viewer?.role === 'admin';
  if (!adminOnlyWhenFocused(page, ADMIN_ONLY_PAGES)) return true;
  return viewer?.role === 'admin';
}

/** 从一组导航入口里去掉这个人不能使用的入口 */
export function visibleNavPages<T extends string>(viewer: ScopeViewer | null | undefined, pages: readonly T[]): T[] {
  return pages.filter(page => canOpenPage(viewer, page));
}

/* ================= 工作台与报告的页签 ================= */

/** 工作台里只有管理员才能看的页签：业务现况、风险智能 */
export const ADMIN_ONLY_DASHBOARD_TABS: readonly string[] = ['business', 'riskAI'];

/** 非管理员打开工作台时默认显示的页签 */
export const PERSONAL_DASHBOARD_TAB = 'myToday';

/** 某人能否使用工作台的某个页签 */
export function canUseDashboardTab(viewer: ScopeViewer | null | undefined, tab: string): boolean {
  if (!adminOnlyWhenFocused(tab, ADMIN_ONLY_DASHBOARD_TABS)) return true;
  return viewer?.role === 'admin';
}

/**
 * 工作台实际显示的页签：请求的页签对这个人不可用时，改用给定的默认页签
 * （默认页签由 defaultDashboardTab 给出）。
 */
export function resolveDashboardTab<CURRENT extends string, FALLBACK extends string>(
  viewer: ScopeViewer | null | undefined, requested: CURRENT, fallback: FALLBACK,
): CURRENT | FALLBACK {
  return canUseDashboardTab(viewer, requested) ? requested : fallback;
}

/** 打开工作台时默认显示的页签：非管理员打开「我的今日」，管理员沿用原来的默认值 */
export function defaultDashboardTab<T extends string>(viewer: ScopeViewer | null | undefined, teamDefault: T): T | typeof PERSONAL_DASHBOARD_TAB {
  if (canUseTeamFeatures(viewer)) return teamDefault;
  return PERSONAL_DASHBOARD_TAB;
}

/** 报告页里只有管理员才能看的页签：成员对比 */
export const ADMIN_ONLY_REPORT_TABS: readonly string[] = ['compare'];

/** 某人能否使用报告页的某个页签 */
export function canUseReportTab(viewer: ScopeViewer | null | undefined, tab: string): boolean {
  if (!adminOnlyWhenFocused(tab, ADMIN_ONLY_REPORT_TABS)) return true;
  return viewer?.role === 'admin';
}

/* ================= 查看对象与数据范围 ================= */

/** 目标、项目、任务表示「谁负责、谁参与」的字段 */
export interface ScopedRow { leaderId?: string; supporterIds?: string[] | null }

type ScopeItem = ScopedRow & { id: string; deletedAt?: string | null };

/** 还在使用的条目（已删除的不算） */
function aliveRows<T extends ScopeItem>(rows: readonly T[] | null | undefined): T[] {
  return (rows ?? []).filter(row => !!row && typeof row.id === 'string' && !row.deletedAt);
}

/**
 * 按规则校正「查看对象」。个人范围下，非管理员的查看对象始终是本人：
 * 登录、刷新恢复、切换用户等所有设置查看对象的地方都经过这里，管理员不变。
 * 没有登录用户时不处理。
 */
export function resolveViewingMemberId(viewer: ScopeViewer | null | undefined, viewingMemberId: string | null): string | null {
  if (!isFeatureOn('focus') || !viewer?.id || viewer.role === 'admin') return viewingMemberId;
  return viewer.id;
}

/** 是否处于个人范围（只看某一个人；对非管理员来说就是只看本人）。团队整体视图下为 false */
export function isPersonalScope(viewer: ScopeViewer | null | undefined, viewingMemberId: string | null): boolean {
  return resolveViewingMemberId(viewer, viewingMemberId) !== null;
}

/** 与某人有关的条目：本人负责，或者本人是协作人 */
function involves(row: ScopedRow, who: string): boolean {
  return row.leaderId === who || !!row.supporterIds && row.supporterIds.includes(who);
}

/**
 * 某人界面上应该出现的目标、项目、任务：个人范围下只保留与被查看的人有关的；
 * 团队范围下保留全部。已删除的不出现。用于简报、报告、甘特图等按范围生成内容的场合。
 */
export function itemsInScope<T extends ScopeItem>(
  rows: readonly T[] | null | undefined, viewer: ScopeViewer | null | undefined, viewingMemberId: string | null,
): T[] {
  const alive = aliveRows(rows);
  const who = resolveViewingMemberId(viewer, viewingMemberId);
  if (who === null) return alive;
  return alive.filter(row => involves(row, who));
}

/**
 * 某人在搜索结果、下拉选项、图谱里应该看到的目标、项目、任务。
 * 与 itemsInScope 的区别：这里不看「查看对象」，只按这个人自己算——
 * 管理员看全部；其他成员（员工和经理）只看本人负责或参与的；开关关闭时所有人看全部（与原来一致）。
 * 已删除的不出现；没有登录用户时，开关打开的情况下一条也不显示。
 */
export function itemsVisibleTo<T extends ScopeItem>(rows: readonly T[] | null | undefined, viewer: ScopeViewer | null | undefined): T[] {
  const alive = aliveRows(rows);
  if (canUseTeamFeatures(viewer)) return alive;
  const who = viewer?.id;
  return who ? alive.filter(row => involves(row, who)) : [];
}

/**
 * 下拉框的选项。candidates 是这个下拉框原来列出的全部选项（例如已经去掉本条和下级的），
 * 这里只留这个人看得到的，规则与 itemsVisibleTo 相同。已经选中的那一项即使不在本人范围内、或已删除，
 * 也照常留在选项里——否则下拉框会显示成第一项（如「无」），看起来像没有设置。
 * 原本就不在 candidates 里的（本条、下级）不会因为被选中而加回来。
 */
export function visibleOptions<T extends ScopeItem>(
  candidates: readonly T[] | null | undefined, viewer: ScopeViewer | null | undefined, selectedId: string | null | undefined,
): T[] {
  const visible = itemsVisibleTo(candidates, viewer);
  if (!selectedId || visible.some(row => row.id === selectedId)) return visible;
  const selected = (candidates ?? []).find(row => row && row.id === selectedId);
  return selected ? [...visible, selected] : visible;
}

/**
 * 某人能否查看某一条目标、项目、任务：管理员可以查看任何一条；其他成员只能查看本人负责或参与的。
 * 开关关闭时所有人都可以（与原来一致）。打开详情之前用它判断——别人发来的链接、通知可能指向与自己无关的事项。
 */
export function canViewItem(viewer: ScopeViewer | null | undefined, item: ScopedRow): boolean {
  if (canUseTeamFeatures(viewer)) return true;
  return !!viewer?.id && involves(item, viewer.id);
}

/* ================= 笔记 ================= */

/** 对所有成员可见的笔记文件夹 */
export const SHARED_NOTE_FOLDER = '工作';

/**
 * 某条笔记对某人是否可见：「工作」文件夹的笔记全员可见；其他文件夹只有创建者本人可见，
 * 管理员也不能查看他人的。没有登录用户时只能看到「工作」文件夹。
 */
export function isNoteVisibleTo(note: { folder?: string | null; createdBy?: string | null }, viewerId: string | null | undefined): boolean {
  if (note.folder === SHARED_NOTE_FOLDER) return true;
  if (!viewerId) return false;
  return note.createdBy === viewerId;
}

/** 从一组笔记里取出某人能看到的笔记（列表、搜索、按文件夹筛选都用它） */
export function visibleNotes<T extends { folder?: string | null; createdBy?: string | null }>(notes: readonly T[], viewerId: string | null | undefined): T[] {
  return notes.filter(note => isNoteVisibleTo(note, viewerId));
}

/**
 * 是否允许「查看全部笔记」。原来管理员可以；开关打开后管理员也只能看到「工作」文件夹和自己的笔记。
 */
export function canSeeAllNotes(viewer: ScopeViewer | null | undefined): boolean {
  if (!isFeatureOn('focus')) return viewer?.role === 'admin';
  return false;
}
