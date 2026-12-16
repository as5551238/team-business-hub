/**
 * TBH · 事项模板（整组模板）：保存、读取、改名、删除，以及按模板整组创建和撤销
 *
 * 整组模板是模板表里的一条普通记录：类型写所选事项的类型，内容是带「整组」标记的结构化数据（见 bundleTemplate.ts）。
 * 所有读取单条模板的地方都要用 singleTemplates 过滤，避免把整组模板当成单条模板使用。
 */
import type { Dispatch } from 'react';
import type { AppState, Template } from '@/types';
import type { Action } from '@/store/types';
import { isFeatureOn } from '@/lib/assistant/core';
import { hasPermission } from '@/store/shared';
import { writeBundle, readBundle, planBundleCreation, describeBundle, type BundleTemplateData, type BundlePlan, type BundleCreateOptions, type BundleRef } from './bundleTemplate';

export type { BundlePlan, BundleTemplateData };

/** 开关打开时才列出整组模板；关闭期间这些记录仍在数据里，重新打开后恢复显示 */
export function bundleTemplates(templates: Template[] | undefined): Template[] {
  if (!isFeatureOn('itemTpl') || !templates) return [];
  return templates.filter(t => readBundle(t.content) !== null);
}

/** 原来的单条模板：不含整组模板（无论开关是否打开） */
export function singleTemplates(templates: Template[] | undefined, type?: Template['type']): Template[] {
  return (templates ?? []).filter(t => readBundle(t.content) === null && (!type || t.type === type));
}

export function bundleData(tpl: Pick<Template, 'content'>): BundleTemplateData | null {
  return readBundle(tpl.content);
}

/** 改名、覆盖更新、删除：创建人本人和管理员可以（与云端的规则一致） */
export function canManageBundle(tpl: Pick<Template, 'createdBy'>, user: { id?: string; role?: string } | null | undefined): boolean {
  if (!user) return false;
  return user.role === 'admin' || (!!user.id && tpl.createdBy === user.id);
}

export interface BundleSaveInput {
  title: string;
  description: string;
  data: BundleTemplateData;
  /** 所选事项第一项的类型，写进模板记录的类型一栏 */
  type: Template['type'];
  userId: string;
  /** 覆盖更新已有的整组模板时传入它的编号 */
  overwriteId?: string | null;
  now?: Date;
}

/** 保存整组模板：新增一条记录，或覆盖更新本人（或管理员）创建的那一条 */
export function saveBundleTemplate(dispatch: Dispatch<Action>, input: BundleSaveInput): 'added' | 'updated' {
  const now = (input.now ?? new Date()).toISOString();
  const content = writeBundle(input.data);
  if (input.overwriteId) {
    dispatch({ type: 'UPDATE_TEMPLATE', payload: { id: input.overwriteId, updates: { title: input.title, description: input.description, content, updatedBy: input.userId, updatedAt: now } } });
    return 'updated';
  }
  dispatch({ type: 'ADD_TEMPLATE', payload: { title: input.title, description: input.description, type: input.type, content, createdBy: input.userId, updatedBy: input.userId, isPublic: true, category: '' } });
  return 'added';
}

/** 改名或修改说明 */
export function renameBundleTemplate(dispatch: Dispatch<Action>, id: string, updates: { title?: string; description?: string }, userId: string): void {
  dispatch({ type: 'UPDATE_TEMPLATE', payload: { id, updates: { ...updates, updatedBy: userId } } });
}

export function deleteBundleTemplate(dispatch: Dispatch<Action>, id: string): void {
  dispatch({ type: 'DELETE_BUNDLE_TEMPLATE', payload: id });
}

/** 生成创建计划：新编号沿用状态仓库的编号规则 */
export function makeBundlePlan(data: BundleTemplateData, opts: Omit<BundleCreateOptions, 'newId'>, newId: (kind: 'goal' | 'project' | 'task' | 'kr' | 'st') => string): BundlePlan {
  return planBundleCreation(data, { ...opts, newId });
}

const ADD_ACTION = { goal: 'ADD_GOAL', project: 'ADD_PROJECT', task: 'ADD_TASK' } as const;
const DELETE_ACTION = { goal: 'DELETE_GOAL', project: 'DELETE_PROJECT', task: 'DELETE_TASK' } as const;
const DELETE_PERMISSION = { goal: 'goals_delete', project: 'projects_delete', task: 'tasks_delete' } as const;

/** 按计划整组创建：每一步派发一次新增动作，由状态仓库照常写入云端 */
export function runBundlePlan(dispatch: Dispatch<Action>, plan: BundlePlan): void {
  for (const step of plan.steps) dispatch({ type: ADD_ACTION[step.kind], payload: step.payload } as Action);
}

/** 撤销：把这一次创建的事项全部移入回收站（沿用现有的删除动作） */
export function undoBundlePlan(dispatch: Dispatch<Action>, plan: BundlePlan): void {
  for (const step of [...plan.steps].reverse()) dispatch({ type: DELETE_ACTION[step.kind], payload: step.id } as Action);
}

/** 当前用户能否撤销这次创建（需要对这次创建的每一种事项都有删除权限） */
export function canUndoBundlePlan(state: AppState, plan: BundlePlan): boolean {
  const user = state.currentUser;
  if (!user) return false;
  return (['goal', 'project', 'task'] as const).every(kind => plan.createdIds[kind].length === 0 || hasPermission(state, user.id, DELETE_PERMISSION[kind]));
}

/** 这组所选事项第一项的类型 */
export function bundleRecordType(roots: BundleRef[]): Template['type'] {
  return roots[0]?.kind ?? 'task';
}

/** 模板列表里整组模板的说明文字，例如「整组模板 · 1 个目标、1 个项目、4 项任务」 */
export function bundleSummary(tpl: Pick<Template, 'content'>): string {
  const data = readBundle(tpl.content);
  return data ? `整组模板 · ${describeBundle(data)}` : '';
}
