import type { AppState, Goal, AutomationRule, TaskPriority } from '@/types';
import type { Action } from './types';
import { supabaseInsert, supabaseUpdate, supabaseDelete, logActivity } from './supabase';
import { genId } from './utils';
import { needMutate, reducerCanDelete, notifyAssigned, calcGoalLevel, calcGoalProgress, clampTitle, clampDesc, markPendingDelete, diffAssigned, resolveInheritedPriority, executeAutomationActions, matchCondition, tsNow, validateStatusFlow, fireAutomationRules } from './shared';
import { isNotificationRelatedTo, removeNotificationsForItem } from './notificationSlice';

export function goalReducer(state: AppState, action: Action): AppState | null {
  switch (action.type) {
    case 'ADD_GOAL': {
      const s = needMutate(state, ['goals', 'notifications']);
      const now = tsNow();
      const payload = action.payload;
      const pTitle = clampTitle(payload.title) ?? payload.title;
      const pDesc = clampDesc(payload.description) ?? payload.description;
      const inheritedPriority = payload.parentId ? resolveInheritedPriority(s, { goalId: payload.parentId }) : undefined;
      const g: Goal = {
        ...payload,
        title: pTitle,
        description: pDesc,
        // 整组模板创建时由调用方预先指定编号，这样关联可以在同一次创建里对应上
        id: payload.id ?? genId('g'),
        appType: payload.appType ?? 'personal',
        progress: 0,
        priority: ((inheritedPriority || payload.priority) ?? 'medium') as TaskPriority,
        tags: payload.tags ?? [],
        supporterIds: payload.supporterIds ?? [],
        category: payload.category ?? '',
        attachments: payload.attachments ?? [],
        trackingRecords: payload.trackingRecords ?? [],
        repeatCycle: payload.repeatCycle ?? 'none',
        selectedKRIds: payload.selectedKRIds ?? [],
        teamId: payload.teamId || s.currentTeamId || '__default__',
        discussionThreadId: payload.discussionThreadId ?? null,
        summary: payload.summary ?? '',
        keyResults: (payload.keyResults ?? []).map((kr: any) => ({ ...kr, selected: kr.selected ?? true })),
        createdAt: now,
        updatedAt: now,
      };
      s.goals.push(g);
      supabaseInsert('goals', g);
      logActivity({ memberId: state.currentUser?.id, action: '创建', targetType: '目标', targetId: g.id, targetTitle: g.title });
      notifyAssigned(s, state.currentUser?.id, [g.leaderId, ...(g.supporterIds ?? [])].filter(Boolean), g.title, g.id, 'goal');
      for (const rule of s.automationRules) {
        if (rule.trigger === 'item_created' && rule.itemType === 'goal' && rule.enabled !== false) {
          try { executeAutomationActions(s, rule, g.id, 'goal', g.title); } catch (e) { console.warn('item_created automation failed:', e); }
        }
      }
      return s;
    }

    case 'UPDATE_GOAL': {
      const s = needMutate(state, ['goals', 'notifications', 'projects', 'tasks']);
      const now = tsNow();
      const idx = s.goals.findIndex(g => g.id === action.payload.id);
      if (idx !== -1) {
        const oldUpdatedAt = s.goals[idx].updatedAt;
        const oldLeaderId = s.goals[idx].leaderId;
        const oldSupporterIds = s.goals[idx].supporterIds;
        const oldStatus = s.goals[idx].status;
        const updates = { ...action.payload.updates };
        if (updates.title) updates.title = clampTitle(updates.title) ?? updates.title;
        if (updates.description) updates.description = clampDesc(updates.description) ?? updates.description;
        if ('parentId' in updates) {
          const newParentId = updates.parentId !== undefined ? updates.parentId : s.goals[idx].parentId;
          if (newParentId) {
            const inherited = resolveInheritedPriority(s, { goalId: newParentId });
            if (inherited) updates.priority = inherited as TaskPriority;
          }
        }
        if (updates.parentId === action.payload.id) updates.parentId = null;
        if (updates.status !== undefined && oldStatus && updates.status !== oldStatus) {
          const { allowed, rule } = validateStatusFlow(s, action.payload.id, 'goal', oldStatus, updates.status);
          if (!allowed) {
            delete updates.status;
            s.notifications.unshift({ id: genId('n'), type: 'sync', title: '状态变更被拒绝', message: `「${s.goals[idx].title}」的状态无法从「${oldStatus}」变为「${updates.status}」，流程规则限制`, relatedId: s.goals[idx].id, relatedType: 'goal', memberId: state.currentUser?.id || '', read: false, createdAt: new Date().toISOString() });
          } else if (rule) {
            executeAutomationActions(s, rule as unknown as AutomationRule, s.goals[idx].id, 'goal', s.goals[idx].title);
          }
        }
        s.goals[idx] = { ...s.goals[idx], ...updates, updatedAt: now };
        s.goals[idx].progress = calcGoalProgress(s.goals, action.payload.id);
        supabaseUpdate('goals', action.payload.id, { ...updates, progress: s.goals[idx].progress, updated_at: now }, oldUpdatedAt);
        // 级联更新父目标进度
        if (s.goals[idx].parentId) {
          const pIdx = s.goals.findIndex(g => g.id === s.goals[idx].parentId!);
          if (pIdx !== -1) {
            s.goals[pIdx].progress = calcGoalProgress(s.goals, s.goals[idx].parentId!);
            s.goals[pIdx].updatedAt = now;
            supabaseUpdate('goals', s.goals[idx].parentId!, { progress: s.goals[pIdx].progress, updated_at: now });
            // 递归向上更新祖先目标
            let ancestorId = s.goals[pIdx].parentId;
            while (ancestorId) {
              const aIdx = s.goals.findIndex(g => g.id === ancestorId);
              if (aIdx === -1) break;
              s.goals[aIdx].progress = calcGoalProgress(s.goals, ancestorId);
              s.goals[aIdx].updatedAt = now;
              supabaseUpdate('goals', ancestorId, { progress: s.goals[aIdx].progress, updated_at: now });
              ancestorId = s.goals[aIdx].parentId;
            }
          }
        }
        if ('leaderId' in updates || 'supporterIds' in updates) {
          const newlyAssigned = diffAssigned(oldLeaderId, oldSupporterIds, updates.leaderId ?? oldLeaderId, updates.supporterIds ?? oldSupporterIds);
          notifyAssigned(s, state.currentUser?.id, newlyAssigned, s.goals[idx].title, s.goals[idx].id, 'goal');
        }
        if (updates.status && updates.status !== oldStatus) {
          fireAutomationRules(s, s.goals[idx].id, 'goal', s.goals[idx].title, 'status_change', updates, s.goals[idx] as unknown as Record<string, unknown>);
          // F5: 目标变更联动 — 级联到关联的项目和任务
          const goalId = action.payload.id;
          const newStatus = updates.status;
          if (['done', 'blocked', 'cancelled'].includes(newStatus)) {
            const cascadeStatus = newStatus === 'done' ? 'done' : newStatus === 'blocked' ? 'blocked' : 'cancelled';
            // Cascade to projects linked to this goal
            s.projects.filter(p => p.goalId === goalId && !p.deletedAt).forEach(p => {
              if (p.status !== cascadeStatus) {
                const pIdx = s.projects.indexOf(p);
                s.projects[pIdx] = { ...p, status: cascadeStatus, updatedAt: now };
                supabaseUpdate('projects', p.id, { status: cascadeStatus, updated_at: now });
                // Cascade further to tasks in this project
                s.tasks.filter(t => t.projectId === p.id && !t.deletedAt).forEach(t => {
                  if (t.status !== cascadeStatus) {
                    const tIdx = s.tasks.indexOf(t);
                    s.tasks[tIdx] = { ...t, status: cascadeStatus, updatedAt: now, ...(cascadeStatus === 'done' ? { completedAt: now } : { completedAt: null }) };
                    supabaseUpdate('tasks', t.id, { status: cascadeStatus, updated_at: now, ...(cascadeStatus === 'done' ? { completed_at: now } : { completed_at: null }) });
                  }
                });
              }
            });
            // Also cascade to tasks directly linked to this goal (no project)
            s.tasks.filter(t => t.goalId === goalId && !t.projectId && !t.deletedAt).forEach(t => {
              if (t.status !== cascadeStatus) {
                const tIdx = s.tasks.indexOf(t);
                s.tasks[tIdx] = { ...t, status: cascadeStatus, updatedAt: now, ...(cascadeStatus === 'done' ? { completedAt: now } : { completedAt: null }) };
                supabaseUpdate('tasks', t.id, { status: cascadeStatus, updated_at: now, ...(cascadeStatus === 'done' ? { completed_at: now } : { completed_at: null }) });
              }
            });
          }
        }
        if (Object.keys(updates).some(k => k !== 'status')) {
          fireAutomationRules(s, s.goals[idx].id, 'goal', s.goals[idx].title, 'field_change', updates, s.goals[idx] as unknown as Record<string, unknown>);
        }
      }
      return s;
    }

    case 'DELETE_GOAL': {
      if (!reducerCanDelete(state, 'goals_delete')) return state;
      const gid = action.payload;
      // 这个目标有相关通知时才需要同时改动通知列表
      const hasRelatedNotifications = state.notifications.some(n => isNotificationRelatedTo(n, gid, 'goal'));
      const s = needMutate(state, hasRelatedNotifications ? ['goals', 'projects', 'tasks', 'notifications'] : ['goals', 'projects', 'tasks']);
      const now = tsNow();
      const deletedGoal = s.goals.find(g => g.id === gid);
      if (deletedGoal) {
        deletedGoal.deletedAt = now;
        deletedGoal.updatedAt = now;
        supabaseUpdate('goals', gid, { deleted_at: now, updated_at: now });
        // P3-#5: clean child references
        s.projects.filter(p => p.goalId === gid && !p.deletedAt).forEach(p => {
          const pIdx = s.projects.findIndex(pp => pp.id === p.id);
          if (pIdx === -1) return;
          s.projects[pIdx] = { ...p, goalId: null, updatedAt: now };
          supabaseUpdate('projects', p.id, { goal_id: null, updated_at: now });
        });
        s.tasks.filter(t => t.goalId === gid && !t.deletedAt).forEach(t => {
          const tIdx = s.tasks.findIndex(tt => tt.id === t.id);
          if (tIdx === -1) return;
          s.tasks[tIdx] = { ...t, goalId: null, updatedAt: now };
          supabaseUpdate('tasks', t.id, { goal_id: null, updated_at: now });
        });
        s.goals.filter(g => g.parentId === gid && !g.deletedAt).forEach(g => {
          const gIdx = s.goals.findIndex(gg => gg.id === g.id);
          if (gIdx === -1) return;
          s.goals[gIdx] = { ...g, parentId: null, level: 0, updatedAt: now };
          supabaseUpdate('goals', g.id, { parent_id: null, level: 0, updated_at: now });
        });
      }
      // 这个目标的相关通知（待审批、指派等）一并移除；以后恢复这个目标时不需要恢复通知
      removeNotificationsForItem(s, gid, 'goal');
      return s;
    }
    case 'RESTORE_GOAL': {
      const gid = action.payload;
      const s = needMutate(state, ['goals']);
      const goal = s.goals.find(g => g.id === gid);
      if (goal) {
        goal.deletedAt = undefined;
        goal.updatedAt = tsNow();
        supabaseUpdate('goals', gid, { deleted_at: null, updated_at: goal.updatedAt });
      }
      return s;
    }

    case 'MOVE_GOAL_PARENT': {
      const s = needMutate(state, ['goals']);
      const now = tsNow();
      if (action.payload.newParentId === action.payload.goalId) return state;
      const idx = s.goals.findIndex(g => g.id === action.payload.goalId);
      if (idx !== -1) {
        s.goals[idx].parentId = action.payload.newParentId;
        s.goals[idx].level = calcGoalLevel(s.goals, action.payload.goalId, action.payload.newParentId);
        s.goals[idx].updatedAt = now;
        function recalcDescendants(parentId: string, visited = new Set<string>()) {
          if (visited.has(parentId)) return; // cycle guard
          visited.add(parentId);
          s.goals.filter(g => g.parentId === parentId).forEach(child => {
            const p = s.goals.find(pp => pp.id === parentId);
            child.level = (p ? p.level : 0) + 1;
            child.updatedAt = now;
            // Bug#14 fix: sync descendant level to Supabase
            supabaseUpdate('goals', child.id, { level: child.level, updated_at: now });
            recalcDescendants(child.id, visited);
          });
        }
        recalcDescendants(action.payload.goalId);
        supabaseUpdate('goals', action.payload.goalId, { parent_id: action.payload.newParentId, level: s.goals[idx].level, updated_at: now });
      }
      return s;
    }

    case 'UPDATE_KEY_RESULT': {
      const s = needMutate(state, ['goals']);
      const now = tsNow();
      const idx = s.goals.findIndex(g => g.id === action.payload.goalId);
      if (idx !== -1) {
        const g = s.goals[idx];
        g.keyResults = g.keyResults.map(kr => kr.id === action.payload.krId ? { ...kr, currentValue: action.payload.value } : kr);
        g.progress = calcGoalProgress(s.goals, action.payload.goalId);
        g.updatedAt = now;
        supabaseUpdate('goals', action.payload.goalId, { key_results: g.keyResults, progress: g.progress, updated_at: now });
        // Bug#13 fix: recursively update ancestor goals' progress + sync to Supabase
        let ancestorId = g.parentId;
        while (ancestorId) {
          const aIdx = s.goals.findIndex(gg => gg.id === ancestorId);
          if (aIdx === -1) break;
          s.goals[aIdx].progress = calcGoalProgress(s.goals, ancestorId);
          s.goals[aIdx].updatedAt = now;
          supabaseUpdate('goals', ancestorId, { progress: s.goals[aIdx].progress, updated_at: now });
          ancestorId = s.goals[aIdx].parentId;
        }
      }
      return s;
    }

    case 'SUBMIT_GOAL_APPROVAL': {
      const s = needMutate(state, ['goals', 'approvalAudits']);
      const g = s.goals.find(g => g.id === action.payload);
      if (!g) return state;
      const now = tsNow();
      const idx = s.goals.indexOf(g);
      s.goals[idx] = { ...g, approvalStatus: 'pending', updatedAt: now };
      s.approvalAudits.push({ id: genId('aa'), goalId: g.id, action: 'submit', actorId: s.currentUser?.id ?? '', comment: '', createdAt: now });
      supabaseUpdate('goals', g.id, { approval_status: 'pending', updated_at: now });
      return s;
    }

    case 'APPROVE_GOAL': {
      const s = needMutate(state, ['goals', 'approvalAudits']);
      const g = s.goals.find(g => g.id === action.payload.id);
      if (!g || g.approvalStatus !== 'pending') return state;
      const now = tsNow();
      const idx = s.goals.indexOf(g);
      s.goals[idx] = { ...g, approvalStatus: 'approved', updatedAt: now };
      s.approvalAudits.push({ id: genId('aa'), goalId: g.id, action: 'approve', actorId: s.currentUser?.id ?? '', comment: action.payload.comment, createdAt: now });
      supabaseUpdate('goals', g.id, { approval_status: 'approved', updated_at: now });
      return s;
    }

    case 'REJECT_GOAL': {
      const s = needMutate(state, ['goals', 'approvalAudits']);
      const g = s.goals.find(g => g.id === action.payload.id);
      if (!g || g.approvalStatus !== 'pending') return state;
      const now = tsNow();
      const idx = s.goals.indexOf(g);
      s.goals[idx] = { ...g, approvalStatus: 'rejected', updatedAt: now };
      s.approvalAudits.push({ id: genId('aa'), goalId: g.id, action: 'reject', actorId: s.currentUser?.id ?? '', comment: action.payload.comment, createdAt: now });
      supabaseUpdate('goals', g.id, { approval_status: 'rejected', updated_at: now });
      return s;
    }

    case 'RECALL_GOAL_APPROVAL': {
      const s = needMutate(state, ['goals', 'approvalAudits']);
      const g = s.goals.find(g => g.id === action.payload);
      if (!g || g.approvalStatus !== 'pending') return state;
      const now = tsNow();
      const idx = s.goals.indexOf(g);
      s.goals[idx] = { ...g, approvalStatus: 'draft', updatedAt: now };
      s.approvalAudits.push({ id: genId('aa'), goalId: g.id, action: 'recall', actorId: s.currentUser?.id ?? '', comment: '', createdAt: now });
      supabaseUpdate('goals', g.id, { approval_status: 'draft', updated_at: now });
      return s;
    }

    default: return null;
  }
}
