import { describe, it, expect } from 'vitest';
import { DRAFTS, getModel, type AnalysisModel } from './templateLibrary';
import {
  PARETO_THRESHOLD, addCard, addListRow, addTreeNode, addZoneItem, cardsInCol, computeBridge, computePareto, convertedCount, countChecks,
  createWorkspace, defaultId, draftWorkspace, hasWorkspaceContent, isWorkspaceEmpty, itemsInZone, markTreeNodeConverted, moveZoneItem, nodeDepth, orderedTreeNodes,
  parseAmount, parseZone, readWorkspace, removeCard, removeListRow, removeTreeNode, removeZoneItem, renameTreeNode, scorePercent, selectTreeNode,
  selectZoneItem, setCheck, setFormValue, setScore, sortListRowsByValueDesc, updateListRow, weakestScores, workspaceSummary, zoneKey,
  type CheckWorkspace, type ColsWorkspace, type FormWorkspace, type ListWorkspace, type ScoreWorkspace, type TreeNode, type TreeWorkspace, type Workspace, type ZonesWorkspace,
} from './templateOps';

const model = (id: AnalysisModel['id']) => getModel(id)!;
const spec = (id: AnalysisModel['id']) => model(id).spec;

const branch = (id: string, parentId: string | null, text = id): TreeNode => ({ id, parentId, text });
const tree = (nodes: TreeNode[], selectedId = 'root'): TreeWorkspace => ({ kind: 'tree', nodes, selectedId });

const SAMPLE_TREE = tree([
  branch('root', null, '交期延误'), branch('a', 'root'), branch('b', 'root'),
  branch('a1', 'a'), branch('a2', 'a'), branch('a11', 'a1'), branch('b1', 'b'),
]);

const draft = (id: AnalysisModel['id']) => draftWorkspace(model(id));

describe('操作区：新建与草稿', () => {
  it('新建的操作数据只有结构，没有内容', () => {
    expect(createWorkspace(spec('scqa'))).toEqual({ kind: 'form', values: {} });
    expect(createWorkspace(spec('tree'))).toEqual({ kind: 'tree', nodes: [{ id: 'root', parentId: null, text: '要分析的问题' }], selectedId: 'root' });
    expect(createWorkspace(spec('horizon'))).toEqual({ kind: 'cols', cards: [] });
    expect(createWorkspace(spec('matrix'))).toEqual({ kind: 'zones', items: [], selectedId: null });
    expect(createWorkspace(spec('seven'))).toEqual({ kind: 'score', scores: {} });
    expect(createWorkspace(spec('pareto'))).toEqual({ kind: 'list', mode: 'pct', rows: [], opening: '', closing: '' });
    expect(createWorkspace(spec('bridge'))).toEqual({ kind: 'list', mode: 'sum', rows: [], opening: '', closing: '' });
    expect(createWorkspace(spec('tests'))).toEqual({ kind: 'check', checks: {} });
  });

  it('草稿示例：逻辑树有树根和六个分支，选中的是「来料不合格」', () => {
    const ws = draft('tree') as TreeWorkspace;
    expect(ws.nodes).toHaveLength(7);
    expect(ws.nodes[0]).toEqual({ id: 'r', parentId: null, text: '交期延误率从 5% 上升到 9%' });
    expect(ws.selectedId).toBe('b2');
  });

  it('草稿示例：指标桥的第一行是期初值、最后一行是期末值，中间是变动项', () => {
    const ws = draft('bridge') as ListWorkspace;
    expect(ws.opening).toBe('20');
    expect(ws.closing).toBe('26');
    expect(ws.rows.map(r => [r.label, r.value])).toEqual([['返工增加', '4'], ['客户索赔增加', '2.5'], ['检验费用减少', '-0.5']]);
  });

  it('草稿示例：分栏、格子、分项填写的文字与演示一致', () => {
    expect((draft('scqa') as FormWorkspace).values.q).toBe('怎样在不大幅增加成本的前提下减少漏检？');
    const matrix = draft('matrix') as ZonesWorkspace;
    expect(matrix.items.map(i => i.text)).toEqual(['高风险物料加严检验', '修订检验标准', '增加办公设备']);
    expect(matrix.selectedId).toBe('i1');
    expect((draft('story') as ColsWorkspace).cards.find(c => c.col === 'r')?.text).toBe('请批准停机检修两天');
  });

  it('没有填写内容时算作空白；全部回答「否」的自检算作已填写', () => {
    expect(isWorkspaceEmpty(createWorkspace(spec('scqa')))).toBe(true);
    expect(isWorkspaceEmpty(createWorkspace(spec('tree')))).toBe(true);
    expect(isWorkspaceEmpty(tree([branch('root', null, '客户投诉增多')]))).toBe(true);
    expect(isWorkspaceEmpty(createWorkspace(spec('seven')))).toBe(true);
    expect(isWorkspaceEmpty({ kind: 'list', mode: 'sum', rows: [], opening: '', closing: '26' })).toBe(true);
    expect(isWorkspaceEmpty({ kind: 'cols', cards: [{ id: 'c1', col: 'a', text: '  ' }] })).toBe(true);
    expect(isWorkspaceEmpty(createWorkspace(spec('tests')))).toBe(false);
  });

  it('「逐条自检」一条都没有回答「是」时，没有需要保留的内容；回答过后才有', () => {
    expect(hasWorkspaceContent(createWorkspace(spec('tests')))).toBe(false);
    expect(hasWorkspaceContent(draft('tests'))).toBe(true);
    expect(hasWorkspaceContent(createWorkspace(spec('scqa')))).toBe(false);
    expect(hasWorkspaceContent(draft('scqa'))).toBe(true);
  });
});

describe('操作区：分项填写', () => {
  it('填写一项不影响其他项，也不改变原来的数据', () => {
    const ws: FormWorkspace = { kind: 'form', values: { s: '情境', c: '冲突' } };
    expect(setFormValue(ws, 'q', '疑问')).toEqual({ kind: 'form', values: { s: '情境', c: '冲突', q: '疑问' } });
    expect(ws.values).toEqual({ s: '情境', c: '冲突' });
  });
});

describe('操作区：逐层添加分支', () => {
  it('新分支添加到选中的分支下面，并成为新的选中分支', () => {
    const next = addTreeNode({ ...SAMPLE_TREE, selectedId: 'b1' }, '  新供应商来料不合格  ', () => 'new') as TreeWorkspace;
    expect(next.nodes.at(-1)).toEqual({ id: 'new', parentId: 'b1', text: '新供应商来料不合格' });
    expect(next.selectedId).toBe('new');
    expect(SAMPLE_TREE.nodes).toHaveLength(7);
  });

  it('没有输入名称时不添加；选中的分支已不存在时加到树根下', () => {
    expect(addTreeNode(SAMPLE_TREE, '   ')).toBeNull();
    const next = addTreeNode(tree([branch('root', null), branch('a', 'root')], 'gone'), '新分支', () => 'n1') as TreeWorkspace;
    expect(next.nodes.at(-1)?.parentId).toBe('root');
  });

  it('可以选中分支、给分支改名、记下它已经转成任务', () => {
    expect((selectTreeNode(SAMPLE_TREE, 'a1') as TreeWorkspace).selectedId).toBe('a1');
    expect((selectTreeNode(SAMPLE_TREE, 'nope') as TreeWorkspace).selectedId).toBe('root');
    expect((renameTreeNode(SAMPLE_TREE, 'a', '排产') as TreeWorkspace).nodes.find(n => n.id === 'a')?.text).toBe('排产');
    const marked = markTreeNodeConverted(SAMPLE_TREE, 'a') as TreeWorkspace;
    expect(marked.nodes.find(n => n.id === 'a')?.converted).toBe(true);
    expect(marked.nodes.find(n => n.id === 'b')?.converted).toBeUndefined();
    expect(convertedCount(marked.nodes)).toBe(1);
  });

  it('删除分支时连同它下面的全部分支一起删除；被删的分支正在选中时改为选中树根', () => {
    const next = removeTreeNode({ ...SAMPLE_TREE, selectedId: 'a11' }, 'a1') as TreeWorkspace;
    expect(next.nodes.map(n => n.id).sort()).toEqual(['a', 'a2', 'b', 'b1', 'root']);
    expect(next.selectedId).toBe('root');
    expect((removeTreeNode({ ...SAMPLE_TREE, selectedId: 'a2' }, 'b') as TreeWorkspace).selectedId).toBe('a2');
  });

  it('树根不能删除；删除不存在的分支不改变数据', () => {
    expect(removeTreeNode(SAMPLE_TREE, 'root')).toBe(SAMPLE_TREE);
    expect(removeTreeNode(SAMPLE_TREE, 'nope')).toBe(SAMPLE_TREE);
  });

  it('按树的顺序排列分支，并算出每个分支的层数', () => {
    expect(orderedTreeNodes(SAMPLE_TREE.nodes).map(n => n.id)).toEqual(['root', 'a', 'a1', 'a11', 'a2', 'b', 'b1']);
    expect(nodeDepth(SAMPLE_TREE.nodes, 'root')).toBe(0);
    expect(nodeDepth(SAMPLE_TREE.nodes, 'a')).toBe(1);
    expect(nodeDepth(SAMPLE_TREE.nodes, 'a11')).toBe(3);
    // 上级不存在的分支排在最后；互相成环时层数不会无限增加
    expect(orderedTreeNodes([branch('root', null), branch('x', 'gone')]).map(n => n.id)).toEqual(['root', 'x']);
    expect(nodeDepth([branch('p', 'q'), branch('q', 'p')], 'p')).toBeLessThanOrEqual(3);
  });

  it('默认生成的编号每次都不一样', () => {
    expect(defaultId('n')).not.toBe(defaultId('n'));
  });
});

describe('操作区：分栏填写', () => {
  const ws: ColsWorkspace = { kind: 'cols', cards: [{ id: 'c1', col: 'h1', text: '稳定出货检验' }] };

  it('在指定的栏里添加一条，内容为空时不添加', () => {
    const next = addCard(ws, 'h2', ' 从事后检验推进到过程预防 ', () => 'c2') as ColsWorkspace;
    expect(next.cards.at(-1)).toEqual({ id: 'c2', col: 'h2', text: '从事后检验推进到过程预防' });
    expect(addCard(ws, 'h2', '')).toBeNull();
    expect(cardsInCol(ws, 'h1').map(c => c.text)).toEqual(['稳定出货检验']);
    expect(cardsInCol(next, 'h2')).toHaveLength(1);
    expect(ws.cards).toHaveLength(1);
  });

  it('删除一条', () => {
    expect(removeCard(ws, 'c1').cards).toEqual([]);
    expect(removeCard(ws, 'other')).toEqual(ws);
  });
});

describe('操作区：格子', () => {
  const ws: ZonesWorkspace = {
    kind: 'zones',
    items: [{ id: 'i1', text: '高风险物料加严检验', zone: '' }, { id: 'i2', text: '修订检验标准', zone: '' }],
    selectedId: 'i1',
  };

  it('格子的编号可以读出行和列', () => {
    expect(zoneKey(1, 1)).toBe('1-1');
    expect(zoneKey(0, 2)).toBe('0-2');
    expect(parseZone('2-0')).toEqual({ row: 2, col: 0 });
    expect(parseZone('abc')).toBeNull();
    expect(parseZone('1')).toBeNull();
  });

  it('把选中的事项放进格子，再移到另一个格子；其他事项不受影响', () => {
    const moved = moveZoneItem(ws, 'i1', '1-1') as ZonesWorkspace;
    expect(moved.items.find(i => i.id === 'i1')?.zone).toBe('1-1');
    expect(moved.items.find(i => i.id === 'i2')?.zone).toBe('');
    expect(itemsInZone(moved.items, '1-1').map(i => i.id)).toEqual(['i1']);
    const again = moveZoneItem(moved, 'i1', '0-1') as ZonesWorkspace;
    expect(itemsInZone(again.items, '1-1')).toEqual([]);
    expect(itemsInZone(again.items, '0-1')).toHaveLength(1);
    expect(moveZoneItem(ws, 'nope', '0-0')).toBe(ws);
    expect(ws.items[0].zone).toBe('');
  });

  it('添加事项后自动选中它；删除事项后不再选中', () => {
    const added = addZoneItem(ws, ' 增加办公设备 ', () => 'z9') as ZonesWorkspace;
    expect(added.items.at(-1)).toEqual({ id: 'z9', text: '增加办公设备', zone: '' });
    expect(added.selectedId).toBe('z9');
    expect(addZoneItem(ws, '  ')).toBeNull();
    expect(selectZoneItem(ws, 'i2').selectedId).toBe('i2');
    const removed = removeZoneItem(ws, 'i1') as ZonesWorkspace;
    expect(removed.items.map(i => i.id)).toEqual(['i2']);
    expect(removed.selectedId).toBeNull();
    expect(removeZoneItem(ws, 'i2').selectedId).toBe('i1');
  });
});

describe('操作区：逐项打分', () => {
  const seven = spec('seven');
  const items = seven.kind === 'score' ? seven.items : [];

  it('分数只能是 1 到 5 的整数', () => {
    const ws = setScore({ kind: 'score', scores: {} }, 'style', 2) as ScoreWorkspace;
    expect(ws.scores).toEqual({ style: 2 });
    expect((setScore(ws, 'style', 9) as ScoreWorkspace).scores.style).toBe(5);
    expect((setScore(ws, 'style', 0) as ScoreWorkspace).scores.style).toBe(1);
    expect((setScore(ws, 'style', 3.6) as ScoreWorkspace).scores.style).toBe(4);
    expect((setScore(ws, 'style', Number.NaN) as ScoreWorkspace).scores).toEqual({ style: 2 });
  });

  it('显示得分最低的一项；并列时一并返回；还没有打分时没有', () => {
    const weakest = weakestScores(draft('seven') as ScoreWorkspace, items)!;
    expect(weakest.score).toBe(2);
    expect(weakest.items.map(i => i.key)).toEqual(['style', 'skills']);
    const one = weakestScores(setScore(draft('seven') as ScoreWorkspace, 'style', 1) as ScoreWorkspace, items)!;
    expect(one.items.map(i => i.label)).toEqual(['风格']);
    expect(one.score).toBe(1);
    expect(weakestScores({ kind: 'score', scores: {} }, items)).toBeNull();
  });

  it('条形的宽度：1 分为 0，5 分为 100，没有打分为 0', () => {
    expect(scorePercent(1)).toBe(0);
    expect(scorePercent(3)).toBe(50);
    expect(scorePercent(5)).toBe(100);
    expect(scorePercent(undefined)).toBe(0);
  });
});

describe('操作区：逐行录入（80/20 分析）', () => {
  const rows = () => (draft('pareto') as ListWorkspace).rows;

  it('读出输入的数字：不是数字或没有填写时为 null', () => {
    expect(parseAmount(' 52 ')).toBe(52);
    expect(parseAmount('2.5')).toBe(2.5);
    expect(parseAmount('-0.5')).toBe(-0.5);
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('大约 12')).toBeNull();
    expect(parseAmount('12起')).toBeNull();
  });

  it('自动计算占比和累计占比：前三类累计 85%', () => {
    const r = computePareto(rows());
    expect(r.total).toBe(126);
    expect(r.rows.map(x => x.cumulative)).toEqual([41, 68, 85, 94, 100]);
    expect(r.rows.map(x => x.share)).toEqual([41, 27, 17, 10, 6]);
    expect(r.focusCount).toBe(3);
    expect(r.focusShare).toBe(85);
    expect(r.rows.map(x => x.focus)).toEqual([true, true, true, false, false]);
    expect(PARETO_THRESHOLD).toBe(80);
  });

  it('合计为 0 时各项都是 0，没有需要先处理的类别；数字不正确时按 0 计', () => {
    const zero = computePareto([{ id: '1', label: '甲', value: '' }]);
    expect(zero).toMatchObject({ total: 0, focusCount: 0, focusShare: null });
    expect(zero.rows[0]).toMatchObject({ value: 0, share: 0, cumulative: 0, focus: false });
    const bad = computePareto([{ id: '1', label: '甲', value: '十' }, { id: '2', label: '乙', value: '5' }]);
    expect(bad.total).toBe(5);
    expect(bad.rows[0].value).toBe(0);
    // 累计占比在第二行才达到八成，所以前两行都算作先处理的几类
    expect(bad.focusCount).toBe(2);
    expect(bad.rows[1].focus).toBe(true);
  });

  it('按数量从大到小排序，数量相同的保持原来的先后；不改变原来的数据', () => {
    const unsorted: ListWorkspace = { kind: 'list', mode: 'pct', opening: '', closing: '', rows: [{ id: '1', label: '甲', value: '3' }, { id: '2', label: '乙', value: '9' }, { id: '3', label: '丙', value: '3' }] };
    const sorted = sortListRowsByValueDesc(unsorted) as ListWorkspace;
    expect(sorted.rows.map(r => r.id)).toEqual(['2', '1', '3']);
    expect(unsorted.rows.map(r => r.id)).toEqual(['1', '2', '3']);
  });

  it('添加、修改、删除一行', () => {
    const base = draft('pareto') as ListWorkspace;
    const added = addListRow(base, () => 'g9') as ListWorkspace;
    expect(added.rows.at(-1)).toEqual({ id: 'g9', label: '', value: '' });
    const updated = updateListRow(added, 'g9', { label: '标识错误', value: '4' }) as ListWorkspace;
    expect(updated.rows.at(-1)).toEqual({ id: 'g9', label: '标识错误', value: '4' });
    expect(removeListRow(updated, 'g9').rows).toHaveLength(5);
    expect(removeListRow(updated, 'nope').rows).toHaveLength(6);
  });
});

describe('操作区：逐行录入（指标桥）', () => {
  const bridge = () => draft('bridge') as ListWorkspace;

  it('从期初值开始逐项累计，算出的期末值是 26；与填写的期末值一致', () => {
    const r = computeBridge(bridge());
    expect(r.opening).toBe(20);
    expect(r.rows.map(x => x.cumulative)).toEqual([24, 26.5, 26]);
    expect(r.totalDelta).toBe(6);
    expect(r.computedClosing).toBe(26);
    expect(r.statedClosing).toBe(26);
    expect(r.difference).toBe(0);
  });

  it('期末值对不上时给出相差的数值；没有填写期末值时不核对', () => {
    expect(computeBridge({ ...bridge(), closing: '28' }).difference).toBe(2);
    expect(computeBridge({ ...bridge(), closing: '25' }).difference).toBe(-1);
    expect(computeBridge({ ...bridge(), closing: '' }).difference).toBeNull();
  });

  it('没有填写期初值时不显示累计和期末值', () => {
    const r = computeBridge({ ...bridge(), opening: '' });
    expect(r.opening).toBeNull();
    expect(r.rows.every(x => x.cumulative === null)).toBe(true);
    expect(r.computedClosing).toBeNull();
    expect(r.difference).toBeNull();
  });

  it('小数计算不产生多余的误差', () => {
    const small: ListWorkspace = { kind: 'list', mode: 'sum', opening: '0.1', closing: '0.3', rows: [{ id: '1', label: '甲', value: '0.2' }] };
    expect(computeBridge(small).computedClosing).toBe(0.3);
    expect(computeBridge(small).difference).toBe(0);
    expect(computeBridge({ ...small, closing: '0.4' }).difference).toBe(0.1);
  });
});

describe('操作区：逐条自检', () => {
  const tests = spec('tests');
  const items = tests.kind === 'check' ? tests.items : [];

  it('统计回答「是」的条数', () => {
    expect(countChecks(draft('tests') as CheckWorkspace, items)).toEqual({ yes: 2, total: 10 });
    const next = setCheck(draft('tests') as CheckWorkspace, 't2', true);
    expect(countChecks(next, items).yes).toBe(3);
    expect(countChecks(setCheck(next, 't1', false), items).yes).toBe(2);
    expect(countChecks({ kind: 'check', checks: {} }, items)).toEqual({ yes: 0, total: 10 });
  });
});

describe('操作区：文字摘要', () => {
  const summary = (id: AnalysisModel['id']) => workspaceSummary(draft(id), spec(id));

  it('把每种操作数据写成一段看得懂的摘要', () => {
    expect(summary('scqa')).toContain('情境：客户每年审核两次');
    expect(summary('tree')).toContain('问题：交期延误率从 5% 上升到 9%');
    expect(summary('tree')).toContain('共 6 个分支');
    expect(summary('horizon')).toContain('第一层面：守护和改善当前业务：稳定出货检验、降低漏检');
    expect(summary('matrix')).toContain('还没有放进格子：高风险物料加严检验');
    expect(summary('seven')).toContain('最弱：「风格」、「技能」（2 分）');
    expect(summary('pareto')).toContain('前 3 类累计占 85%');
    expect(summary('bridge')).toContain('期末 26');
    expect(summary('tests')).toBe('回答「是」2 / 10 条');
    expect(workspaceSummary(createWorkspace(spec('scqa')), spec('scqa'))).toBe('');
  });

  it('放入格子的事项按格子归类', () => {
    const ws = moveZoneItem(draft('matrix') as ZonesWorkspace, 'i1', '1-1');
    expect(workspaceSummary(ws, spec('matrix'))).toContain('难度小·影响大：高风险物料加严检验');
  });
});

describe('操作区：从保存的记录里读回', () => {
  it('17 个模型的草稿保存后都能原样读回', () => {
    for (const id of Object.keys(DRAFTS) as AnalysisModel['id'][]) {
      const ws = draft(id);
      expect(readWorkspace(JSON.parse(JSON.stringify(ws)), spec(id)), id).toEqual(ws);
    }
  });

  it('不是操作数据、或与模版的种类对不上时返回 null', () => {
    expect(readWorkspace(null, spec('tree'))).toBeNull();
    expect(readWorkspace('文字', spec('tree'))).toBeNull();
    expect(readWorkspace({ kind: 'tree' }, spec('tree'))).toBeNull();
    expect(readWorkspace({ kind: 'form', values: {} }, spec('tree'))).toBeNull();
    expect(readWorkspace({ kind: 'tree', nodes: 'nope' }, spec('tree'))).toBeNull();
    expect(readWorkspace({ kind: 'tree', nodes: [] }, spec('tree'))).toBeNull();
  });

  it('格式不正确的部分会被丢弃或改正，不会让页面出错', () => {
    const ws = readWorkspace({
      kind: 'tree', selectedId: 'gone',
      nodes: [{ id: 'root', parentId: null, text: '问题' }, { id: 'a', parentId: 'root', text: '分支' }, { id: 'bad', parentId: 'root', text: 123 }, 'junk'],
    }, spec('tree')) as TreeWorkspace;
    expect(ws.nodes.map(n => n.id)).toEqual(['root', 'a']);
    expect(ws.selectedId).toBe('root');
    const score = readWorkspace({ kind: 'score', scores: { style: '4', strategy: 99, bad: 'x' } }, spec('seven')) as ScoreWorkspace;
    expect(score.scores).toEqual({ style: 4, strategy: 5 });
    const check = readWorkspace({ kind: 'check', checks: { t1: 'yes', t2: true } }, spec('tests')) as CheckWorkspace;
    expect(check.checks).toEqual({ t1: false, t2: true });
    const zones = readWorkspace({ kind: 'zones', items: [{ text: '事项' }], selectedId: 'nope' }, spec('matrix')) as ZonesWorkspace;
    expect(zones.items[0].id).not.toBe('');
    expect(zones.selectedId).toBeNull();
  });

  it('一个树根都没有的树，把第一个分支当作树根', () => {
    const ws = readWorkspace({ kind: 'tree', nodes: [{ id: 'a', parentId: 'gone', text: '甲' }, { id: 'b', parentId: 'a', text: '乙' }] }, spec('tree')) as TreeWorkspace;
    expect(ws.nodes.map(n => n.parentId)).toEqual([null, 'a']);
  });

  it('读回的空白数据与新建的空白数据相同', () => {
    const blank: Workspace = createWorkspace(spec('seven'));
    expect(readWorkspace(JSON.parse(JSON.stringify(blank)), spec('seven'))).toEqual(blank);
  });
});
