/**
 * 模版库 · 操作区的数据操作（纯函数，不依赖界面）
 *
 * 「模型使用」里填写的内容叫做一份操作数据（Workspace），按模型的模版分为七种界面。
 * 这里只放对它的操作和计算：添加和删除分支、把事项放进格子、累计计算、找出最弱的一项等，
 * 界面组件只负责显示和调用。另外提供从保存的记录里安全读回操作数据的函数。
 */
import { DRAFTS, type AnalysisModel, type DraftExample, type TemplateField, type TemplateSpec } from './templateLibrary';

export interface TreeNode {
  id: string;
  parentId: string | null;
  text: string;
  /** 这个分支已经转成任务 */
  converted?: boolean;
}

export interface ColCard {
  id: string;
  /** 所在栏目的编号 */
  col: string;
  text: string;
}

export interface ZoneItem {
  id: string;
  text: string;
  /** 所在的格子，格式为「行-列」；空表示还没有放进任何格子 */
  zone: string;
}

export interface ListRow {
  id: string;
  label: string;
  value: string;
}

export type Workspace =
  | { kind: 'form'; values: Record<string, string> }
  | { kind: 'tree'; nodes: TreeNode[]; selectedId: string }
  | { kind: 'cols'; cards: ColCard[] }
  | { kind: 'zones'; items: ZoneItem[]; selectedId: string | null }
  | { kind: 'score'; scores: Record<string, number> }
  | { kind: 'list'; mode: 'pct' | 'sum'; rows: ListRow[]; opening: string; closing: string }
  | { kind: 'check'; checks: Record<string, boolean> };

export type TreeWorkspace = Extract<Workspace, { kind: 'tree' }>;
export type ColsWorkspace = Extract<Workspace, { kind: 'cols' }>;
export type ZonesWorkspace = Extract<Workspace, { kind: 'zones' }>;
export type ScoreWorkspace = Extract<Workspace, { kind: 'score' }>;
export type ListWorkspace = Extract<Workspace, { kind: 'list' }>;
export type CheckWorkspace = Extract<Workspace, { kind: 'check' }>;
export type FormWorkspace = Extract<Workspace, { kind: 'form' }>;

export type IdFactory = (prefix: string) => string;

let idCounter = 0;

/** 生成不重复的编号：带时间戳和计数，同一次操作里连续调用也不会重复 */
export function defaultId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

export const ROOT_ID = 'root';

/* ==================== 新建、草稿、是否为空 ==================== */

/** 新建一份空白的操作数据：只有结构，没有内容 */
export function createWorkspace(spec: TemplateSpec): Workspace {
  switch (spec.kind) {
    case 'form': return { kind: 'form', values: {} };
    case 'tree': return { kind: 'tree', nodes: [{ id: ROOT_ID, parentId: null, text: spec.root }], selectedId: ROOT_ID };
    case 'cols': return { kind: 'cols', cards: [] };
    case 'zones': return { kind: 'zones', items: [], selectedId: null };
    case 'score': return { kind: 'score', scores: {} };
    case 'list': return { kind: 'list', mode: spec.mode, rows: [], opening: '', closing: '' };
    case 'check': return { kind: 'check', checks: {} };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function clampScore(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(SCORE_MAX, Math.max(SCORE_MIN, Math.round(n)));
}

/** 把演示里的草稿示例转成这个模型的操作数据 */
export function draftWorkspace(model: Pick<AnalysisModel, 'id' | 'spec'>): Workspace {
  const draft: DraftExample = DRAFTS[model.id];
  const spec = model.spec;
  if (spec.kind === 'form') {
    const values = 'v' in draft && isRecord(draft.v) ? draft.v : {};
    return { kind: 'form', values: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, str(v)])) };
  }
  if (spec.kind === 'tree') {
    const nodes: TreeNode[] = ('nodes' in draft && Array.isArray(draft.nodes) ? draft.nodes : [])
      .filter(n => !!n && typeof n.text === 'string')
      .map(n => ({ id: String(n.id), parentId: typeof n.p === 'string' ? n.p : null, text: n.text }));
    if (nodes.length === 0) nodes.push({ id: ROOT_ID, parentId: null, text: spec.root });
    const sel = 'sel' in draft && typeof draft.sel === 'string' ? draft.sel : '';
    return { kind: 'tree', nodes, selectedId: nodes.some(n => n.id === sel) ? sel : nodes[0].id };
  }
  if (spec.kind === 'cols') {
    const cards: ColCard[] = ('cards' in draft && Array.isArray(draft.cards) ? draft.cards : [])
      .filter(c => !!c && typeof c.text === 'string')
      .map(c => ({ id: String(c.id), col: String(c.col), text: c.text }));
    return { kind: 'cols', cards };
  }
  if (spec.kind === 'zones') {
    const items: ZoneItem[] = ('items' in draft && Array.isArray(draft.items) ? draft.items : [])
      .filter(i => !!i && typeof i.text === 'string')
      .map(i => ({ id: String(i.id), text: i.text, zone: typeof i.zone === 'string' ? i.zone : '' }));
    const sel = 'sel' in draft ? draft.sel : null;
    return { kind: 'zones', items, selectedId: typeof sel === 'string' && items.some(i => i.id === sel) ? sel : null };
  }
  if (spec.kind === 'score') {
    const raw = 's' in draft && isRecord(draft.s) ? draft.s : {};
    const scores: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw)) {
      const n = clampScore(v);
      if (n !== null) scores[k] = n;
    }
    return { kind: 'score', scores };
  }
  if (spec.kind === 'list') {
    const rows: ListRow[] = ('rows' in draft && Array.isArray(draft.rows) ? draft.rows : [])
      .filter(r => !!r)
      .map(r => ({ id: String(r.id), label: str(r.l), value: str(r.v) }));
    if (spec.mode === 'pct') return { kind: 'list', mode: 'pct', rows, opening: '', closing: '' };
    // 指标桥：第一行是期初值，最后一行是期末值，中间各行是变动项
    const opening = rows.length > 0 ? rows[0].value : '';
    const closing = rows.length > 1 ? rows[rows.length - 1].value : '';
    return { kind: 'list', mode: 'sum', rows: rows.slice(1, rows.length > 1 ? rows.length - 1 : undefined), opening, closing };
  }
  const raw = 'c' in draft && isRecord(draft.c) ? draft.c : {};
  const checks: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(raw)) checks[k] = v === 1;
  return { kind: 'check', checks };
}

const hasText = (s: string) => s.trim() !== '';

function hasContent(ws: Workspace): boolean {
  switch (ws.kind) {
    case 'form': return Object.values(ws.values).some(hasText);
    case 'tree': return ws.nodes.length > 1;
    case 'cols': return ws.cards.some(c => hasText(c.text));
    case 'zones': return ws.items.length > 0;
    case 'score': return Object.keys(ws.scores).length > 0;
    case 'list': return hasText(ws.opening) || ws.rows.some(r => hasText(r.label) || hasText(r.value));
    case 'check': return Object.values(ws.checks).some(Boolean);
  }
}

/** 是否还没有填写任何内容（「逐条自检」全部回答「否」也算填写过了） */
export function isWorkspaceEmpty(ws: Workspace): boolean {
  return ws.kind === 'check' ? false : !hasContent(ws);
}

/** 是否有需要保留的内容：生成草稿、清空之前用它判断会不会覆盖已经填写的东西 */
export function hasWorkspaceContent(ws: Workspace): boolean {
  return hasContent(ws);
}

/* ==================== 分项填写 ==================== */

export function setFormValue(ws: FormWorkspace, key: string, value: string): FormWorkspace {
  return { ...ws, values: { ...ws.values, [key]: value } };
}

/* ==================== 逐层添加分支 ==================== */

/** 这个分支上面有几层 */
export function nodeDepth(nodes: ReadonlyArray<TreeNode>, id: string): number {
  let depth = 0;
  const seen = new Set<string>([id]);
  let parentId = nodes.find(n => n.id === id)?.parentId ?? null;
  // 最多数到分支总数，数据里互相成环时不会停下来
  while (parentId !== null && depth <= nodes.length) {
    depth += 1;
    if (seen.has(parentId)) break;
    seen.add(parentId);
    parentId = nodes.find(n => n.id === parentId)?.parentId ?? null;
  }
  return depth;
}

/** 按树的顺序排列：每个分支紧跟在它的上级后面。上级已不存在的分支排在最后 */
export function orderedTreeNodes(nodes: ReadonlyArray<TreeNode>): TreeNode[] {
  const byParent = new Map<string | null, TreeNode[]>();
  for (const n of nodes) {
    const list = byParent.get(n.parentId) ?? [];
    list.push(n);
    byParent.set(n.parentId, list);
  }
  const out: TreeNode[] = [];
  const seen = new Set<string>();
  const walk = (parentId: string | null) => {
    for (const n of byParent.get(parentId) ?? []) {
      if (seen.has(n.id)) continue;
      seen.add(n.id);
      out.push(n);
      walk(n.id);
    }
  };
  walk(null);
  // 数据损坏时（上级不存在或互相成环）剩下的分支也要能看到
  for (const n of nodes) if (!seen.has(n.id)) out.push(n);
  return out;
}

export function selectTreeNode(ws: TreeWorkspace, id: string): TreeWorkspace {
  return ws.nodes.some(n => n.id === id) ? { ...ws, selectedId: id } : ws;
}

export function renameTreeNode(ws: TreeWorkspace, id: string, text: string): TreeWorkspace {
  return { ...ws, nodes: ws.nodes.map(n => (n.id === id ? { ...n, text } : n)) };
}

/** 在选中的分支下添加一个下级分支；没有输入名称或没有可用的上级时不添加，返回 null */
export function addTreeNode(ws: TreeWorkspace, text: string, makeId: IdFactory = defaultId): TreeWorkspace | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const parent = ws.nodes.some(n => n.id === ws.selectedId) ? ws.selectedId : orderedTreeNodes(ws.nodes)[0]?.id;
  if (!parent) return null;
  const node: TreeNode = { id: makeId('n'), parentId: parent, text: trimmed };
  return { ...ws, nodes: [...ws.nodes, node], selectedId: node.id };
}

/** 删除一个分支和它下面的全部分支；树根不能删除 */
export function removeTreeNode(ws: TreeWorkspace, id: string): TreeWorkspace {
  if (!ws.nodes.some(n => n.id === id)) return ws;
  const root = orderedTreeNodes(ws.nodes)[0];
  if (root && root.id === id) return ws;
  const removed = new Set<string>([id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of ws.nodes) {
      if (n.parentId && removed.has(n.parentId) && !removed.has(n.id)) {
        removed.add(n.id);
        changed = true;
      }
    }
  }
  const nodes = ws.nodes.filter(n => !removed.has(n.id));
  const selectedId = removed.has(ws.selectedId) ? (nodes[0]?.id ?? ROOT_ID) : ws.selectedId;
  return { ...ws, nodes, selectedId };
}

/** 记下这个分支已经转成任务 */
export function markTreeNodeConverted(ws: TreeWorkspace, id: string): TreeWorkspace {
  return { ...ws, nodes: ws.nodes.map(n => (n.id === id ? { ...n, converted: true } : n)) };
}

export function convertedCount(nodes: ReadonlyArray<TreeNode>): number {
  return nodes.filter(n => n.converted).length;
}

/* ==================== 分栏填写 ==================== */

export function cardsInCol(ws: ColsWorkspace, col: string): ColCard[] {
  return ws.cards.filter(c => c.col === col);
}

/** 在某一栏里添加一条；内容为空时不添加，返回 null */
export function addCard(ws: ColsWorkspace, col: string, text: string, makeId: IdFactory = defaultId): ColsWorkspace | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  return { ...ws, cards: [...ws.cards, { id: makeId('c'), col, text: trimmed }] };
}

export function removeCard(ws: ColsWorkspace, id: string): ColsWorkspace {
  return { ...ws, cards: ws.cards.filter(c => c.id !== id) };
}

/* ==================== 格子 ==================== */

/** 格子的编号：第几行-第几列 */
export function zoneKey(row: number, col: number): string {
  return `${row}-${col}`;
}

/** 从格子编号读出行和列；不是有效的编号时返回 null */
export function parseZone(zone: string): { row: number; col: number } | null {
  const m = /^(\d+)-(\d+)$/.exec(zone);
  if (!m) return null;
  return { row: Number(m[1]), col: Number(m[2]) };
}

export function itemsInZone(items: ReadonlyArray<ZoneItem>, zone: string): ZoneItem[] {
  return items.filter(i => i.zone === zone);
}

export function addZoneItem(ws: ZonesWorkspace, text: string, makeId: IdFactory = defaultId): ZonesWorkspace | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const item: ZoneItem = { id: makeId('z'), text: trimmed, zone: '' };
  return { ...ws, items: [...ws.items, item], selectedId: item.id };
}

export function removeZoneItem(ws: ZonesWorkspace, id: string): ZonesWorkspace {
  const items = ws.items.filter(i => i.id !== id);
  return { ...ws, items, selectedId: ws.selectedId === id ? null : ws.selectedId };
}

export function selectZoneItem(ws: ZonesWorkspace, id: string | null): ZonesWorkspace {
  return { ...ws, selectedId: id };
}

/** 把一个事项放进格子（空表示拿出格子，暂不放入） */
export function moveZoneItem(ws: ZonesWorkspace, id: string, zone: string): ZonesWorkspace {
  if (!ws.items.some(i => i.id === id)) return ws;
  return { ...ws, items: ws.items.map(i => (i.id === id ? { ...i, zone } : i)) };
}

/* ==================== 逐项打分 ==================== */

export const SCORE_MIN = 1;
export const SCORE_MAX = 5;

export function setScore(ws: ScoreWorkspace, key: string, value: number): ScoreWorkspace {
  const n = clampScore(value);
  if (n === null) return ws;
  return { ...ws, scores: { ...ws.scores, [key]: n } };
}

export interface WeakestResult {
  /** 并列最弱的各项 */
  items: TemplateField[];
  score: number;
}

/** 得分最低的项（并列时一并返回）；还没有打分时返回 null */
export function weakestScores(ws: ScoreWorkspace, items: ReadonlyArray<TemplateField>): WeakestResult | null {
  let min = Infinity;
  for (const item of items) {
    const score = ws.scores[item.key];
    if (typeof score === 'number' && score < min) min = score;
  }
  if (!Number.isFinite(min)) return null;
  return { items: items.filter(i => ws.scores[i.key] === min), score: min };
}

/** 条形的宽度（百分比） */
export function scorePercent(score: number | undefined): number {
  return typeof score === 'number' ? Math.round(((score - SCORE_MIN) / (SCORE_MAX - SCORE_MIN)) * 100) : 0;
}

/* ==================== 逐行录入 ==================== */

/** 把输入的数字读出来；不是数字时返回 null（空也算没有填写） */
export function parseAmount(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** 用于计算的数值：没有填写或填写不正确时按 0 计 */
export function amountOf(text: string): number {
  return parseAmount(text) ?? 0;
}

export function addListRow(ws: ListWorkspace, makeId: IdFactory = defaultId): ListWorkspace {
  return { ...ws, rows: [...ws.rows, { id: makeId('g'), label: '', value: '' }] };
}

export function removeListRow(ws: ListWorkspace, id: string): ListWorkspace {
  return { ...ws, rows: ws.rows.filter(r => r.id !== id) };
}

export function updateListRow(ws: ListWorkspace, id: string, patch: Partial<Pick<ListRow, 'label' | 'value'>>): ListWorkspace {
  return { ...ws, rows: ws.rows.map(r => (r.id === id ? { ...r, ...patch } : r)) };
}

/** 按数量从大到小排列（80/20 分析要求从大到小）；数量相同的保持原来的先后 */
export function sortListRowsByValueDesc(ws: ListWorkspace): ListWorkspace {
  const rows = ws.rows.map((row, index) => ({ row, index }));
  rows.sort((a, b) => amountOf(b.row.value) - amountOf(a.row.value) || a.index - b.index);
  return { ...ws, rows: rows.map(x => x.row) };
}

export interface ParetoRow {
  id: string;
  label: string;
  value: number;
  /** 占比（0 到 100 的整数） */
  share: number;
  /** 累计占比（0 到 100 的整数） */
  cumulative: number;
  /** 是否属于先处理的几类（累计占比到八成左右为止） */
  focus: boolean;
}

export interface ParetoResult {
  rows: ParetoRow[];
  total: number;
  /** 先处理的类数 */
  focusCount: number;
  /** 先处理的几类合计占比；合计为 0 时为 null */
  focusShare: number | null;
}

/** 80/20 分析：按输入的顺序计算占比和累计占比，找出累计占比到八成左右的几类 */
export function computePareto(rows: ReadonlyArray<ListRow>): ParetoResult {
  const total = rows.reduce((sum, r) => sum + amountOf(r.value), 0);
  let running = 0;
  let focusCount = 0;
  let reached = false;
  const out: ParetoRow[] = rows.map((r, i) => {
    const value = amountOf(r.value);
    running += value;
    const cumulativeExact = total > 0 ? (running / total) * 100 : 0;
    if (!reached && value > 0 && cumulativeExact >= PARETO_THRESHOLD) {
      reached = true;
      focusCount = i + 1;
    }
    return {
      id: r.id, label: r.label, value,
      share: total > 0 ? Math.round((value / total) * 100) : 0,
      // 最后一行四舍五入后可能不是 100%，这里按 100% 显示
      cumulative: i === rows.length - 1 && total > 0 ? 100 : Math.round(cumulativeExact),
      focus: false,
    };
  });
  for (const row of out.slice(0, focusCount)) row.focus = true;
  const focusValue = out.slice(0, focusCount).reduce((sum, r) => sum + r.value, 0);
  return { rows: out, total, focusCount, focusShare: focusCount > 0 && total > 0 ? Math.round((focusValue / total) * 100) : null };
}

/** 累计占比达到这个数（百分比）的几类算作重点 */
export const PARETO_THRESHOLD = 80;

export interface BridgeRow {
  id: string;
  label: string;
  delta: number;
  /** 到这一项为止的累计值；没有填写期初值时为 null */
  cumulative: number | null;
}

export interface BridgeResult {
  opening: number | null;
  rows: BridgeRow[];
  /** 各项变动之和 */
  totalDelta: number;
  /** 期初值加上各项变动得到的期末值；没有填写期初值时为 null */
  computedClosing: number | null;
  /** 使用者填写的实际期末值（用来核对）；没有填写时为 null */
  statedClosing: number | null;
  /** 实际期末值减去计算得到的期末值；两者缺少任何一个时为 null */
  difference: number | null;
}

/** 保留六位小数，避免 0.1 + 0.2 这类的误差 */
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** 指标桥：从期初值开始逐项累计，并用填写的期末值核对各项影响之和 */
export function computeBridge(ws: Pick<ListWorkspace, 'rows' | 'opening' | 'closing'>): BridgeResult {
  const opening = parseAmount(ws.opening);
  let running = opening ?? 0;
  const rows: BridgeRow[] = ws.rows.map(r => {
    const delta = amountOf(r.value);
    let cumulative: number | null = null;
    if (opening !== null) {
      running = round6(running + delta);
      cumulative = running;
    }
    return { id: r.id, label: r.label, delta, cumulative };
  });
  const totalDelta = round6(rows.reduce((sum, r) => sum + r.delta, 0));
  const computedClosing = opening === null ? null : round6(opening + totalDelta);
  const statedClosing = parseAmount(ws.closing);
  return {
    opening, rows, totalDelta, computedClosing, statedClosing,
    difference: computedClosing !== null && statedClosing !== null ? round6(statedClosing - computedClosing) : null,
  };
}

/* ==================== 逐条自检 ==================== */

export function setCheck(ws: CheckWorkspace, key: string, value: boolean): CheckWorkspace {
  return { ...ws, checks: { ...ws.checks, [key]: value } };
}

/** 回答「是」的条数 */
export function countChecks(ws: CheckWorkspace, items: ReadonlyArray<{ key: string }>): { yes: number; total: number } {
  return { yes: items.filter(i => ws.checks[i.key] === true).length, total: items.length };
}

/* ==================== 文字摘要 ==================== */

const joinLabels = (labels: string[]) => labels.map(l => `「${l}」`).join('、');

/** 把填写的内容写成一段文字，用在记录列表和笔记的摘要里 */
export function workspaceSummary(ws: Workspace, spec: TemplateSpec): string {
  const parts: string[] = [];
  switch (ws.kind) {
    case 'form':
      for (const f of spec.kind === 'form' ? spec.fields : []) {
        const v = (ws.values[f.key] ?? '').trim();
        if (v) parts.push(`${f.label.replace(/（.*$/, '')}：${v}`);
      }
      break;
    case 'tree': {
      const ordered = orderedTreeNodes(ws.nodes);
      const root = ordered[0];
      if (root) parts.push(`${spec.kind === 'tree' ? spec.root : '问题'}：${root.text}`);
      const firstLevel = ordered.filter(n => n.parentId === root?.id).map(n => n.text);
      if (firstLevel.length > 0) parts.push(`第一层：${firstLevel.join('、')}`);
      parts.push(`共 ${Math.max(ws.nodes.length - 1, 0)} 个分支`);
      break;
    }
    case 'cols':
      for (const col of spec.kind === 'cols' ? spec.cols : []) {
        const texts = cardsInCol(ws, col.key).map(c => c.text).filter(Boolean);
        if (texts.length > 0) parts.push(`${col.label}：${texts.join('、')}`);
      }
      break;
    case 'zones': {
      if (spec.kind === 'zones') {
        spec.rows.forEach((rowLabel, ri) => spec.columns.forEach((colLabel, ci) => {
          const texts = itemsInZone(ws.items, zoneKey(ri, ci)).map(i => i.text);
          if (texts.length > 0) parts.push(`${rowLabel}·${colLabel}：${texts.join('、')}`);
        }));
      }
      const loose = itemsInZone(ws.items, '').map(i => i.text);
      if (loose.length > 0) parts.push(`还没有放进格子：${loose.join('、')}`);
      break;
    }
    case 'score':
      if (spec.kind === 'score') {
        const scored = spec.items.filter(i => typeof ws.scores[i.key] === 'number').map(i => `${i.label} ${ws.scores[i.key]} 分`);
        if (scored.length > 0) parts.push(scored.join('；'));
        const weakest = weakestScores(ws, spec.items);
        if (weakest) parts.push(`最弱：${joinLabels(weakest.items.map(i => i.label))}（${weakest.score} 分）`);
      }
      break;
    case 'list':
      if (ws.mode === 'pct') {
        const result = computePareto(ws.rows);
        parts.push(ws.rows.filter(r => r.label.trim()).map(r => `${r.label} ${r.value.trim()}`).join('；'));
        if (result.focusCount > 0) parts.push(`前 ${result.focusCount} 类累计占 ${result.focusShare}%`);
      } else {
        const result = computeBridge(ws);
        if (result.opening !== null) parts.push(`期初 ${result.opening}`);
        parts.push(`变动 ${ws.rows.length} 项，合计 ${result.totalDelta}`);
        if (result.computedClosing !== null) parts.push(`期末 ${result.computedClosing}`);
      }
      break;
    case 'check':
      if (spec.kind === 'check') {
        const { yes, total } = countChecks(ws, spec.items);
        parts.push(`回答「是」${yes} / ${total} 条`);
      }
      break;
  }
  return parts.join('；');
}

/* ==================== 从保存的记录里读回 ==================== */

/**
 * 把记录里保存的数据读成操作数据。只保留与这个模型的模版相符、格式正确的部分，
 * 其余的丢弃，保证读出来的内容一定可以显示；数据完全不是操作数据时返回 null。
 */
export function readWorkspace(value: unknown, spec: TemplateSpec): Workspace | null {
  if (!isRecord(value) || typeof value.kind !== 'string') return null;
  switch (spec.kind) {
    case 'form': {
      if (!isRecord(value.values)) return null;
      const values: Record<string, string> = {};
      for (const [k, v] of Object.entries(value.values)) values[k] = str(v);
      return { kind: 'form', values };
    }
    case 'tree': {
      if (!Array.isArray(value.nodes)) return null;
      const nodes: TreeNode[] = [];
      for (const n of value.nodes) {
        if (!isRecord(n) || typeof n.text !== 'string' || typeof n.id !== 'string') continue;
        nodes.push({ id: n.id, parentId: typeof n.parentId === 'string' ? n.parentId : null, text: n.text, ...(n.converted === true ? { converted: true } : {}) });
      }
      if (nodes.length === 0) return null;
      // 保持保存时的顺序；一个树根都没有时，把第一个分支当作树根
      if (!nodes.some(n => n.parentId === null)) nodes[0] = { ...nodes[0], parentId: null };
      const selectedId = typeof value.selectedId === 'string' && nodes.some(n => n.id === value.selectedId) ? value.selectedId : nodes[0].id;
      return { kind: 'tree', nodes, selectedId };
    }
    case 'cols': {
      if (!Array.isArray(value.cards)) return null;
      const cards: ColCard[] = [];
      for (const c of value.cards) {
        if (!isRecord(c) || typeof c.text !== 'string') continue;
        cards.push({ id: typeof c.id === 'string' ? c.id : defaultId('c'), col: str(c.col), text: c.text });
      }
      return { kind: 'cols', cards };
    }
    case 'zones': {
      if (!Array.isArray(value.items)) return null;
      const items: ZoneItem[] = [];
      for (const i of value.items) {
        if (!isRecord(i) || typeof i.text !== 'string') continue;
        items.push({ id: typeof i.id === 'string' ? i.id : defaultId('z'), text: i.text, zone: str(i.zone) });
      }
      return { kind: 'zones', items, selectedId: typeof value.selectedId === 'string' && items.some(i => i.id === value.selectedId) ? value.selectedId : null };
    }
    case 'score': {
      if (!isRecord(value.scores)) return null;
      const scores: Record<string, number> = {};
      for (const [k, v] of Object.entries(value.scores)) {
        const n = clampScore(v);
        if (n !== null) scores[k] = n;
      }
      return { kind: 'score', scores };
    }
    case 'list': {
      if (!Array.isArray(value.rows)) return null;
      const rows: ListRow[] = [];
      for (const r of value.rows) {
        if (!isRecord(r)) continue;
        rows.push({ id: typeof r.id === 'string' ? r.id : defaultId('g'), label: str(r.label), value: str(r.value) });
      }
      return { kind: 'list', mode: spec.mode, rows, opening: str(value.opening), closing: str(value.closing) };
    }
    case 'check': {
      if (!isRecord(value.checks)) return null;
      const checks: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(value.checks)) checks[k] = v === true;
      return { kind: 'check', checks };
    }
  }
}
