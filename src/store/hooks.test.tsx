import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type {Note, AppState, Member, Goal, Project, Task, Notification, Tag, Category, Permission} from '@/types';
import { ensureAppStateDefaults } from '@/store/types';

// ---------- mock useStore ----------

const mockDispatch = vi.fn();

let mockState: AppState;

function setMockState(partial: Partial<AppState>) {
  const base = ensureAppStateDefaults({
    members: partial.members ?? [],
    ...partial,
  } as any);
  mockState = base;
}

vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: mockDispatch }),
}));

// ---------- imports after mock ----------

import {
  useMemberLookup,
  useActiveMembers,
  useItemLookupMaps,
  useProjectTasks,
  useGoalProjects,
  useMemberTasks,
  usePermissions,
  useViewingMember,
  useMemberData,
  useReviewList,
  useItemLinks,
  useTags,
  useCategories,
  useBookmarks,
  useNotes,
  noteVisibleTo,
  useScheduleEvents,
  useKnowledge,
  useTemplates,
  useDashboardStats,
  useGoalTree,
  useBackupExport,
} from './hooks';

// ---------- test data ----------

function makeMember(overrides: Partial<Member> = {}): Member {
  return {
    id: 'm1', name: '张三', nickname: '三哥', wechatId: '', phone: '', email: '',
    role: 'admin', department: '', avatar: 'https://avatar/m1.png', status: 'active',
    joinDate: '2024-01-01', permissions: ['goals_view', 'goals_create'],
    teamId: '__default__', updatedAt: '2024-01-01',
    ...overrides,
  };
}

function makeGoal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: 'g1', title: '目标1', description: '', type: 'okr', status: 'in_progress',
    priority: 'high', parentId: null, level: 0, category: '', appType: 'personal',
    startDate: '2024-01-01', endDate: '2024-12-31', leaderId: 'm1',
    supporterIds: [], tags: [], keyResults: [], selectedKRIds: [],
    attachments: [], trackingRecords: [], repeatCycle: 'none', progress: 50,
    discussionThreadId: null, summary: '', teamId: '__default__',
    createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'p1', title: '项目1', description: '', goalId: 'g1', parentId: null,
    status: 'in_progress', priority: 'medium', startDate: '2024-01-01', endDate: '2024-06-30',
    leaderId: 'm1', supporterIds: [], tags: [], category: '', appType: 'personal',
    attachments: [], trackingRecords: [], repeatCycle: 'none', taskCount: 2, progress: 30,
    discussionThreadId: null, summary: '', teamId: '__default__',
    createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1', title: '任务1', description: '', projectId: 'p1', goalId: 'g1', parentId: null,
    status: 'todo', priority: 'medium', leaderId: 'm1', supporterIds: [], tags: [],
    category: '', appType: 'personal', startDate: '2024-01-01', dueDate: '2024-03-01',
    reminderDate: null, completedAt: null, subtasks: [], attachments: [],
    trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
    discussionThreadId: null, summary: '', teamId: '__default__',
    createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z',
    ...overrides,
  };
}

// ---------- tests ----------

describe('hooks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setMockState({
      members: [makeMember()],
      goals: [],
      projects: [],
      tasks: [],
      notifications: [],
      activities: [],
      itemLinks: [],
      tags: [],
      categories: [],
      templates: [],
      scheduleEvents: [],
      notes: [],
      knowledge: [],
      reviews: [],
      comments: [],
      bookmarks: [],
      savedViews: [],
      currentUser: makeMember(),
    });
  });

  describe('useMemberLookup', () => {
    it('returns name by id', () => {
      const { result } = renderHook(() => useMemberLookup());
      expect(result.current.getName('m1')).toBe('张三');
    });

    it('returns 未知 for unknown id', () => {
      const { result } = renderHook(() => useMemberLookup());
      expect(result.current.getName('unknown')).toBe('未知');
    });

    it('returns 未知 for undefined id', () => {
      const { result } = renderHook(() => useMemberLookup());
      expect(result.current.getName(undefined)).toBe('未知');
    });

    it('returns avatar by id', () => {
      const { result } = renderHook(() => useMemberLookup());
      expect(result.current.getAvatar('m1')).toBe('https://avatar/m1.png');
    });

    it('returns empty string for unknown avatar', () => {
      const { result } = renderHook(() => useMemberLookup());
      expect(result.current.getAvatar('unknown')).toBe('');
    });

    it('returns empty string for undefined avatar id', () => {
      const { result } = renderHook(() => useMemberLookup());
      expect(result.current.getAvatar(undefined)).toBe('');
    });

    it('returns member object by id', () => {
      const { result } = renderHook(() => useMemberLookup());
      expect(result.current.getMember('m1')?.name).toBe('张三');
    });

    it('returns undefined for unknown member id', () => {
      const { result } = renderHook(() => useMemberLookup());
      expect(result.current.getMember('unknown')).toBeUndefined();
    });

    it('returns undefined for undefined member id', () => {
      const { result } = renderHook(() => useMemberLookup());
      expect(result.current.getMember(undefined)).toBeUndefined();
    });

    it('populates nameMap, avatarMap, memberMap', () => {
      const { result } = renderHook(() => useMemberLookup());
      expect(result.current.nameMap.get('m1')).toBe('张三');
      expect(result.current.avatarMap.get('m1')).toBe('https://avatar/m1.png');
      expect(result.current.memberMap.has('m1')).toBe(true);
    });
  });

  describe('useActiveMembers', () => {
    it('returns only active members', () => {
      setMockState({
        members: [
          makeMember({ id: 'm1', name: 'Active', status: 'active' }),
          makeMember({ id: 'm2', name: 'Inactive', status: 'inactive' }),
        ],
      });
      const { result } = renderHook(() => useActiveMembers());
      expect(result.current.activeMembers.length).toBe(1);
      expect(result.current.activeMembers[0].name).toBe('Active');
      expect(result.current.activeCount).toBe(1);
    });

    it('returns empty when no active members', () => {
      setMockState({
        members: [makeMember({ id: 'm1', status: 'inactive' })],
      });
      const { result } = renderHook(() => useActiveMembers());
      expect(result.current.activeCount).toBe(0);
    });
  });

  describe('useItemLookupMaps', () => {
    it('returns goal/project/task title by id', () => {
      setMockState({
        goals: [makeGoal({ id: 'g1', title: '目标X' })],
        projects: [makeProject({ id: 'p1', title: '项目X' })],
        tasks: [makeTask({ id: 't1', title: '任务X' })],
      });
      const { result } = renderHook(() => useItemLookupMaps());
      expect(result.current.getGoalTitle('g1')).toBe('目标X');
      expect(result.current.getProjectTitle('p1')).toBe('项目X');
      expect(result.current.getTaskTitle('t1')).toBe('任务X');
    });

    it('returns empty string for unknown id', () => {
      const { result } = renderHook(() => useItemLookupMaps());
      expect(result.current.getGoalTitle('unknown')).toBe('');
      expect(result.current.getProjectTitle('unknown')).toBe('');
      expect(result.current.getTaskTitle('unknown')).toBe('');
    });

    it('returns empty string for undefined id', () => {
      const { result } = renderHook(() => useItemLookupMaps());
      expect(result.current.getGoalTitle(undefined)).toBe('');
      expect(result.current.getProjectTitle(undefined)).toBe('');
      expect(result.current.getTaskTitle(undefined)).toBe('');
    });

    it('populates goalMap, projectMap, taskMap', () => {
      setMockState({
        goals: [makeGoal({ id: 'g1' })],
        projects: [makeProject({ id: 'p1' })],
        tasks: [makeTask({ id: 't1' })],
      });
      const { result } = renderHook(() => useItemLookupMaps());
      expect(result.current.goalMap.has('g1')).toBe(true);
      expect(result.current.projectMap.has('p1')).toBe(true);
      expect(result.current.taskMap.has('t1')).toBe(true);
    });
  });

  describe('useProjectTasks', () => {
    it('filters tasks by projectId', () => {
      setMockState({
        tasks: [
          makeTask({ id: 't1', projectId: 'p1' }),
          makeTask({ id: 't2', projectId: 'p2' }),
        ],
      });
      const { result } = renderHook(() => useProjectTasks('p1'));
      expect(result.current.length).toBe(1);
      expect(result.current[0].id).toBe('t1');
    });

    it('returns empty for unknown projectId', () => {
      const { result } = renderHook(() => useProjectTasks('unknown'));
      expect(result.current.length).toBe(0);
    });
  });

  describe('useGoalProjects', () => {
    it('returns projects for a goal and its child goals', () => {
      setMockState({
        goals: [
          makeGoal({ id: 'g1', parentId: null }),
          makeGoal({ id: 'g2', parentId: 'g1' }),
        ],
        projects: [
          makeProject({ id: 'p1', goalId: 'g1' }),
          makeProject({ id: 'p2', goalId: 'g2' }),
        ],
      });
      const { result } = renderHook(() => useGoalProjects('g1'));
      expect(result.current.length).toBe(2);
      const ids = result.current.map(p => p.id).sort();
      expect(ids).toEqual(['p1', 'p2']);
    });

    it('returns empty for unknown goalId', () => {
      const { result } = renderHook(() => useGoalProjects('unknown'));
      expect(result.current.length).toBe(0);
    });
  });

  describe('useMemberTasks', () => {
    it('filters tasks where memberId is leader or supporter', () => {
      setMockState({
        tasks: [
          makeTask({ id: 't1', leaderId: 'm1' }),
          makeTask({ id: 't2', leaderId: 'other', supporterIds: ['m1'] }),
          makeTask({ id: 't3', leaderId: 'other', supporterIds: [] }),
        ],
      });
      const { result } = renderHook(() => useMemberTasks('m1'));
      expect(result.current.length).toBe(2);
    });

    it('returns empty for unknown memberId', () => {
      const { result } = renderHook(() => useMemberTasks('unknown'));
      expect(result.current.length).toBe(0);
    });
  });

  describe('usePermissions', () => {
    it('returns isAdmin=true for admin user', () => {
      setMockState({
        members: [makeMember({ id: 'm1', role: 'admin' })],
        currentUser: makeMember({ id: 'm1', role: 'admin' }),
      });
      const { result } = renderHook(() => usePermissions());
      expect(result.current.isAdmin).toBe(true);
    });

    it('returns isAdmin=false for member user', () => {
      setMockState({
        members: [makeMember({ id: 'm1', role: 'member' })],
        currentUser: makeMember({ id: 'm1', role: 'member' }),
      });
      const { result } = renderHook(() => usePermissions());
      expect(result.current.isAdmin).toBe(false);
    });

    it('returns isManager=true for manager/leader/admin', () => {
      setMockState({
        members: [makeMember({ id: 'm1', role: 'manager' })],
        currentUser: makeMember({ id: 'm1', role: 'manager' }),
      });
      const { result } = renderHook(() => usePermissions());
      expect(result.current.isManager).toBe(true);
    });

    it('returns isManager=false for member', () => {
      setMockState({
        members: [makeMember({ id: 'm1', role: 'member' })],
        currentUser: makeMember({ id: 'm1', role: 'member' }),
      });
      const { result } = renderHook(() => usePermissions());
      expect(result.current.isManager).toBe(false);
    });

    it('can() returns false when no currentUser', () => {
      setMockState({ currentUser: null, members: [] });
      const { result } = renderHook(() => usePermissions());
      expect(result.current.can('goals_view')).toBe(false);
    });

    it('can() returns true for admin with any permission', () => {
      setMockState({
        members: [makeMember({ id: 'm1', role: 'admin' })],
        currentUser: makeMember({ id: 'm1', role: 'admin' }),
        teamMembers: [],
      });
      const { result } = renderHook(() => usePermissions());
      expect(result.current.can('goals_view')).toBe(true);
      expect(result.current.can('tasks_manage')).toBe(true);
    });

    it('setMemberPermissions dispatches UPDATE_MEMBER', () => {
      setMockState({
        members: [makeMember({ id: 'm1', role: 'admin' })],
        currentUser: makeMember({ id: 'm1', role: 'admin' }),
      });
      const { result } = renderHook(() => usePermissions());
      act(() => {
        result.current.setMemberPermissions('m2', ['goals_view']);
      });
      expect(mockDispatch).toHaveBeenCalledWith({
        type: 'UPDATE_MEMBER',
        payload: { id: 'm2', updates: { permissions: ['goals_view'] } },
      });
    });
  });

  describe('useViewingMember', () => {
    it('returns isTeamView=true when no viewingMemberId', () => {
      setMockState({
        members: [makeMember({ id: 'm1' })],
        viewingMemberId: null,
      });
      const { result } = renderHook(() => useViewingMember());
      expect(result.current.isTeamView).toBe(true);
      expect(result.current.viewingMember).toBeNull();
    });

    it('returns the viewing member when set', () => {
      setMockState({
        members: [makeMember({ id: 'm1', name: '张三' })],
        viewingMemberId: 'm1',
      });
      const { result } = renderHook(() => useViewingMember());
      expect(result.current.isTeamView).toBe(false);
      expect(result.current.viewingMember?.name).toBe('张三');
    });

    it('returns null viewingMember for unknown id', () => {
      setMockState({
        members: [makeMember({ id: 'm1' })],
        viewingMemberId: 'unknown',
      });
      const { result } = renderHook(() => useViewingMember());
      expect(result.current.viewingMember).toBeNull();
    });

    it('setViewingMember dispatches SET_VIEWING_MEMBER', () => {
      setMockState({
        members: [makeMember({ id: 'm1' })],
        viewingMemberId: null,
      });
      const { result } = renderHook(() => useViewingMember());
      act(() => {
        result.current.setViewingMember('m1');
      });
      expect(mockDispatch).toHaveBeenCalledWith({ type: 'SET_VIEWING_MEMBER', payload: 'm1' });
    });
  });

  describe('useMemberData', () => {
    it('returns goals, projects, tasks, activities for a member', () => {
      setMockState({
        members: [makeMember({ id: 'm1' })],
        goals: [makeGoal({ id: 'g1', leaderId: 'm1' })],
        projects: [makeProject({ id: 'p1', leaderId: 'm1' })],
        tasks: [makeTask({ id: 't1', leaderId: 'm1' })],
        activities: [{ id: 'a1', memberId: 'm1', action: 'create', targetType: 'task', targetId: 't1', targetTitle: '任务1', details: '', createdAt: '2024-01-01T00:00:00Z' }],
      });
      const { result } = renderHook(() => useMemberData('m1'));
      expect(result.current.goals.length).toBe(1);
      expect(result.current.projects.length).toBe(1);
      expect(result.current.tasks.length).toBe(1);
      expect(result.current.activities.length).toBe(1);
    });

    it('includes items where member is a supporter', () => {
      setMockState({
        members: [makeMember({ id: 'm1' })],
        goals: [makeGoal({ id: 'g1', leaderId: 'other', supporterIds: ['m1'] })],
      });
      const { result } = renderHook(() => useMemberData('m1'));
      expect(result.current.goals.length).toBe(1);
    });

    it('returns empty for unknown member', () => {
      const { result } = renderHook(() => useMemberData('unknown'));
      expect(result.current.goals.length).toBe(0);
      expect(result.current.projects.length).toBe(0);
      expect(result.current.tasks.length).toBe(0);
      expect(result.current.activities.length).toBe(0);
    });
  });

  describe('useReviewList', () => {
    it('returns all reviews when no memberId', () => {
      setMockState({
        reviews: [
          { id: 'r1', teamId: '__default__', period: 'month' as const, periodStart: '2024-01-01', periodEnd: '2024-01-31', memberId: 'm1', content: '', improvements: [], metrics: { goalsCompleted: 0, goalsInProgress: 0, projectsCompleted: 0, projectsInProgress: 0, tasksCompleted: 0, tasksOverdue: 0, tasksTotal: 0, completionRate: 0 }, createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
          { id: 'r2', teamId: '__default__', period: 'week' as const, periodStart: '2024-01-01', periodEnd: '2024-01-07', memberId: 'm2', content: '', improvements: [], metrics: { goalsCompleted: 0, goalsInProgress: 0, projectsCompleted: 0, projectsInProgress: 0, tasksCompleted: 0, tasksOverdue: 0, tasksTotal: 0, completionRate: 0 }, createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
        ],
      });
      const { result } = renderHook(() => useReviewList());
      expect(result.current.length).toBe(2);
    });

    it('filters reviews by memberId', () => {
      setMockState({
        reviews: [
          { id: 'r1', teamId: '__default__', period: 'month' as const, periodStart: '2024-01-01', periodEnd: '2024-01-31', memberId: 'm1', content: '', improvements: [], metrics: { goalsCompleted: 0, goalsInProgress: 0, projectsCompleted: 0, projectsInProgress: 0, tasksCompleted: 0, tasksOverdue: 0, tasksTotal: 0, completionRate: 0 }, createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
          { id: 'r2', teamId: '__default__', period: 'week' as const, periodStart: '2024-01-01', periodEnd: '2024-01-07', memberId: 'm2', content: '', improvements: [], metrics: { goalsCompleted: 0, goalsInProgress: 0, projectsCompleted: 0, projectsInProgress: 0, tasksCompleted: 0, tasksOverdue: 0, tasksTotal: 0, completionRate: 0 }, createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
        ],
      });
      const { result } = renderHook(() => useReviewList('m1'));
      expect(result.current.length).toBe(1);
      expect(result.current[0].id).toBe('r1');
    });
  });

  describe('useItemLinks', () => {
    it('filters links by sourceId and sourceType', () => {
      setMockState({
        itemLinks: [
          { id: 'il1', teamId: '__default__', sourceId: 'g1', sourceType: 'goal' as const, targetId: 't1', targetType: 'task' as const, createdAt: '2024-01-01T00:00:00Z' },
          { id: 'il2', teamId: '__default__', sourceId: 'p1', sourceType: 'project' as const, targetId: 't2', targetType: 'task' as const, createdAt: '2024-01-01T00:00:00Z' },
        ],
      });
      const { result } = renderHook(() => useItemLinks('g1', 'goal'));
      expect(result.current.length).toBe(1);
      expect(result.current[0].id).toBe('il1');
    });

    it('returns empty for no matches', () => {
      const { result } = renderHook(() => useItemLinks('unknown', 'goal'));
      expect(result.current.length).toBe(0);
    });
  });

  describe('useTags', () => {
    it('returns tags and dispatch actions', () => {
      setMockState({
        tags: [{ id: 'tag1', teamId: '__default__', name: '标签1', color: '#ff0000', createdAt: '2024-01-01T00:00:00Z' }],
      });
      const { result } = renderHook(() => useTags());
      expect(result.current.tags.length).toBe(1);

      act(() => { result.current.addTag({ name: '新标签', color: '#000', teamId: '__default__', appType: 'personal' } as any); });
      expect(mockDispatch).toHaveBeenCalledWith({ type: 'ADD_TAG', payload: { name: '新标签', color: '#000', teamId: '__default__', appType: 'personal' } });

      act(() => { result.current.updateTag('tag1', { name: '更新' }); });
      expect(mockDispatch).toHaveBeenCalledWith({ type: 'UPDATE_TAG', payload: { id: 'tag1', updates: { name: '更新' } } });

      act(() => { result.current.deleteTag('tag1'); });
      expect(mockDispatch).toHaveBeenCalledWith({ type: 'DELETE_TAG', payload: 'tag1' });
    });
  });

  describe('useCategories', () => {
    it('returns categories and getCategoriesForType', () => {
      setMockState({
        categories: [
          { id: 'cat1', teamId: '__default__', name: '重要', color: '#ff0000', icon: 'star', appliesTo: ['goal' as const, 'task' as const], createdAt: '2024-01-01T00:00:00Z' },
          { id: 'cat2', teamId: '__default__', name: '项目分类', color: '#00ff00', icon: 'tag', appliesTo: ['project' as const], createdAt: '2024-01-01T00:00:00Z' },
        ],
      });
      const { result } = renderHook(() => useCategories());
      expect(result.current.categories.length).toBe(2);
      expect(result.current.getCategoriesForType('goal').length).toBe(1);
      expect(result.current.getCategoriesForType('project').length).toBe(1);
      expect(result.current.getCategoriesForType('task').length).toBe(1);
    });

    it('dispatches addCategory', () => {
      const { result } = renderHook(() => useCategories());
      act(() => { result.current.addCategory({ name: '新分类', color: '#000', icon: 'tag', appliesTo: [], teamId: '__default__', appType: 'personal' } as any); });
      expect(mockDispatch).toHaveBeenCalledWith({ type: 'ADD_CATEGORY', payload: { name: '新分类', color: '#000', icon: 'tag', appliesTo: [], teamId: '__default__', appType: 'personal' } });
    });
  });

  describe('useBookmarks', () => {
    it('returns bookmarks and dispatch actions', () => {
      setMockState({
        bookmarks: [{ id: 'bm1', teamId: '__default__', title: '链接1', url: 'https://example.com', category: '工作', icon: 'file', order: 1, createdAt: '2024-01-01T00:00:00Z' }],
      });
      const { result } = renderHook(() => useBookmarks());
      expect(result.current.bookmarks.length).toBe(1);

      act(() => { result.current.addBookmark({ title: '新链接', url: 'https://new.com', category: '工具', icon: 'link', order: 2, teamId: '__default__', appType: 'personal' } as any); });
      expect(mockDispatch).toHaveBeenCalledWith({ type: 'ADD_BOOKMARK', payload: { title: '新链接', url: 'https://new.com', category: '工具', icon: 'link', order: 2, teamId: '__default__', appType: 'personal' } });
    });
  });

  describe('useNotes', () => {
    it('filters notes by folder', () => {
      setMockState({
        notes: [
          { id: 'n1', teamId: '__default__', title: '笔记1', content: '', folder: '工作', color: '#fff', isPinned: false, category: '', tags: [], linkedItemId: null, linkedItemType: null, createdBy: 'm1', updatedBy: 'm1', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
          { id: 'n2', teamId: '__default__', title: '笔记2', content: '', folder: '个人', color: '#fff', isPinned: true, category: '', tags: [], linkedItemId: null, linkedItemType: null, createdBy: 'm1', updatedBy: 'm1', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
        ],
      });
      const { result } = renderHook(() => useNotes('工作'));
      expect(result.current.notes.length).toBe(1);
      expect(result.current.visibleNotes.length).toBe(1); // 未登录仅工作区可见（原allNotes全量字段已移除）
      // 2026-11 回收站进化：pinnedNotes 基于当前 folder 上下文（软删除笔记也排除）
      expect(result.current.pinnedNotes.length).toBe(0);
      expect(result.current.trashNotes.length).toBe(0);
    });

    it('returns all notes when no folder', () => {
      setMockState({
        currentUser: makeMember(),
        notes: [
          { id: 'n1', teamId: '__default__', title: '笔记1', content: '', folder: '工作', color: '#fff', isPinned: false, category: '', tags: [], linkedItemId: null, linkedItemType: null, createdBy: 'm1', updatedBy: 'm1', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
          { id: 'n2', teamId: '__default__', title: '笔记2', content: '', folder: '个人', color: '#fff', isPinned: true, category: '', tags: [], linkedItemId: null, linkedItemType: null, createdBy: 'm1', updatedBy: 'm1', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
        ],
      });
      const { result } = renderHook(() => useNotes());
      expect(result.current.notes.length).toBe(2);
    });

    // ===== PERM-01 笔记文件夹可见性（2026-11-30 用户需求） =====
    it('工作文件夹全员共享：他人创建的工作笔记我也可见', () => {
      setMockState({
        currentUser: makeMember(),
        notes: [
          { id: 'n1', teamId: '__default__', title: '同事的工作笔记', content: '', folder: '工作', color: '#fff', isPinned: false, category: '', tags: [], linkedItemId: null, linkedItemType: null, createdBy: 'm2', updatedBy: 'm2', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
        ],
      });
      const { result } = renderHook(() => useNotes());
      expect(result.current.notes.length).toBe(1);
      expect(result.current.notes[0].createdBy).toBe('m2');
    });

    it('个人/学习/其他/自建文件夹仅本人可见：他人创建的不可见', () => {
      setMockState({
        currentUser: makeMember(),
        notes: [
          { id: 'n1', teamId: '__default__', title: '我的私人笔记', content: '', folder: '个人', color: '#fff', isPinned: false, category: '', tags: [], linkedItemId: null, linkedItemType: null, createdBy: 'm1', updatedBy: 'm1', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
          { id: 'n2', teamId: '__default__', title: '同事的私人笔记', content: '', folder: '个人', color: '#fff', isPinned: false, category: '', tags: [], linkedItemId: null, linkedItemType: null, createdBy: 'm2', updatedBy: 'm2', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
          { id: 'n3', teamId: '__default__', title: '同事的学习笔记', content: '', folder: '学习', color: '#fff', isPinned: false, category: '', tags: [], linkedItemId: null, linkedItemType: null, createdBy: 'm2', updatedBy: 'm2', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
          { id: 'n4', teamId: '__default__', title: '同事自建文件夹笔记', content: '', folder: '自定义分类', color: '#fff', isPinned: false, category: '', tags: [], linkedItemId: null, linkedItemType: null, createdBy: 'm2', updatedBy: 'm2', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
        ],
      });
      const { result } = renderHook(() => useNotes());
      expect(result.current.notes.length).toBe(1);             // 只见自己创建的
      expect(result.current.notes[0].title).toBe('我的私人笔记');
      expect(result.current.visibleNotes.length).toBe(1); // 权限过滤后仅本人可见（原allNotes全量语义已由visibleNotes权限语义取代）
    });

    it('未登录仅可见工作共享区', () => {
      setMockState({
        notes: [
          { id: 'n1', teamId: '__default__', title: '工作共享', content: '', folder: '工作', color: '#fff', isPinned: false, category: '', tags: [], linkedItemId: null, linkedItemType: null, createdBy: 'm2', updatedBy: 'm2', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
          { id: 'n2', teamId: '__default__', title: '某人私有', content: '', folder: '个人', color: '#fff', isPinned: false, category: '', tags: [], linkedItemId: null, linkedItemType: null, createdBy: 'm2', updatedBy: 'm2', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
        ],
      });
      const { result } = renderHook(() => useNotes());
      expect(result.current.notes.length).toBe(1);
      expect(result.current.notes[0].folder).toBe('工作');
    });

    it('回收站同规则：他人的私人软删除笔记不进我的回收站', () => {
      setMockState({
        currentUser: makeMember(),
        notes: [
          { id: 'n1', teamId: '__default__', title: '我的已删', content: '', folder: '个人', color: '#fff', isPinned: false, category: '', tags: ['del:1700000000000'], linkedItemId: null, linkedItemType: null, createdBy: 'm1', updatedBy: 'm1', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
          { id: 'n2', teamId: '__default__', title: '同事已删工作笔记', content: '', folder: '工作', color: '#fff', isPinned: false, category: '', tags: ['del:1700000000000'], linkedItemId: null, linkedItemType: null, createdBy: 'm2', updatedBy: 'm2', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
          { id: 'n3', teamId: '__default__', title: '同事已删私人笔记', content: '', folder: '其他', color: '#fff', isPinned: false, category: '', tags: ['del:1700000000000'], linkedItemId: null, linkedItemType: null, createdBy: 'm2', updatedBy: 'm2', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
        ],
      });
      const { result } = renderHook(() => useNotes());
      expect(result.current.trashNotes.length).toBe(2);        // 我的私人 + 共享区
      expect(result.current.trashNotes.some(n => n.title === '同事已删私人笔记')).toBe(false);
    });

    it('管理端 all:true 保留全量视图（含他人私有）', () => {
      setMockState({
        currentUser: makeMember(),
        notes: [
          { id: 'n2', teamId: '__default__', title: '同事的私人笔记', content: '', folder: '个人', color: '#fff', isPinned: false, category: '', tags: [], linkedItemId: null, linkedItemType: null, createdBy: 'm2', updatedBy: 'm2', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
        ],
      });
      const { result } = renderHook(() => useNotes(undefined, { all: true }));
      expect(result.current.notes.length).toBe(1);
    });
  });

  describe('noteVisibleTo 纯函数', () => {
    it('工作=共享；私人=仅本人；未登录=仅共享', () => {
      const work = { folder: '工作', createdBy: 'm2' } as Note;
      const priv = { folder: '个人', createdBy: 'm2' } as Note;
      expect(noteVisibleTo(work, 'm1')).toBe(true);
      expect(noteVisibleTo(work, undefined)).toBe(true);
      expect(noteVisibleTo(priv, 'm2')).toBe(true);
      expect(noteVisibleTo(priv, 'm1')).toBe(false);
      expect(noteVisibleTo(priv, undefined)).toBe(false);
    });
  });

  describe('useScheduleEvents', () => {
    it('filters events by memberId', () => {
      setMockState({
        scheduleEvents: [
          { id: 'se1', teamId: '__default__', title: '会议1', description: '', startDate: '2024-01-01T09:00:00Z', endDate: '2024-01-01T10:00:00Z', allDay: false, color: '#000', linkedItemId: null, linkedItemType: null, memberId: 'm1', repeatCycle: 'none' as const, createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
          { id: 'se2', teamId: '__default__', title: '会议2', description: '', startDate: '2024-01-02T09:00:00Z', endDate: '2024-01-02T10:00:00Z', allDay: false, color: '#000', linkedItemId: null, linkedItemType: null, memberId: 'm2', repeatCycle: 'none' as const, createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
        ],
      });
      const { result } = renderHook(() => useScheduleEvents('m1'));
      expect(result.current.events.length).toBe(1);
      expect(result.current.events[0].id).toBe('se1');
    });

    it('returns all events when no memberId', () => {
      setMockState({
        scheduleEvents: [
          { id: 'se1', teamId: '__default__', title: '会议1', description: '', startDate: '2024-01-01T09:00:00Z', endDate: '2024-01-01T10:00:00Z', allDay: false, color: '#000', linkedItemId: null, linkedItemType: null, memberId: 'm1', repeatCycle: 'none' as const, createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
          { id: 'se2', teamId: '__default__', title: '会议2', description: '', startDate: '2024-01-02T09:00:00Z', endDate: '2024-01-02T10:00:00Z', allDay: false, color: '#000', linkedItemId: null, linkedItemType: null, memberId: 'm2', repeatCycle: 'none' as const, createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
        ],
      });
      const { result } = renderHook(() => useScheduleEvents());
      expect(result.current.events.length).toBe(2);
    });
  });

  describe('useKnowledge', () => {
    it('returns knowledge list', () => {
      setMockState({
        knowledge: [{ id: 'k1', teamId: '__default__', title: '知识1', content: '内容', tags: [], memberId: 'm1', relatedItems: [], createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' }],
      });
      const { result } = renderHook(() => useKnowledge());
      expect(result.current.knowledge.length).toBe(1);
    });

    it('defaults to empty array for undefined knowledge', () => {
      setMockState({ knowledge: undefined as any });
      const { result } = renderHook(() => useKnowledge());
      expect(result.current.knowledge).toEqual([]);
    });
  });

  describe('useTemplates', () => {
    it('filters templates by type', () => {
      setMockState({
        templates: [
          { id: 'tpl1', teamId: '__default__', title: '任务模板', description: '', type: 'task' as const, content: '', createdBy: 'm1', updatedBy: 'm1', isPublic: true, category: '', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
          { id: 'tpl2', teamId: '__default__', title: '目标模板', description: '', type: 'goal' as const, content: '', createdBy: 'm1', updatedBy: 'm1', isPublic: true, category: '', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
        ],
      });
      const { result } = renderHook(() => useTemplates());
      expect(result.current.getTemplatesByType('task').length).toBe(1);
      expect(result.current.getTemplatesByType('goal').length).toBe(1);
    });
  });

  describe('useGoalTree', () => {
    it('builds a tree from flat goals with parentId', () => {
      setMockState({
        goals: [
          makeGoal({ id: 'g1', parentId: null }),
          makeGoal({ id: 'g2', parentId: 'g1' }),
          makeGoal({ id: 'g3', parentId: 'g1' }),
        ],
      });
      const { result } = renderHook(() => useGoalTree());
      expect(result.current.length).toBe(1); // root goal
      expect(result.current[0].children.length).toBe(2);
    });

    it('handles empty goals', () => {
      const { result } = renderHook(() => useGoalTree());
      expect(result.current).toEqual([]);
    });

    it('handles circular parent references (infinite loop protection)', () => {
      setMockState({
        goals: [
          makeGoal({ id: 'g1', parentId: 'g2' }),
          makeGoal({ id: 'g2', parentId: 'g1' }),
        ],
      });
      // Should not hang — the visited set prevents infinite recursion
      const { result } = renderHook(() => useGoalTree());
      // Both are roots since g1's parent (g2) is not null and vice versa
      // Actually g1 has parentId='g2' and g2 has parentId='g1' — neither has null parentId
      // So they won't appear at root level — they are filtered out
      expect(result.current.length).toBe(0);
    });
  });

  describe('useBackupExport', () => {
    it('returns a BackupData with version 3.0', () => {
      const { result } = renderHook(() => useBackupExport());
      expect(result.current.version).toBe('3.0');
    });

    it('defaults null arrays to empty arrays', () => {
      setMockState({
        knowledge: undefined as any,
        reviews: undefined as any,
        comments: undefined as any,
        bookmarks: undefined as any,
        savedViews: undefined as any,
        statusFlowRules: undefined as any,
        automationRules: undefined as any,
        sprints: undefined as any,
        batchOperations: undefined as any,
        teams: undefined as any,
        teamMembers: undefined as any,
        subscriptions: undefined as any,
        approvalAudits: undefined as any,
      });
      const { result } = renderHook(() => useBackupExport());
      expect(result.current.knowledge).toEqual([]);
      expect(result.current.teams).toEqual([]);
    });
  });

  describe('useDashboardStats', () => {
    it('counts active goals and projects', () => {
      setMockState({
        members: [makeMember({ id: 'm1' })],
        currentUser: makeMember({ id: 'm1' }),
        goals: [
          makeGoal({ id: 'g1', status: 'in_progress' }),
          makeGoal({ id: 'g2', status: 'done' }),
        ],
        projects: [
          makeProject({ id: 'p1', status: 'in_progress' }),
        ],
        tasks: [],
        notifications: [],
      });
      const { result } = renderHook(() => useDashboardStats());
      expect(result.current.activeGoals).toBe(1);
      expect(result.current.activeProjects).toBe(1);
    });

    it('counts my tasks (leaderId = currentUser.id, not done)', () => {
      setMockState({
        members: [makeMember({ id: 'm1' })],
        currentUser: makeMember({ id: 'm1' }),
        tasks: [
          makeTask({ id: 't1', leaderId: 'm1', status: 'todo' }),
          makeTask({ id: 't2', leaderId: 'm1', status: 'done' }),
          makeTask({ id: 't3', leaderId: 'other', status: 'todo' }),
        ],
        goals: [],
        projects: [],
        notifications: [],
      });
      const { result } = renderHook(() => useDashboardStats());
      expect(result.current.myTasks).toBe(1); // t1 only
    });

    it('counts unread notifications', () => {
      setMockState({
        notifications: [
          { id: 'n1', type: 'reminder' as const, title: '', message: '', relatedId: '', relatedType: 'task' as const, memberId: 'm1', read: false, createdAt: '2024-01-01T00:00:00Z' },
          { id: 'n2', type: 'reminder' as const, title: '', message: '', relatedId: '', relatedType: 'task' as const, memberId: 'm1', read: true, createdAt: '2024-01-01T00:00:00Z' },
        ],
        members: [makeMember({ id: 'm1' })],
        currentUser: makeMember({ id: 'm1' }),
        goals: [],
        projects: [],
        tasks: [],
      });
      const { result } = renderHook(() => useDashboardStats());
      expect(result.current.unreadNotifications).toBe(1);
    });
  });
});
