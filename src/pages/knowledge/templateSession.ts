/**
 * 模版库 · 一次填写的暂存（只在本次使用期间保留，不写入本机存储）
 *
 * 在某个模型的「模型使用」里填写的内容，返回模版库再回来、或者去别的页面再回来时还在。
 * 按使用者分开保存，换一个人登录不会看到上一个人没有保存的内容。
 */
import type { AnalysisModel } from '@/lib/templateLibrary';
import { createWorkspace, type Workspace } from '@/lib/templateOps';

/** none：不是草稿；untouched：生成草稿后还没有改动；modified：在草稿基础上改动过 */
export type DraftState = 'none' | 'untouched' | 'modified';

export interface ModelSession {
  workspace: Workspace;
  /** 关联的目标 */
  goalId: string | null;
  draft: DraftState;
  /** 这次填写已经保存成的分析记录；再次保存时更新它，而不是另存一条 */
  recordId: string | null;
  /** 最近一次保存时写入的内容；新建的记录靠它找回 */
  savedContent: string | null;
}

const sessions = new Map<string, ModelSession>();

function key(userId: string | null | undefined, modelId: string): string {
  return `${userId || '-'}|${modelId}`;
}

export function newSession(model: Pick<AnalysisModel, 'spec'>): ModelSession {
  return { workspace: createWorkspace(model.spec), goalId: null, draft: 'none', recordId: null, savedContent: null };
}

export function loadSession(userId: string | null | undefined, model: Pick<AnalysisModel, 'id' | 'spec'>): ModelSession {
  return sessions.get(key(userId, model.id)) ?? newSession(model);
}

export function storeSession(userId: string | null | undefined, modelId: string, session: ModelSession): void {
  sessions.set(key(userId, modelId), session);
}

export function clearSessions(): void {
  sessions.clear();
}
