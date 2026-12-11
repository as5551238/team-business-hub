import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Note, Template } from '@/types';
import { TEMPLATE_RECORD_FOLDER, TEMPLATE_RECORD_TAG, buildTemplateRecordData } from '@/lib/templateRecord';
import { getModel } from '@/lib/templateLibrary';
import { draftWorkspace } from '@/lib/templateOps';
import { setThemeLayer } from '@/lib/themeLayers';

const mocks = vi.hoisted(() => ({
  dispatch: vi.fn(),
  state: {
    currentUser: null as { id: string; name: string; role: string } | null,
    members: [] as unknown[],
    goals: [] as { id: string; title: string; leaderId?: string; supporterIds?: string[]; deletedAt?: string | null }[],
    templates: [] as Template[],
    notes: [] as Note[],
  },
}));

vi.mock('@/store/useStore', () => ({ useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }) }));

import TemplatePane from './TemplatePane';
import { clearSessions } from './templateSession';

// 本人（u1）负责的目标。个人聚焦打开时，「关联目标」只列出本人负责或参与的目标
const GOAL = { id: 'g1', title: '供应商来料合格率提升到 99%', leaderId: 'u1', supporterIds: [] };
const OTHER_GOAL = { id: 'g9', title: '同事负责的目标', leaderId: 'u9', supporterIds: [] };

function login(id = 'u1') {
  mocks.state.currentUser = { id, name: id === 'u1' ? '张三' : '李四', role: 'member' };
}

function teamTemplate(id: string, type: Template['type'], content = ''): Template {
  return {
    id, teamId: '__default__', title: `团队模板 ${type}`, description: `这是${type}模板的说明`, type, content, createdBy: 'u9', updatedBy: 'u9',
    isPublic: true, category: '质量', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
  };
}

function recordNote(id: string, ownerId: string, modelId: string, extra: Partial<Note> = {}): Note {
  const model = getModel(modelId)!;
  const data = buildTemplateRecordData(model, draftWorkspace(model), GOAL, { isDraft: false, now: new Date('2026-12-09T01:00:00.000Z') });
  return {
    id, teamId: '__default__', title: `${model.name} · 分析记录 1`, content: JSON.stringify(data), folder: TEMPLATE_RECORD_FOLDER, color: '#ffffff',
    isPinned: false, category: '', tags: [TEMPLATE_RECORD_TAG], linkedItemId: GOAL.id, linkedItemType: 'goal', createdBy: ownerId, updatedBy: ownerId,
    createdAt: '2026-12-09T01:00:00.000Z', updatedAt: '2026-12-09T01:00:00.000Z', ...extra,
  };
}

const renderPane = () => render(<TemplatePane />);
const cards = (kind: 'model' | 'work') => Array.from(document.querySelectorAll(`[data-testid^="item-"][data-kind="${kind}"]`));
const treeNodes = () => Array.from(document.querySelectorAll<HTMLElement>('[data-testid^="tree-node-"]'));
const click = (testId: string) => fireEvent.click(screen.getByTestId(testId));
const openModel = (id: string) => { click(`item-${id}`); };
const openUse = () => click('dtab-use');
const confirmYes = () => vi.spyOn(window, 'confirm').mockReturnValue(true);
const confirmNo = () => vi.spyOn(window, 'confirm').mockReturnValue(false);

  beforeEach(() => { mocks.dispatch.mockReset(); clearSessions(); mocks.state.currentUser = null; mocks.state.notes = []; mocks.state.templates = []; mocks.state.goals = [GOAL, { id: 'g2', title: '已删除的目标', leaderId: 'u1', supporterIds: [], deletedAt: '2026-12-01T00:00:00.000Z' }]; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('模版库首页', () => {
  it('有标题说明和数量：17 个分析模型，工作模版的数量是内置的加上团队自己的', () => {
    renderPane();
    expect(screen.getByTestId('tpl-count-models').textContent).toBe('分析模型 17 个');
    expect(screen.getByTestId('tpl-count-works').textContent).toBe('工作模版 8 个');
    expect(cards('model')).toHaveLength(17);
    expect(cards('work')).toHaveLength(8);
    cleanup();

    mocks.state.templates = [teamTemplate('a', 'goal'), teamTemplate('b', 'task')];
    renderPane();
    expect(screen.getByTestId('tpl-count-works').textContent).toBe('工作模版 10 个');
    expect(cards('work')).toHaveLength(10);
  });

  it('五个阶段齐全，每个阶段都说明要回答的问题', () => {
    renderPane();
    for (const key of ['frame', 'decide', 'do', 'tell', 'review']) expect(screen.getByTestId(`stage-${key}`)).toBeTruthy();
    expect(screen.getByTestId('stage-frame').textContent).toContain('现在遇到了什么问题？原因在哪里？');
    expect(screen.getByTestId('stage-review').textContent).toContain('五、复盘推广');
    expect(screen.getByTestId('stage-all').textContent).toContain('25 个');
  });

  it('分析模型的卡片上标明类型和来源，不会与工作模版混淆', () => {
    renderPane();
    const seven = screen.getByTestId('item-seven');
    expect(seven.textContent).toContain('分析模型');
    expect(seven.textContent).toContain('麦肯锡开发或发表');
    expect(screen.getByTestId('item-tree').textContent).toContain('麦肯锡常用，非其原创');
    const okr = screen.getByTestId('item-tpl-okr-quarterly');
    expect(okr.textContent).toContain('工作模版');
    expect(okr.textContent).toContain('内置项目模板');
    expect(okr.textContent).not.toContain('分析模型');
  });

  it('第一个阶段还没有工作模版时，如实显示可以由团队创建', () => {
    renderPane();
    click('stage-frame');
    expect(cards('model')).toHaveLength(4);
    expect(screen.getByTestId('no-work').textContent).toBe('这个阶段还没有工作模版。可以由团队创建后出现在这里。');
  });

  it('「二、定下来」里同时有三层面增长和季度 OKR 管理', () => {
    renderPane();
    click('stage-decide');
    expect(cards('model').map(c => c.getAttribute('data-testid'))).toEqual(['item-horizon', 'item-matrix', 'item-nine']);
    expect(screen.getByTestId('item-tpl-okr-quarterly')).toBeTruthy();
    expect(screen.queryByTestId('no-work')).toBeNull();
  });

  it('按问题找：「变革为什么推不动」找到 7S 和变革影响模型；清除后恢复', () => {
    renderPane();
    click('q-q-org');
    expect(cards('model').map(c => c.getAttribute('data-testid'))).toEqual(['item-seven', 'item-influence']);
    expect(screen.queryByTestId('group-w')).toBeNull();
    click('q-clear');
    expect(cards('model')).toHaveLength(17);
    expect(screen.getByTestId('group-w')).toBeTruthy();
  });

  it('可以只看工作模版，也可以按领域筛选', () => {
    renderPane();
    fireEvent.change(screen.getByTestId('type-sel'), { target: { value: 'work' } });
    expect(cards('work')).toHaveLength(8);
    expect(screen.queryByTestId('group-m')).toBeNull();
    fireEvent.change(screen.getByTestId('cat-sel'), { target: { value: 'personal' } });
    expect(cards('work').map(c => c.getAttribute('data-testid'))).toEqual(['item-tpl-personal-growth']);
    fireEvent.change(screen.getByTestId('cat-sel'), { target: { value: 'team' } });
    expect(screen.getByTestId('no-work').textContent).toContain('团队还没有保存模板');
  });

  it('搜索：输入过程中不查找，点「搜索」或按回车才查找；点「清空」恢复全部', () => {
    renderPane();
    const search = screen.getByTestId('search');
    const firstCardBefore = cards('model')[0];
    fireEvent.change(search, { target: { value: '九' } });
    fireEvent.change(search, { target: { value: '九宫格' } });
    // 输入后列表没有变化（还是同一批卡片）
    expect(cards('model')).toHaveLength(17);
    expect(cards('model')[0]).toBe(firstCardBefore);
    click('search-btn');
    expect(cards('model').map(c => c.getAttribute('data-testid'))).toEqual(['item-nine']);
    click('search-clear');
    expect(cards('model')).toHaveLength(17);
    expect(screen.getByTestId('search')).toHaveProperty('value', '');
    // 按回车查找：7S
    fireEvent.change(screen.getByTestId('search'), { target: { value: '7S' } });
    fireEvent.keyDown(screen.getByTestId('search'), { key: 'Enter', code: 'Enter', keyCode: 13 });
    expect(cards('model').map(c => c.getAttribute('data-testid'))).toEqual(['item-seven']);
  });

  it('中文输入法选字时按的回车不会触发查找', () => {
    renderPane();
    const search = screen.getByTestId('search');
    fireEvent.compositionStart(search);
    fireEvent.change(search, { target: { value: '九' } });
    fireEvent.change(search, { target: { value: '九宫格' } });
    fireEvent.keyDown(search, { key: 'Enter', code: 'Enter', keyCode: 229, isComposing: true });
    expect(cards('model')).toHaveLength(17);
    fireEvent.compositionEnd(search);
    fireEvent.keyDown(search, { key: 'Enter', code: 'Enter', keyCode: 13 });
    expect(cards('model')).toHaveLength(1);
  });

  it('搜索「投诉」能按内容找到模型，并说明关键词出现在哪里', () => {
    renderPane();
    fireEvent.change(screen.getByTestId('search'), { target: { value: '投诉' } });
    click('search-btn');
    expect(cards('model').map(c => c.getAttribute('data-testid'))).toContain('item-mece');
    expect(screen.getByTestId('item-mece').textContent).toContain('关键词出现在：案例');
  });

  it('工作模版里包含模板市场的 8 个内置模板和团队自己的模板', () => {
    mocks.state.templates = [teamTemplate('a', 'goal'), teamTemplate('b', 'document')];
    renderPane();
    for (const id of ['tpl-okr-quarterly', 'tpl-product-launch', 'tpl-team-onboarding', 'tpl-course-project', 'tpl-personal-growth', 'tpl-startup-mvp', 'tpl-manufacturing-qc', 'tpl-finance-risk']) {
      expect(screen.getByTestId(`item-${id}`), id).toBeTruthy();
    }
    expect(screen.getByTestId('item-team:a').textContent).toContain('团队自定义');
    expect(screen.getByTestId('item-team:a').textContent).toContain('我的自定义模板');
  });
});

describe('详情：五个部分', () => {
  it('打开分析模型后看到五个部分，每个部分都能打开', () => {
    renderPane();
    openModel('seven');
    const tabs = Array.from(document.querySelectorAll('[data-testid="detail-tabs"] button')).map(b => b.textContent);
    expect(tabs).toEqual(['模型简介', '使用说明', '案例', '模型模版', '模型使用']);
    expect(screen.getByTestId('detail-body').textContent).toContain('从战略、结构、制度、风格、员工、技能、共同价值观七个方面');
    expect(screen.getByTestId('detail-body').textContent).toContain('来源：麦肯锡开发');
    click('dtab-steps');
    expect(screen.getByTestId('misuse').textContent).toContain('常见误用');
    expect(screen.getByTestId('detail-body').textContent).toContain('逐项给七个方面的现状打分');
    click('dtab-case');
    expect(screen.getByTestId('detail-body').textContent).toContain('示例中的人物和数字均为虚构');
    click('dtab-tpl');
    expect(screen.getByTestId('detail-body').textContent).toContain('七项逐项打分（一到五分）');
    click('dtab-use');
    expect(screen.getByTestId('score')).toBeTruthy();
  });

  it('工作模版也有五个部分，名称是：模版简介、使用说明、案例、模版内容、使用', () => {
    renderPane();
    click('item-tpl-okr-quarterly');
    const tabs = Array.from(document.querySelectorAll('[data-testid="detail-tabs"] button')).map(b => b.textContent);
    expect(tabs).toEqual(['模版简介', '使用说明', '案例', '模版内容', '使用']);
    click('dtab-tpl');
    expect(screen.getByTestId('has-goals').textContent).toBe('2');
    expect(screen.getByTestId('has-projects').textContent).toBe('2');
    expect(screen.getByTestId('has-tasks').textContent).toBe('20');
    expect(screen.getByTestId('content-note').textContent).toContain('一键部署会生成上面的 2 个目标和 2 个项目');
  });

  it('返回模版库后，原来的查找条件还在', () => {
    renderPane();
    click('stage-tell');
    openModel('pyramid');
    click('back');
    expect(cards('model').map(c => c.getAttribute('data-testid'))).toEqual(['item-pyramid', 'item-story']);
  });
});

describe('模型使用：关联目标', () => {
  const goalOptions = () => within(screen.getByTestId('goal-sel')).getAllByRole('option').map(o => o.textContent);

  it('「关联目标」只列出本人负责或参与的目标，不列别人的和已删除的', () => {
    login();
    mocks.state.goals = [GOAL, OTHER_GOAL, { ...OTHER_GOAL, id: 'g10', title: '本人参与的目标', supporterIds: ['u1'] }, { ...GOAL, id: 'g2', title: '已删除的目标', deletedAt: '2026-12-01T00:00:00.000Z' }];
    renderPane();
    openModel('seven');
    openUse();
    expect(goalOptions()).toEqual(['（不关联）', '供应商来料合格率提升到 99%', '本人参与的目标']);
  });

  it('管理员可以关联团队里的任何目标', () => {
    mocks.state.currentUser = { id: 'boss', name: '张明', role: 'admin' };
    mocks.state.goals = [GOAL, OTHER_GOAL];
    renderPane();
    openModel('seven');
    openUse();
    expect(goalOptions()).toEqual(['（不关联）', '供应商来料合格率提升到 99%', '同事负责的目标']);
  });
});

describe('模型使用：逐层添加分支', () => {
  it('可以添加分支、逐层继续拆分、把分支转成任务、删除分支', () => {
    login();
    renderPane();
    openModel('tree');
    openUse();
    expect(treeNodes()).toHaveLength(1);
    // 没有输入名称时不添加
    click('tree-add');
    expect(treeNodes()).toHaveLength(1);

    fireEvent.change(screen.getByTestId('tree-new'), { target: { value: '采购环节' } });
    click('tree-add');
    expect(treeNodes()).toHaveLength(2);
    const first = treeNodes()[1];
    expect(within(first).getByLabelText('分支名称')).toHaveProperty('value', '采购环节');

    // 新分支自动成为选中的分支，再添加的分支在它下面
    fireEvent.change(screen.getByTestId('tree-new'), { target: { value: '供应商延期' } });
    fireEvent.keyDown(screen.getByTestId('tree-new'), { key: 'Enter', code: 'Enter', keyCode: 13 });
    expect(treeNodes()).toHaveLength(3);
    // 新分支在「采购环节」下面，是第二层
    expect(treeNodes()[2]).toHaveStyle({ marginLeft: '28px' });

    fireEvent.click(within(treeNodes()[2]).getByRole('button', { name: '转成任务' }));
    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
    expect(mocks.dispatch.mock.calls[0][0]).toMatchObject({
      type: 'ADD_TASK', payload: { title: '供应商延期', goalId: null, leaderId: 'u1', description: expect.stringContaining('逻辑树') },
    });
    expect(within(treeNodes()[2]).getByRole('button', { name: '已转成任务' })).toHaveProperty('disabled', true);
    expect(screen.getByTestId('tree-hint').textContent).toContain('已把 1 个分支转成任务');

    fireEvent.click(within(treeNodes()[1]).getByRole('button', { name: '删除分支：采购环节' }));
    expect(treeNodes()).toHaveLength(1);
  });

  it('树根可以改成自己的问题；关联了目标后，转成的任务挂在这个目标下', () => {
    login();
    renderPane();
    openModel('mece');
    openUse();
    fireEvent.change(screen.getByTestId('tree-root'), { target: { value: '客户投诉增多' } });
    fireEvent.change(screen.getByTestId('goal-sel'), { target: { value: 'g1' } });
    fireEvent.change(screen.getByTestId('tree-new'), { target: { value: '来料问题' } });
    click('tree-add');
    fireEvent.click(screen.getAllByRole('button', { name: '转成任务' })[0]);
    expect(mocks.dispatch.mock.calls[0][0].payload).toMatchObject({ title: '来料问题', goalId: 'g1' });
  });
});

describe('模型使用：生成草稿与保存', () => {
  it('生成草稿后内容被填上，并明确标注需要确认或修改后再保存', () => {
    renderPane();
    openModel('tree');
    openUse();
    click('draft');
    expect(treeNodes()).toHaveLength(7);
    expect(screen.getByTestId('draft-note').textContent).toContain('当前内容是草稿，需要你确认或修改后再保存');
    // 修改后提示跟着变化
    fireEvent.change(within(treeNodes()[1]).getByLabelText('分支名称'), { target: { value: '来料问题（已核对）' } });
    expect(screen.getByTestId('draft-note').textContent).toContain('来自草稿');
  });

  it('生成草稿会替换已经填写的内容，需要先确认', () => {
    renderPane();
    openModel('scqa');
    openUse();
    fireEvent.change(screen.getByTestId('f-s'), { target: { value: '我自己写的情境' } });
    confirmNo();
    click('draft');
    expect(screen.getByTestId('f-s')).toHaveProperty('value', '我自己写的情境');
    confirmYes();
    click('draft');
    expect(screen.getByTestId('f-s')).toHaveProperty('value', '客户每年审核两次，来料批次比上年增加两成。');
  });

  it('还没有填写内容时不能保存，并提示先填写或生成草稿', () => {
    login();
    renderPane();
    openModel('seven');
    openUse();
    click('save');
    expect(mocks.dispatch).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('还没有填写内容');
  });

  it('没有登录时不能保存', () => {
    renderPane();
    openModel('tests');
    openUse();
    click('draft');
    click('save');
    expect(mocks.dispatch).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('请先登录');
  });

  it('保存后成为一条笔记：放在「分析记录」文件夹，带标记，内容是 JSON，并关联到目标', () => {
    login();
    renderPane();
    openModel('seven');
    openUse();
    click('draft');
    fireEvent.click(screen.getByTestId('score-style-1'));
    fireEvent.change(screen.getByTestId('goal-sel'), { target: { value: 'g1' } });
    click('save');
    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
    const action = mocks.dispatch.mock.calls[0][0];
    expect(action.type).toBe('ADD_NOTE');
    expect(action.payload).toMatchObject({
      title: '麦肯锡 7S · 分析记录 1', folder: '分析记录', tags: ['tpl-record'], linkedItemId: 'g1', linkedItemType: 'goal', createdBy: 'u1',
    });
    const data = JSON.parse(action.payload.content);
    expect(data).toMatchObject({ kind: 'tpl-record', modelId: 'seven', goalId: 'g1', goalTitle: GOAL.title, isDraft: false });
    expect(data.workspace.scores).toMatchObject({ strategy: 4, style: 1 });
    expect(data.summary).toContain('风格 1 分');
    expect(screen.getByTestId('saved-ok').textContent).toContain('已保存为分析记录');
    expect(screen.getByTestId('saved-ok').textContent).toContain('并已关联到目标「供应商来料合格率提升到 99%」');
  });

  it('可以不关联目标；没有改动过的草稿保存前会先确认', () => {
    login();
    renderPane();
    openModel('tests');
    openUse();
    click('draft');
    confirmNo();
    click('save');
    expect(mocks.dispatch).not.toHaveBeenCalled();
    confirmYes();
    click('save');
    const action = mocks.dispatch.mock.calls[0][0];
    expect(action.payload).toMatchObject({ linkedItemId: null, linkedItemType: null });
    expect(JSON.parse(action.payload.content)).toMatchObject({ goalId: null, isDraft: true });
    expect(screen.getByTestId('saved-ok').textContent).not.toContain('关联');
  });

  it('同一次填写再次保存时更新原来那条记录，不另存一条', () => {
    login();
    confirmYes();
    renderPane();
    openModel('scqa');
    openUse();
    click('draft');
    click('save');
    const first = mocks.dispatch.mock.calls[0][0];
    // 模拟数据已经写进去
    mocks.state.notes.push({ ...first.payload, id: 'note_1', teamId: '__default__', createdAt: '', updatedAt: '' } as Note);
    fireEvent.change(screen.getByTestId('f-a'), { target: { value: '修改后的答案' } });
    click('save');
    const second = mocks.dispatch.mock.calls[1][0];
    expect(second.type).toBe('UPDATE_NOTE');
    expect(second.payload.id).toBe('note_1');
    expect(JSON.parse(second.payload.updates.content).workspace.values.a).toBe('修改后的答案');
  });

  it('清空重填会去掉这次填写的内容', () => {
    renderPane();
    openModel('scqa');
    openUse();
    click('draft');
    confirmYes();
    click('reset');
    expect(screen.getByTestId('f-s')).toHaveProperty('value', '');
    expect(screen.queryByTestId('draft-note')).toBeNull();
  });

  it('回到模版库再打开同一个模型，刚才填写的内容还在', () => {
    renderPane();
    openModel('scqa');
    openUse();
    fireEvent.change(screen.getByTestId('f-s'), { target: { value: '保留的情境' } });
    click('back');
    openModel('scqa');
    click('dtab-use');
    expect(screen.getByTestId('f-s')).toHaveProperty('value', '保留的情境');
  });
});

describe('模型使用：另外几种操作界面', () => {
  it('7S：打分后显示条形和最弱的一项', () => {
    renderPane();
    openModel('seven');
    openUse();
    expect(screen.getByTestId('weakest').textContent).toContain('还没有打分');
    click('draft');
    expect(screen.getByTestId('weakest').textContent).toContain('最弱的一项（有并列）：风格、技能（各 2 分）');
    fireEvent.click(screen.getByTestId('score-style-1'));
    expect(screen.getByTestId('weakest').textContent).toBe('最弱的一项：风格（1 分）');
    expect(screen.getByTestId('scorev-style').textContent).toBe('1');
    expect(screen.getAllByRole('radio', { name: '3' })[0].getAttribute('aria-checked')).toBe('false');
  });

  it('影响—难度矩阵：先选中事项，再点击格子放进去；可以添加事项', () => {
    renderPane();
    openModel('matrix');
    openUse();
    click('draft');
    expect(screen.getByTestId('zone-1-1').textContent).not.toContain('高风险物料加严检验');
    click('zitem-i1');
    click('zone-1-1');
    expect(screen.getByTestId('zone-1-1').textContent).toContain('高风险物料加严检验');
    expect(screen.getByTestId('zitem-i1').textContent).toContain('已放入：难度小 · 影响大');
    fireEvent.change(screen.getByTestId('zone-new'), { target: { value: '新的改进事项' } });
    click('zone-add');
    expect(document.querySelectorAll('[data-testid^="zitem-"]')).toHaveLength(4);
  });

  it('GE-麦肯锡九宫格是 3×3 共九个格子', () => {
    renderPane();
    openModel('nine');
    openUse();
    expect(Array.from(document.querySelectorAll('[data-testid]')).filter(el => /^zone-\d-\d$/.test(el.getAttribute('data-testid') ?? ''))).toHaveLength(9);
  });

  it('80/20 分析：逐行录入并自动计算累计占比，前三类接近八成以上', () => {
    renderPane();
    openModel('pareto');
    openUse();
    click('draft');
    expect(screen.getByTestId('run-0').textContent).toContain('累计 41%');
    expect(screen.getByTestId('run-2').textContent).toContain('累计 85%');
    expect(screen.getByTestId('pareto-summary').textContent).toContain('前 3 类累计占 85%');
    click('list-add');
    fireEvent.change(screen.getAllByLabelText('原因类别')[5], { target: { value: '标识错误' } });
    fireEvent.change(screen.getAllByLabelText('数量（起）')[5], { target: { value: '十' } });
    expect(screen.getByTestId('run-5').textContent).toContain('数字填写得不正确');
  });

  it('指标桥：自动计算累计值和期末值，并与填写的期末值核对', () => {
    renderPane();
    openModel('bridge');
    openUse();
    click('draft');
    expect(screen.getByTestId('run-2').textContent).toContain('累计 26');
    expect(screen.getByTestId('bridge-computed').textContent).toBe('26');
    expect(screen.getByTestId('bridge-check').textContent).toContain('与实际期末值一致');
    fireEvent.change(screen.getByTestId('list-stated'), { target: { value: '28' } });
    expect(screen.getByTestId('bridge-check').textContent).toContain('相差 2');
  });

  it('战略十测：逐条自检并统计回答「是」的条数', () => {
    renderPane();
    openModel('tests');
    openUse();
    expect(screen.getByTestId('yes-count').textContent).toBe('回答「是」：0 / 10 条');
    click('draft');
    expect(screen.getByTestId('yes-count').textContent).toBe('回答「是」：2 / 10 条');
    fireEvent.click(screen.getByTestId('chk-t2'));
    expect(screen.getByTestId('yes-count').textContent).toBe('回答「是」：3 / 10 条');
  });

  it('分栏填写：在某一栏输入后按回车添加，可以删除', () => {
    renderPane();
    openModel('horizon');
    openUse();
    const input = screen.getByTestId('col-new-h3');
    fireEvent.change(input, { target: { value: '探索用生产数据提前预警' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', keyCode: 13 });
    expect(screen.getByTestId('col-h3').textContent).toContain('探索用生产数据提前预警');
    expect(input).toHaveProperty('value', '');
    fireEvent.click(within(screen.getByTestId('col-h3')).getByRole('button', { name: '删除：探索用生产数据提前预警' }));
    expect(screen.getByTestId('col-h3').textContent).not.toContain('探索用生产数据提前预警');
  });
});

describe('工作模版的使用', () => {
  it('一键部署：确认后按模板创建目标和项目，与模板市场的结果相同', () => {
    login();
    renderPane();
    click('item-tpl-okr-quarterly');
    openUse();
    expect(screen.getByTestId('deploy-note').textContent).toContain('目标 2 个、项目 2 个');
    confirmNo();
    click('deploy');
    expect(mocks.dispatch).not.toHaveBeenCalled();
    confirmYes();
    click('deploy');
    expect(mocks.dispatch.mock.calls.map(c => c[0].type)).toEqual(['ADD_GOAL', 'ADD_GOAL', 'ADD_PROJECT', 'ADD_PROJECT']);
    expect(mocks.dispatch.mock.calls[0][0].payload.title).toBe('Q3 产品增长目标');
    expect(mocks.dispatch.mock.calls[3][0].payload.title).toBe('架构优化');
    expect(screen.getByTestId('deploy-result').textContent).toContain('已部署：生成 目标 2 个、项目 2 个');
  });

  it('一键部署后，生成的目标和项目的负责人是本人：部署的人自己能看到部署的结果', () => {
    login();
    renderPane();
    click('item-tpl-okr-quarterly');
    openUse();
    // 部署前的说明与实际一致
    expect(screen.getByTestId('deploy-note').textContent).toContain('负责人都是你');
    confirmYes();
    click('deploy');
    const actions = mocks.dispatch.mock.calls.map(c => c[0]);
    expect(actions.map(a => a.type)).toEqual(['ADD_GOAL', 'ADD_GOAL', 'ADD_PROJECT', 'ADD_PROJECT']);
    for (const action of actions) expect(action.payload.leaderId).toBe('u1');
    expect(screen.getByTestId('deploy-result').textContent).toContain('负责人是你');
  });

  it('没有登录时不能部署', () => {
    renderPane();
    click('item-tpl-manufacturing-qc');
    openUse();
    confirmYes();
    click('deploy');
    expect(mocks.dispatch).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('请先登录');
  });

  it('团队的任务模板：从模板创建后直接生成一项任务', () => {
    login();
    mocks.state.templates = [teamTemplate('t-task', 'task', JSON.stringify({ title: '填写 8D 报告', description: 'D1 到 D8', priority: 'high' }))];
    renderPane();
    expect(screen.getByTestId('item-team:t-task').textContent).toContain('任务');
    click('item-team:t-task');
    openUse();
    click('deploy');
    expect(mocks.dispatch.mock.calls[0][0]).toMatchObject({ type: 'ADD_TASK', payload: { title: '填写 8D 报告', description: 'D1 到 D8', priority: 'high', leaderId: 'u1' } });
    expect(screen.getByTestId('deploy-result').textContent).toContain('已创建任务「填写 8D 报告」');
  });

  it('团队的目标模板和项目模板：带入名称和说明，确认后创建', () => {
    login();
    mocks.state.templates = [teamTemplate('t-goal', 'goal', JSON.stringify({ title: '质量月度改善', description: '降低不良率' })), teamTemplate('t-project', 'project')];
    renderPane();
    click('item-team:t-goal');
    openUse();
    expect(screen.getByTestId('create-title')).toHaveProperty('value', '质量月度改善');
    expect(screen.getByTestId('create-desc')).toHaveProperty('value', '降低不良率');
    click('deploy');
    expect(mocks.dispatch.mock.calls[0][0]).toMatchObject({ type: 'ADD_GOAL', payload: { title: '质量月度改善', description: '降低不良率', leaderId: 'u1', status: 'in_progress' } });
    click('back');
    click('item-team:t-project');
    openUse();
    expect(screen.getByTestId('create-title')).toHaveProperty('value', '团队模板 project');
    click('deploy');
    expect(mocks.dispatch.mock.calls[1][0]).toMatchObject({ type: 'ADD_PROJECT', payload: { title: '团队模板 project', leaderId: 'u1' } });
  });

  it('团队的文档模板：用模板新建一篇笔记，放在选定的文件夹里', () => {
    login();
    const onOpenNotes = vi.fn();
    mocks.state.templates = [teamTemplate('t-doc', 'document', '会议纪要\n议题：____\n结论：____')];
    render(<TemplatePane onOpenNotes={onOpenNotes} />);
    click('item-team:t-doc');
    openUse();
    fireEvent.change(screen.getByTestId('note-folder'), { target: { value: '个人' } });
    click('deploy');
    expect(mocks.dispatch.mock.calls[0][0]).toMatchObject({
      type: 'ADD_NOTE', payload: { title: '团队模板 document', folder: '个人', content: '<p>会议纪要</p><p>议题：____</p><p>结论：____</p>', createdBy: 'u1' },
    });
    click('open-notes');
    expect(onOpenNotes).toHaveBeenCalledTimes(1);
  });
});

describe('我的分析记录', () => {
  it('列出本人保存的记录，不显示别人的；查看时按填写时的样子显示', () => {
    login();
    mocks.state.notes = [recordNote('n-mine', 'u1', 'seven'), recordNote('n-other', 'u2', 'tree')];
    renderPane();
    expect(screen.getByTestId('record-n-mine').textContent).toContain('麦肯锡 7S · 分析记录 1');
    expect(screen.getByTestId('record-n-mine').textContent).toContain('关联：供应商来料合格率提升到 99%');
    expect(screen.queryByTestId('record-n-other')).toBeNull();
    click('record-view-n-mine');
    expect(screen.getByTestId('weakest').textContent).toContain('风格、技能');
    expect(screen.getAllByRole('radio', { name: '3' })[0]).toHaveProperty('disabled', true);
    expect(screen.getByTestId('record-summary').textContent).toContain('摘要：');
  });

  it('继续填写：带入原来的内容，保存时更新这条记录', () => {
    login();
    mocks.state.notes = [recordNote('n-mine', 'u1', 'scqa')];
    renderPane();
    click('record-continue-n-mine');
    expect(screen.getByTestId('f-s')).toHaveProperty('value', '客户每年审核两次，来料批次比上年增加两成。');
    fireEvent.change(screen.getByTestId('f-a'), { target: { value: '核对后的答案' } });
    click('save');
    expect(mocks.dispatch.mock.calls[0][0].type).toBe('UPDATE_NOTE');
    expect(mocks.dispatch.mock.calls[0][0].payload.id).toBe('n-mine');
  });

  it('删除前需要确认，确认后移入回收站', () => {
    login();
    mocks.state.notes = [recordNote('n-mine', 'u1', 'scqa')];
    renderPane();
    confirmNo();
    click('record-delete-n-mine');
    expect(mocks.dispatch).not.toHaveBeenCalled();
    confirmYes();
    click('record-delete-n-mine');
    expect(mocks.dispatch.mock.calls[0][0]).toEqual({ type: 'DELETE_NOTE', payload: 'n-mine' });
  });

  it('内容无法读取的记录单独说明，不影响其他记录', () => {
    login();
    mocks.state.notes = [recordNote('n-mine', 'u1', 'scqa'), recordNote('n-bad', 'u1', 'scqa', { content: '被改动过的内容' })];
    renderPane();
    expect(screen.getByTestId('record-n-mine')).toBeTruthy();
    expect(screen.queryByTestId('record-n-bad')).toBeNull();
    expect(screen.getByTestId('tpl-records-unreadable').textContent).toContain('有 1 条记录的内容无法读取');
  });

  it('没有登录时提示登录后可以看到自己的记录', () => {
    renderPane();
    expect(screen.getByTestId('tpl-records').textContent).toContain('登录后可以看到自己保存的分析记录');
  });
});

describe('模型使用：保存后的再次保存与继续填写', () => {
  it('保存后回到模版库，再打开同一个模型修改并保存：仍然更新原来那条记录，不另存', () => {
    login();
    confirmYes();
    renderPane();
    openModel('scqa');
    openUse();
    click('draft');
    click('save');
    const first = mocks.dispatch.mock.calls[0][0];
    mocks.state.notes.push({ ...first.payload, id: 'note_1', teamId: '__default__', createdAt: '', updatedAt: '' } as Note);
    click('back');
    openModel('scqa');
    click('dtab-use');
    fireEvent.change(screen.getByTestId('f-q'), { target: { value: '再次修改后的疑问' } });
    click('save');
    expect(mocks.dispatch.mock.calls[1][0]).toMatchObject({ type: 'UPDATE_NOTE', payload: { id: 'note_1' } });
    expect(JSON.parse(mocks.dispatch.mock.calls[1][0].payload.updates.content).workspace.values.q).toBe('再次修改后的疑问');
  });

  it('模型里还有没有保存的内容时，继续填写一条记录前会先确认', () => {
    login();
    mocks.state.notes = [recordNote('n-mine', 'u1', 'scqa')];
    renderPane();
    openModel('scqa');
    openUse();
    fireEvent.change(screen.getByTestId('f-s'), { target: { value: '还没有保存的内容' } });
    click('back');
    confirmNo();
    click('record-continue-n-mine');
    expect(screen.getByTestId('record-continue-n-mine')).toBeTruthy();
    confirmYes();
    click('record-continue-n-mine');
    expect(screen.getByTestId('f-s')).toHaveProperty('value', '客户每年审核两次，来料批次比上年增加两成。');
  });
});

describe('模型使用：草稿提示', () => {
  it('在草稿上只是选中另一个分支，不算做过修改；改动了内容才提示已经在草稿上修改', () => {
    renderPane();
    openModel('tree');
    openUse();
    click('draft');
    fireEvent.click(within(treeNodes()[2]).getByRole('button', { name: /选中分支/ }));
    expect(screen.getByTestId('draft-note').textContent).toContain('当前内容是草稿，需要你确认或修改后再保存');
    fireEvent.change(within(treeNodes()[2]).getByLabelText('分支名称'), { target: { value: '采购环节（已核对）' } });
    expect(screen.getByTestId('draft-note').textContent).toContain('你已经在草稿上做了修改');
  });
});


describe('施耐德2027 的「报告与模版外观」图层', () => {
  afterEach(() => { localStorage.removeItem('tbh-theme'); });

  it('没有选施耐德2027 时，模版卡片上没有封面', () => {
    renderPane();
    expect(document.querySelectorAll('[data-se27-el="tpl-cover"]').length).toBe(0);
  });

  it('选了施耐德2027 后，每张模版卡片顶部有一块封面；关闭这一层后封面消失', () => {
    localStorage.setItem('tbh-theme', 'se2027');
    renderPane();
    expect(document.querySelectorAll('[data-se27-el="tpl-cover"]').length).toBe(cards('model').length + cards('work').length);
    cleanup();
    setThemeLayer('charts', false);
    renderPane();
    expect(document.querySelectorAll('[data-se27-el="tpl-cover"]').length).toBe(0);
    setThemeLayer('charts', true);
  });
});
