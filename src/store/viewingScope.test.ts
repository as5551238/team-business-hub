/**
 * 查看对象的状态容器规则：个人聚焦打开后，非管理员的查看对象始终是本人
 * （登录、刷新恢复、切换用户等所有会设置查看对象的操作都经过这里）
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock 外部模块（必须在 import reducer 之前）
vi.mock('@/store/supabase', () => ({
  supabaseInsert: vi.fn(),
  supabaseUpdate: vi.fn(),
  supabaseDelete: vi.fn(),
  supabaseUpsert: vi.fn(),
  logActivity: vi.fn(),
}));

vi.mock('@/lib/delayPrediction', () => ({
  learnFromCompletedTask: vi.fn(),
}));

vi.mock('@/supabase/client', () => ({
  isSupabaseConfigured: vi.fn(() => false),
}));

import { reducer } from './reducer';
import { ensureAppStateDefaults } from './types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import type { AppState, Member, MemberRole } from '@/types';

const member = (id: string, role: MemberRole): Member => ({
  id, name: id, nickname: '', wechatId: '', phone: '', email: '', role, department: '', avatar: id.charAt(0),
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
});

function makeState(currentUser: Member | null, viewingMemberId: string | null = null): AppState {
  return ensureAppStateDefaults({
    members: [member('boss', 'admin'), member('wang', 'manager'), member('li', 'member')], currentUser, viewingMemberId,
  } as Partial<AppState> & { members: Member[] });
}

beforeEach(() => { setMaster(true); setFeature('focus', true); });
afterEach(() => { setFeature('focus', true); });

describe('开关打开：非管理员的查看对象始终是本人', () => {
  it('不能切到「团队整体视图」，也不能改为查看别人', () => {
    const wang = member('wang', 'manager');
    expect(reducer(makeState(wang), { type: 'SET_VIEWING_MEMBER', payload: null }).viewingMemberId).toBe('wang');
    expect(reducer(makeState(wang), { type: 'SET_VIEWING_MEMBER', payload: 'boss' }).viewingMemberId).toBe('wang');
    expect(reducer(makeState(wang), { type: 'SET_VIEWING_MEMBER', payload: 'wang' }).viewingMemberId).toBe('wang');
  });

  it('员工和经理相同', () => {
    for (const who of ['member', 'leader', 'manager'] as MemberRole[]) {
      expect(reducer(makeState(member('li', who)), { type: 'SET_VIEWING_MEMBER', payload: null }).viewingMemberId).toBe('li');
    }
  });

  it('切换到非管理员账号时，查看对象跟着变成这位用户本人', () => {
    // 管理员正在查看另一位成员，此时切换到经理的账号
    const next = reducer(makeState(member('boss', 'admin'), 'li'), { type: 'SET_CURRENT_USER', payload: 'wang' });
    expect(next.currentUser?.id).toBe('wang');
    expect(next.viewingMemberId).toBe('wang');
  });

  it('刷新后恢复数据（MERGE_STATE / SET_STATE）时同样按规则校正', () => {
    const li = member('li', 'member');
    const merged = reducer(makeState(li), { type: 'MERGE_STATE', payload: { viewingMemberId: null } });
    expect(merged.viewingMemberId).toBe('li');
    const reset = reducer(makeState(li, 'boss'), { type: 'SET_STATE', payload: makeState(li, 'boss') });
    expect(reset.viewingMemberId).toBe('li');
  });

  it('退出登录（没有当前用户）时不处理查看对象', () => {
    const loggedIn = reducer(makeState(member('li', 'member')), { type: 'SET_VIEWING_MEMBER', payload: null });
    expect(loggedIn.viewingMemberId).toBe('li');
    const next = reducer(loggedIn, { type: 'SET_CURRENT_USER', payload: null });
    expect(next.currentUser).toBeNull();
    expect(next.viewingMemberId).toBe('li');
    // 没有登录用户时，查看对象保持原样，不做校正
    expect(reducer(next, { type: 'SET_VIEWING_MEMBER', payload: null }).viewingMemberId).toBeNull();
  });
});

describe('管理员不变', () => {
  it('可以在团队整体视图和任意成员之间切换', () => {
    const boss = member('boss', 'admin');
    expect(reducer(makeState(boss), { type: 'SET_VIEWING_MEMBER', payload: null }).viewingMemberId).toBeNull();
    expect(reducer(makeState(boss), { type: 'SET_VIEWING_MEMBER', payload: 'li' }).viewingMemberId).toBe('li');
    expect(reducer(makeState(boss, 'li'), { type: 'MERGE_STATE', payload: { viewingMemberId: null } }).viewingMemberId).toBeNull();
  });
});

describe('开关关闭：与原来完全一致', () => {
  it('非管理员也可以处在团队整体视图，或查看别人', () => {
    setFeature('focus', false);
    const wang = member('wang', 'manager');
    expect(reducer(makeState(wang), { type: 'SET_VIEWING_MEMBER', payload: null }).viewingMemberId).toBeNull();
    expect(reducer(makeState(wang), { type: 'SET_VIEWING_MEMBER', payload: 'boss' }).viewingMemberId).toBe('boss');
    expect(reducer(makeState(wang), { type: 'MERGE_STATE', payload: { viewingMemberId: null } }).viewingMemberId).toBeNull();
    expect(reducer(makeState(member('boss', 'admin'), 'li'), { type: 'SET_CURRENT_USER', payload: 'wang' }).viewingMemberId).toBe('li');
  });
});

describe('不改动传入的状态', () => {
  it('返回的是新的状态对象，原来的状态保持不变', () => {
    const before = makeState(member('wang', 'manager'));
    const snapshot = before.viewingMemberId;
    const next = reducer(before, { type: 'SET_VIEWING_MEMBER', payload: null });
    expect(next).not.toBe(before);
    expect(before.viewingMemberId).toBe(snapshot);
    expect(next.viewingMemberId).toBe('wang');
  });
});
