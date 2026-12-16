/**
 * 事项模板（整组模板）的测试：入口与开关、存为模板窗口、从模板创建窗口、撤销，
 * 以及状态仓库里新增的删除动作和「按指定编号创建」。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AppState, Goal, Project, Task, Template } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { writeBundle } from '@/lib/bundleTemplate';
import { bundleTemplates, singleTemplates, canManageBundle } from '@/lib/bundleTemplateStore';

const mocks = vi.hoisted(() => ({ dispatch: vi.fn(), state: {} as AppState }));
vi.mock('@/store/useStore', () => ({ useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }) }));
vi.mock('@/store/supabase', () => ({ supabaseInsert: vi.fn(), supabaseUpdate: vi.fn(), supabaseDelete: vi.fn(), supabaseUpsert: vi.fn(), logActivity: vi.fn() }));

const ADMIN = { id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '张', status: 'active', joinDate: '2026-01-01', permissions: [], teamId: 't1' };
const LI = { ...ADMIN, id: 'li', name: '李聪', avatar: '李', role: 'member' };
const SUN = { ...ADMIN, id: 'sun', name: '孙静', avatar: '孙', role: 'member' };

function setState(currentUser = ADMIN) {
  const goal = { id: 'g1', title: '提升来料合格率', description: '目标说明', type: 'okr', status: 'in_progress', priority: 'high', parentId: null, level: 0, category: '质量', appType: 'personal', startDate: '2027-01-01', endDate: '2027-03-31', leaderId: 'li', supporterIds: [], tags: ['质量'], keyResults: [], selectedKRIds: [], attachments: [], trackingRecords: [], repeatCycle: 'none', discussionThreadId: null, summary: '', teamId: 't1', createdAt: '', updatedAt: '', progress: 0 } as Goal;
  const project = { id: 'p1', title: '来料检验专项', description: '', goalId: 'g1', parentId: null, status: 'todo', priority: 'medium', startDate: '2027-01-01', endDate: '2027-02-01', leaderId: 'li', supporterIds: [], tags: [], category: '', appType: 'personal', attachments: [], trackingRecords: [], repeatCycle: 'none', taskCount: 2, discussionThreadId: null, summary: '', teamId: 't1', createdAt: '', updatedAt: '', progress: 0 } as Project;
  const task = (id: string, extra: Partial<Task> = {}) => ({ id, title: `任务${id}`, description: '', projectId: 'p1', goalId: 'g1', parentId: null, status: 'todo', priority: 'medium', leaderId: 'li', supporterIds: [], tags: [], category: '', appType: 'personal', startDate: '2027-01-05', dueDate: '2027-01-12', reminderDate: null, completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null, teamId: 't1', discussionThreadId: null, summary: '', createdAt: '', updatedAt: '', ...extra } as Task);
  mocks.state = ensureAppStateDefaults({ members: [ADMIN, LI, SUN], currentUser, currentTeamId: 't1', goals: [goal], projects: [project], tasks: [task('t1'), task('t2', { blockedBy: ['t1'] })], templates: [] } as Partial<AppState> & { members: typeof ADMIN[] });
}

/** 一份现成的整组模板（1 个目标、1 个项目、2 项任务） */
function bundleTemplate(createdBy = 'boss'): Template {
  const data = { v: 1, bundle: true as const, rootKeys: ['g1'], items: [
    { key: 'g1', kind: 'goal' as const, root: true, title: '提高客户满意度', description: '', priority: 'medium' as const, category: '', tags: [], startOffset: 0, endOffset: 30, reminderOffset: null, parentGoalKey: null, goalKey: null, projectKey: null, parentTaskKey: null, goalType: 'okr' as const, keyResults: [], repeatCycle: 'none', checklist: [] },
    { key: 'p1', kind: 'project' as const, root: false, title: '客户回访', description: '', priority: 'medium' as const, category: '', tags: [], startOffset: 0, endOffset: 20, reminderOffset: null, parentGoalKey: null, goalKey: 'g1', projectKey: null, parentTaskKey: null, goalType: null, keyResults: [], repeatCycle: 'none', checklist: [] },
    { key: 't1', kind: 'task' as const, root: false, title: '整理客户名单', description: '', priority: 'medium' as const, category: '', tags: [], startOffset: 1, endOffset: 3, reminderOffset: null, parentGoalKey: null, goalKey: 'g1', projectKey: 'p1', parentTaskKey: null, goalType: null, keyResults: [], repeatCycle: 'none', checklist: [] },
    { key: 't2', kind: 'task' as const, root: false, title: '安排回访', description: '', priority: 'medium' as const, category: '', tags: [], startOffset: 3, endOffset: 7, reminderOffset: null, parentGoalKey: null, goalKey: 'g1', projectKey: 'p1', parentTaskKey: null, goalType: null, keyResults: [], repeatCycle: 'none', checklist: [] },
  ], blockedBy: [['t2', 't1'] as [string, string]] };
  return { id: 'tpl-b1', teamId: 't1', title: '客户满意度专项', description: '', type: 'goal', content: writeBundle(data), createdBy, updatedBy: createdBy, isPublic: true, category: '', createdAt: '', updatedAt: '' };
}

beforeEach(() => {
  cleanup();
  mocks.dispatch.mockReset();
  localStorage.clear();
  setMaster(true);
  for (const k of ['itemTpl', 'focus', 'batch', 'login'] as const) setFeature(k, true);
  setState();
});

describe('开关', () => {
  it('「事项模板」开关关闭时：不列出整组模板，也不显示「存为模板」入口；原来的单条模板不受影响', async () => {
    mocks.state = { ...mocks.state, templates: [bundleTemplate(), { ...bundleTemplate('boss'), id: 'tpl-single', content: JSON.stringify({ title: '周报' }), type: 'task', title: '周报' }] };
    setFeature('itemTpl', false);
    expect(bundleTemplates(mocks.state.templates)).toEqual([]);
    expect(singleTemplates(mocks.state.templates).map(t => t.id)).toEqual(['tpl-single']);
    const { SaveAsTemplateButton } = await import('./BundleEntry');
    render(<SaveAsTemplateButton roots={[{ kind: 'goal', id: 'g1' }]} />);
    expect(screen.queryByTestId('save-as-template')).toBeNull();
  });
  it('总开关关闭时入口同样消失；开关打开时整组模板与单条模板分开列出', async () => {
    mocks.state = { ...mocks.state, templates: [bundleTemplate(), { ...bundleTemplate('boss'), id: 'tpl-single', content: '{}', type: 'task', title: '周报' }] };
    const { SaveAsTemplateButton } = await import('./BundleEntry');
    setMaster(false);
    const view = render(<SaveAsTemplateButton roots={[{ kind: 'goal', id: 'g1' }]} />);
    expect(screen.queryByTestId('save-as-template')).toBeNull();
    setMaster(true);
    view.rerender(<SaveAsTemplateButton roots={[{ kind: 'goal', id: 'g1' }]} />);
    expect(screen.getByTestId('save-as-template')).toBeTruthy();
    expect(bundleTemplates(mocks.state.templates).map(t => t.id)).toEqual(['tpl-b1']);
    expect(singleTemplates(mocks.state.templates).map(t => t.id)).toEqual(['tpl-single']);
  });
});

describe('存为模板窗口', () => {
  it('打开后默认勾选下级；点「存为模板」保存为一条带整组标记的团队模板', async () => {
    const { SaveAsTemplateButton } = await import('./BundleEntry');
    render(<SaveAsTemplateButton roots={[{ kind: 'goal', id: 'g1' }]} />);
    fireEvent.click(screen.getByTestId('save-as-template'));
    const dialog = await screen.findByTestId('save-template');
    expect(dialog).toBeTruthy();
    expect(screen.getByTestId('save-template-title')).toHaveValue('提升来料合格率');
    expect(screen.getAllByTestId('save-template-row').filter(r => r.getAttribute('data-checked') === '1')).toHaveLength(4);
    expect(screen.getByTestId('save-template-count').textContent).toContain('1 个目标');
    fireEvent.change(screen.getByTestId('save-template-title'), { target: { value: '来料质量专项' } });
    fireEvent.click(screen.getByTestId('save-template-submit'));
    const call = mocks.dispatch.mock.calls.find(c => c[0].type === 'ADD_TEMPLATE');
    expect(call).toBeTruthy();
    if (!call) return;
    const data = JSON.parse(call[0].payload.content);
    expect(data.bundle).toBe(true);
    expect(data.items.map((i: { title: string }) => i.title)).toEqual(['提升来料合格率', '来料检验专项', '任务t1', '任务t2']);
    expect(call[0].payload).toMatchObject({ title: '来料质量专项', type: 'goal', createdBy: 'boss' });
    await waitFor(() => expect(screen.queryByTestId('save-template')).toBeNull());
  });
  it('传入自定义样式时仍然保证 36 像素的可点高度', async () => {
    const { SaveAsTemplateButton } = await import('./BundleEntry');
    render(<SaveAsTemplateButton roots={[{ kind: 'goal', id: 'g1' }]} className="w-full text-left px-3" />);
    expect(screen.getByTestId('save-as-template').className).toContain('min-h-[36px]');
  });
  it('窗口里的按键不会触发页面上的全局快捷键', async () => {
    const { SaveAsTemplateButton } = await import('./BundleEntry');
    const onKey = vi.fn();
    window.addEventListener('keydown', onKey);
    try {
      render(<SaveAsTemplateButton roots={[{ kind: 'goal', id: 'g1' }]} />);
      fireEvent.click(screen.getByTestId('save-as-template'));
      await screen.findByTestId('save-template');
      fireEvent.keyDown(screen.getByTestId('save-template-title'), { key: 'b' });
      expect(onKey).not.toHaveBeenCalled();
    } finally { window.removeEventListener('keydown', onKey); }
  });
  it('按 Esc 可以关闭窗口', async () => {
    const { SaveAsTemplateButton } = await import('./BundleEntry');
    render(<SaveAsTemplateButton roots={[{ kind: 'goal', id: 'g1' }]} />);
    fireEvent.click(screen.getByTestId('save-as-template'));
    await screen.findByTestId('save-template');
    const input = screen.getByTestId('save-template-title');
    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('save-template')).toBeNull());
  });
  it('批量工具栏：页面提供了回调时显示「存为模板」，没有提供时不显示', async () => {
    const { BatchToolbar } = await import('@/components/batch/BatchToolbar');
    const props = { kind: 'goal' as const, selected: [{ id: 'g1', title: '目标一' }] as never[], slice: mocks.state, members: [], canEdit: true, canDelete: true, undo: null, notice: '', onRun: () => {}, onUndo: () => {}, onClear: () => {}, onNotice: () => {} };
    const view = render(<BatchToolbar {...props} onSaveAsTemplate={() => {}} />);
    expect(screen.getByTestId('batch-op-save-template')).toBeTruthy();
    view.rerender(<BatchToolbar {...props} />);
    expect(screen.queryByTestId('batch-op-save-template')).toBeNull();
  });
  it('窗口打开后上层重新渲染（例如同事的修改同步过来），输入框的光标不会被抢走', async () => {
    const { SaveAsTemplateButton } = await import('./BundleEntry');
    const view = render(<SaveAsTemplateButton roots={[{ kind: 'goal', id: 'g1' }]} />);
    fireEvent.click(screen.getByTestId('save-as-template'));
    await screen.findByTestId('save-template');
    const input = screen.getByTestId('save-template-title') as HTMLInputElement;
    input.focus();
    view.rerender(<SaveAsTemplateButton roots={[{ kind: 'goal', id: 'g1' }]} />);
    expect(document.activeElement).toBe(input);
  });
  it('普通成员只能保存自己有权限查看的事项：别人负责的事项不列出并提示', async () => {
    setState(LI);
    mocks.state.tasks.push({ ...mocks.state.tasks[0], id: 't9', title: '别人的任务', leaderId: 'sun' } as Task);
    const { SaveAsTemplateButton } = await import('./BundleEntry');
    render(<SaveAsTemplateButton roots={[{ kind: 'project', id: 'p1' }]} />);
    fireEvent.click(screen.getByTestId('save-as-template'));
    await screen.findByTestId('save-template');
    expect(screen.queryByText('别人的任务')).toBeNull();
    expect(screen.getByTestId('save-template-hidden').textContent).toContain('另有 1 项无权限查看');
  });
});

describe('从整组模板创建', () => {
  it('确认后一次创建全部事项并恢复关联；创建后可以撤销', async () => {
    const { CreateFromBundleModal } = await import('./BundleEntry');
    const tpl = bundleTemplate();
    render(<CreateFromBundleModal templates={[tpl]} tpl={tpl} onClose={() => {}} />);
    await screen.findByTestId('bundle-create-confirm');
    expect(screen.getByTestId('bundle-create-count').textContent).toBe('将创建 1 个目标、1 个项目、2 项任务');
    fireEvent.change(screen.getByTestId('bundle-suffix'), { target: { value: '一季度' } });
    fireEvent.click(screen.getByTestId('bundle-create-submit'));
    const calls = mocks.dispatch.mock.calls;
    expect(calls.map(c => c[0].type)).toEqual(['ADD_GOAL', 'ADD_PROJECT', 'ADD_TASK', 'ADD_TASK']);
    const [g, p, t1, t2] = calls.map(c => c[0].payload);
    expect(g).toMatchObject({ title: '提高客户满意度 · 一季度', status: 'todo', leaderId: 'boss', startDate: expect.any(String) });
    expect(p.goalId).toBe(g.id);
    expect(t1).toMatchObject({ projectId: p.id, goalId: g.id, parentId: null, status: 'todo' });
    expect(t2.blockedBy).toEqual([t1.id]);
    expect(new Set([g.id, p.id, t1.id, t2.id]).size).toBe(4);
    expect(await screen.findByTestId('bundle-create-result-text')).toHaveTextContent('已创建 1 个目标、1 个项目、2 项任务');
    fireEvent.click(screen.getByTestId('bundle-create-undo'));
    expect(mocks.dispatch.mock.calls.slice(4).map(c => c[0].type)).toEqual(['DELETE_TASK', 'DELETE_TASK', 'DELETE_PROJECT', 'DELETE_GOAL']);
  });
  it('没有指定负责人时不能创建；只有任务的模板不出现在新建目标的窗口里', async () => {
    const { CreateFromBundleModal, useBundleCreate } = await import('./BundleEntry');
    const tpl = bundleTemplate();
    const Probe = () => { const b = useBundleCreate('goal', [tpl, { ...tpl, id: 'tpl-tasks', type: 'task', content: writeBundle({ v: 1, bundle: true, rootKeys: ['t1'], items: [{ key: 't1', kind: 'task', root: true, title: '只是一项任务', description: '', priority: 'medium', category: '', tags: [], startOffset: null, endOffset: null, reminderOffset: null, parentGoalKey: null, goalKey: null, projectKey: null, parentTaskKey: null, goalType: null, keyResults: [], repeatCycle: 'none', checklist: [] }], blockedBy: [] }) }]); return <span data-testid="probe">{b.bundles.map(t => t.id).join(',')}</span>; };
    render(<Probe />);
    expect(screen.getByTestId('probe').textContent).toBe('tpl-b1');
    render(<CreateFromBundleModal templates={[tpl]} tpl={tpl} onClose={() => {}} />);
    await screen.findByTestId('bundle-create-confirm');
    // 把负责人改为「请选择」：不能创建
    fireEvent.change(screen.getByTestId('bundle-leader'), { target: { value: '' } });
    expect((screen.getByTestId('bundle-create-submit') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId('bundle-create-submit'));
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });
});

describe('改名与删除的权限', () => {
  it('创建人本人和管理员可以改名、删除；其他成员只能使用', () => {
    const tpl = bundleTemplate('li');
    expect(canManageBundle(tpl, ADMIN)).toBe(true);
    expect(canManageBundle(tpl, LI)).toBe(true);
    expect(canManageBundle(tpl, SUN)).toBe(false);
    expect(canManageBundle(tpl, null)).toBe(false);
  });
});

describe('状态仓库', () => {
  it('删除整组模板：创建人和管理员生效，其他成员不生效', async () => {
    const { contentReducer } = await import('@/store/contentSlice');
    setState(LI);
    mocks.state.templates = [{ ...bundleTemplate('sun'), id: 'tpl-sun' }, { ...bundleTemplate('li'), id: 'tpl-mine' }];
    // 别人保存的模板：普通成员删除不生效，数据保持原样
    expect(contentReducer(mocks.state, { type: 'DELETE_BUNDLE_TEMPLATE', payload: 'tpl-sun' })).toBe(mocks.state);
    // 自己保存的模板：可以删除
    const afterMine = contentReducer(mocks.state, { type: 'DELETE_BUNDLE_TEMPLATE', payload: 'tpl-mine' });
    expect(afterMine?.templates.map(t => t.id)).toEqual(['tpl-sun']);
    // 管理员：可以删除任何人的
    setState(ADMIN);
    mocks.state.templates = [{ ...bundleTemplate('sun'), id: 'tpl-sun' }];
    const afterAdmin = contentReducer(mocks.state, { type: 'DELETE_BUNDLE_TEMPLATE', payload: 'tpl-sun' });
    expect(afterAdmin?.templates).toEqual([]);
  });
  it('新增目标、项目、任务时可以由调用方指定编号；不指定时照旧自动生成', async () => {
    const { goalReducer } = await import('@/store/goalSlice');
    const { taskReducer } = await import('@/store/taskSlice');
    const payload = { title: '新目标', description: '', type: 'okr' as const, status: 'todo' as const, priority: 'medium' as const, parentId: null, level: 0, category: '', appType: 'personal' as const, startDate: '2027-01-01', endDate: '2027-03-31', leaderId: 'boss', supporterIds: [], tags: [], keyResults: [], selectedKRIds: [], attachments: [], trackingRecords: [], repeatCycle: 'none' as const, discussionThreadId: null, summary: '', teamId: 't1' };
    const s1 = goalReducer(mocks.state, { type: 'ADD_GOAL', payload: { ...payload, id: 'g-fixed' } });
    expect(s1?.goals.at(-1)?.id).toBe('g-fixed');
    const s2 = goalReducer(mocks.state, { type: 'ADD_GOAL', payload });
    expect(typeof s2?.goals.at(-1)?.id).toBe('string');
    expect(s2?.goals.at(-1)?.id).not.toBe('g-fixed');
    const s3 = taskReducer(mocks.state, { type: 'ADD_TASK', payload: { title: '新任务', description: '', projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium', leaderId: 'boss', supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: null, reminderDate: null, completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null, teamId: 't1', discussionThreadId: null, summary: '', id: 't-fixed' } });
    expect(s3?.tasks.at(-1)?.id).toBe('t-fixed');
  });
});
