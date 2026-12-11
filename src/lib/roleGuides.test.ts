import { describe, it, expect } from 'vitest';
import { NAV_LAYOUT_LABELS } from './navLayout';
import { DEFAULT_GUIDE_ROLE, ROLE_GUIDES, guideForRole, guideRoleFor, type GuideRole, type RoleGuide } from './roleGuides';

const byRole = (role: GuideRole): RoleGuide => {
  const guide = ROLE_GUIDES.find(g => g.role === role);
  if (!guide) throw new Error(`缺少「${role}」的指南`);
  return guide;
};

describe('按角色的上手指南', () => {
  it('员工、经理、管理员各有一份', () => {
    expect(ROLE_GUIDES.map(g => [g.role, g.label])).toEqual([['member', '员工'], ['manager', '经理'], ['admin', '管理员']]);
    for (const g of ROLE_GUIDES) expect(g.summary.trim()).not.toBe('');
  });

  it('每个角色的指南都有 4 到 6 步，每一步都有内容', () => {
    for (const g of ROLE_GUIDES) {
      expect(g.steps.length).toBeGreaterThanOrEqual(4);
      expect(g.steps.length).toBeLessThanOrEqual(6);
      for (const step of g.steps) expect(step.trim()).not.toBe('');
    }
  });

  it('经理的指南与员工基本相同，另加「查看所负责项目的进展」', () => {
    const member = byRole('member');
    const manager = byRole('manager');
    for (const step of member.steps) expect(manager.steps).toContain(step);
    const extra = manager.steps.filter(step => !member.steps.includes(step));
    expect(extra).toHaveLength(1);
    expect(extra[0]).toContain('查看所负责项目的进展');
    expect(extra[0]).toContain('项目中心');
  });

  it('管理员的指南讲团队整体、团队节奏、风险和设置', () => {
    const text = byRole('admin').steps.join('\n');
    for (const key of ['团队整体', '业务现况', '风险智能', '管理中心', '新功能开关']) expect(text).toContain(key);
  });

  it('员工的指南讲今天先做什么、任务、质量和反馈，不出现只有管理员才能用的功能', () => {
    const text = byRole('member').steps.join('\n');
    for (const key of ['任务中心', '质量问题库', '新建记录', '提交反馈']) expect(text).toContain(key);
    for (const adminOnly of ['管理中心', '管理者视角', '团队整体']) expect(text).not.toContain(adminOnly);
  });

  it('指南里的布局名称与界面一致：提到新布局时写「新布局（试用）」，不再出现旧名称「优化布局」', () => {
    const text = ROLE_GUIDES.map(g => [g.summary, ...g.steps].join('\n')).join('\n');
    expect(text).not.toContain('优化布局');
    expect(text).toContain('新布局（试用）');
    // 两个名称都是界面上能找到的
    expect(NAV_LAYOUT_LABELS.optimized).toBe('新布局（试用）');
    expect(NAV_LAYOUT_LABELS.current).toBe('现有布局');
    expect(text).toContain(NAV_LAYOUT_LABELS.current);
  });

  it('按成员的角色选指南：员工、经理和负责人、管理员', () => {
    expect(guideRoleFor('member')).toBe('member');
    expect(guideRoleFor('manager')).toBe('manager');
    expect(guideRoleFor('leader')).toBe('manager');
    expect(guideRoleFor('admin')).toBe('admin');
    expect(guideRoleFor(undefined)).toBe(DEFAULT_GUIDE_ROLE);
    expect(guideRoleFor(null)).toBe(DEFAULT_GUIDE_ROLE);
    expect(guideRoleFor('unknown-role')).toBe(DEFAULT_GUIDE_ROLE);
    expect(DEFAULT_GUIDE_ROLE).toBe('member');
  });

  it('guideForRole 返回对应的指南，角色不认识时返回员工的', () => {
    expect(guideForRole('admin').role).toBe('admin');
    expect(guideForRole('manager').role).toBe('manager');
    expect(guideForRole('').role).toBe('member');
  });
});
