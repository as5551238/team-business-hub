/**
 * 模版库 · 「模型使用」的操作区
 *
 * 按模型的模版提供七种界面：分项填写、逐层添加分支、分栏填写、格子、逐项打分、逐行录入、逐条自检。
 * 这里只负责显示和收集操作，数据的增删和计算都调用 lib/templateOps.ts 里的纯函数。
 * 查看已保存的分析记录时，用只读方式显示同一套界面。
 */
import { useId, useState, type KeyboardEvent } from 'react';
import { cn } from '@/lib/utils';
import type { TemplateSpec } from '@/lib/templateLibrary';
import {
  PARETO_THRESHOLD, SCORE_MAX, SCORE_MIN,
  addCard, addListRow, addTreeNode, addZoneItem, cardsInCol, computeBridge, computePareto, convertedCount, countChecks,
  itemsInZone, markTreeNodeConverted, moveZoneItem, nodeDepth, orderedTreeNodes, parseAmount, parseZone,
  removeCard, removeListRow, removeTreeNode, removeZoneItem, renameTreeNode, scorePercent, selectTreeNode, selectZoneItem,
  setCheck, setFormValue, setScore, sortListRowsByValueDesc, updateListRow, weakestScores, zoneKey,
  type CheckWorkspace, type ColsWorkspace, type FormWorkspace, type ListWorkspace, type ScoreWorkspace,
  type TreeNode, type TreeWorkspace, type Workspace, type ZonesWorkspace,
} from '@/lib/templateOps';
import {
  TPL_BUTTON_ICON, TPL_BUTTON_SECONDARY, TPL_COL_GRID, TPL_INPUT, TPL_LABEL, TPL_NOTE_INFO, TPL_NOTE_OK, TPL_NOTE_WARN,
  TPL_TEXTAREA, TPL_ZONE_GRID,
} from './templateStyles';

export interface EngineProps {
  spec: TemplateSpec;
  workspace: Workspace;
  onChange: (next: Workspace) => void;
  /** 只读：用来查看已经保存的分析记录 */
  readOnly: boolean;
  /** 只是改变选中项（没有改动内容）时调用；没有提供时与 onChange 相同 */
  onSelect?: (next: Workspace) => void;
}

type FormSpec = Extract<TemplateSpec, { kind: 'form' }>;
type TreeSpec = Extract<TemplateSpec, { kind: 'tree' }>;
type ColsSpec = Extract<TemplateSpec, { kind: 'cols' }>;
type ZonesSpec = Extract<TemplateSpec, { kind: 'zones' }>;
type ScoreSpec = Extract<TemplateSpec, { kind: 'score' }>;
type ListSpec = Extract<TemplateSpec, { kind: 'list' }>;
type CheckSpec = Extract<TemplateSpec, { kind: 'check' }>;

type Change = EngineProps['onChange'];

/** 是否是「按回车确认」：中文输入法选字时按的回车不算 */
function isConfirmEnter(e: KeyboardEvent<HTMLElement>): boolean {
  return e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229;
}

/** 数字去掉多余的零：26.0 显示为 26 */
function fmt(n: number): string {
  return Number(n.toFixed(6)).toString();
}

function EmptyContent() {
  return <p className="text-sm text-muted-foreground">这条记录的内容与模型的模版对不上，无法显示。</p>;
}

/** 按模版的种类显示对应的界面 */
export function TemplateEngine({ spec, workspace, onChange, onSelect, readOnly, onConvertBranch }: EngineProps & { onConvertBranch?: (node: TreeNode) => boolean }) {
  // 模版和数据的种类对不上时（不应发生），各界面按空白处理
  const ws = workspace.kind === spec.kind ? workspace : null;
  switch (spec.kind) {
    case 'form': return <FormEngine spec={spec} workspace={ws as FormWorkspace | null} onChange={onChange} readOnly={readOnly} />;
    case 'tree': return <TreeEngine spec={spec} workspace={ws as TreeWorkspace | null} onChange={onChange} onSelect={onSelect} readOnly={readOnly} onConvert={onConvertBranch} />;
    case 'cols': return <ColsEngine spec={spec} workspace={ws as ColsWorkspace | null} onChange={onChange} readOnly={readOnly} />;
    case 'zones': return <ZonesEngine spec={spec} workspace={ws as ZonesWorkspace | null} onChange={onChange} onSelect={onSelect} readOnly={readOnly} />;
    case 'score': return <ScoreEngine spec={spec} workspace={ws as ScoreWorkspace | null} onChange={onChange} readOnly={readOnly} />;
    case 'list': return <ListEngine spec={spec} workspace={ws as ListWorkspace | null} onChange={onChange} readOnly={readOnly} />;
    case 'check': return <CheckEngine spec={spec} workspace={ws as CheckWorkspace | null} onChange={onChange} readOnly={readOnly} />;
  }
}

/* ==================== 分项填写 ==================== */

function FormEngine({ spec, workspace: data, onChange, readOnly }: { spec: FormSpec; workspace: FormWorkspace | null; onChange: Change; readOnly: boolean }) {
  const id = useId();
  if (!data) return <EmptyContent />;
  // 赋给常量后，下面各个函数里的类型才是确定的
  const workspace = data;
  return (
    <div className="space-y-4" data-testid="form">
      {spec.fields.map(f => (
        <div key={f.key} className="min-w-0">
          <label className={TPL_LABEL} htmlFor={`${id}-${f.key}`}>{f.label}</label>
          <textarea
            id={`${id}-${f.key}`}
            className={TPL_TEXTAREA}
            placeholder={f.hint}
            value={workspace.values[f.key] ?? ''}
            readOnly={readOnly}
            onChange={e => onChange(setFormValue(workspace, f.key, e.target.value))}
            data-testid={`f-${f.key}`}
          />
        </div>
      ))}
    </div>
  );
}

/* ==================== 逐层添加分支 ==================== */

interface TreeEngineProps {
  spec: TreeSpec;
  workspace: TreeWorkspace | null;
  onChange: Change;
  readOnly: boolean;
  /** 提供后，分支上出现「转成任务」；返回 true 表示已经生成任务 */
  onConvert?: (node: TreeNode) => boolean;
  onSelect?: EngineProps['onSelect'];
}

function TreeEngine({ spec, workspace: data, onChange, onSelect, readOnly, onConvert }: TreeEngineProps) {
  const [text, setText] = useState('');
  const rootInputId = useId();
  if (!data) return <EmptyContent />;
  // 赋给常量后，下面各个函数里的类型才是确定的
  const workspace = data;
  const ordered = orderedTreeNodes(workspace.nodes);
  const root = ordered[0];
  const converted = convertedCount(workspace.nodes);
  // 选中分支只是换一个操作对象，不算改动了草稿
  const select = (next: Workspace) => (onSelect ? onSelect(next) : onChange(next));

  function add() {
    const next = addTreeNode(workspace, text);
    if (!next) return;
    onChange(next);
    setText('');
  }

  return (
    <div className="space-y-3" data-testid="tree">
      <div className="min-w-0">
        <label className={TPL_LABEL} htmlFor={readOnly ? undefined : rootInputId}>{spec.root}</label>
        {readOnly ? (
          <p className="text-sm break-words" data-testid="tree-root-text">{root?.text}</p>
        ) : (
          <input
            id={rootInputId}
            className={TPL_INPUT}
            value={root?.text ?? ''}
            placeholder={spec.root}
            onChange={e => root && onChange(renameTreeNode(workspace, root.id, e.target.value))}
            data-testid="tree-root"
          />
        )}
      </div>

      <div className="space-y-1">
        {ordered.map(node => {
          const depth = nodeDepth(workspace.nodes, node.id);
          const selected = workspace.selectedId === node.id;
          const isRoot = node.id === root?.id;
          return (
            <div
              key={node.id}
              className={cn('flex flex-wrap items-center gap-1.5 rounded-lg border px-2 py-1.5 min-w-0', selected ? 'border-primary bg-primary/5' : 'border-border/70')}
              style={{ marginLeft: `${Math.min(depth, 5) * 14}px` }}
              data-testid={`tree-node-${node.id}`}
            >
              <button
                type="button"
                className={cn('min-h-9 min-w-9 px-2 rounded-md text-xs whitespace-nowrap shrink-0', selected ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted')}
                onClick={() => select(selectTreeNode(workspace, node.id))}
                aria-pressed={selected}
                aria-label={selected ? `已选中分支：${node.text}` : `选中分支：${node.text}`}
                data-testid={`tree-select-${node.id}`}
              >
                {selected ? '已选中' : '选中'}
              </button>
              {readOnly ? (
                <span className="flex-1 min-w-[120px] text-sm break-words py-1.5">
                  {node.text}
                  {node.converted && <span className="ml-2 text-xs text-muted-foreground">（已转成任务）</span>}
                </span>
              ) : (
                <input
                  className={cn(TPL_INPUT, 'flex-1 min-w-[120px] py-1.5')}
                  value={node.text}
                  aria-label="分支名称"
                  onFocus={() => select(selectTreeNode(workspace, node.id))}
                  onChange={e => onChange(renameTreeNode(workspace, node.id, e.target.value))}
                />
              )}
              {!readOnly && !isRoot && (
                <>
                  {onConvert && (
                    <button
                      type="button"
                      className={TPL_BUTTON_SECONDARY}
                      disabled={node.converted}
                      onClick={() => { if (onConvert(node)) onChange(markTreeNodeConverted(workspace, node.id)); }}
                      data-testid={`tree-task-${node.id}`}
                    >
                      {node.converted ? '已转成任务' : '转成任务'}
                    </button>
                  )}
                  <button type="button" className={TPL_BUTTON_SECONDARY} onClick={() => onChange(removeTreeNode(workspace, node.id))} aria-label={`删除分支：${node.text}`} data-testid={`tree-del-${node.id}`}>
                    删除
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>

      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            className={cn(TPL_INPUT, 'flex-1 min-w-[150px]')}
            placeholder="新分支的名称"
            aria-label="新分支的名称"
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (isConfirmEnter(e)) { e.preventDefault(); add(); } }}
            data-testid="tree-new"
          />
          <button type="button" className={TPL_BUTTON_SECONDARY} onClick={add} data-testid="tree-add">添加到选中的分支下</button>
        </div>
      )}

      <div className={TPL_NOTE_INFO} data-testid="tree-hint">
        自查（MECE）：同一层的分支是否互相重叠？合起来是否有遗漏？
        {converted > 0 && ` 已把 ${converted} 个分支转成任务。`}
      </div>
    </div>
  );
}

/* ==================== 分栏填写 ==================== */

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className={TPL_BUTTON_ICON} onClick={onClick} aria-label={label}>
      <span aria-hidden="true">×</span>
    </button>
  );
}

function ColsEngine({ spec, workspace: data, onChange, readOnly }: { spec: ColsSpec; workspace: ColsWorkspace | null; onChange: Change; readOnly: boolean }) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  if (!data) return <EmptyContent />;
  // 赋给常量后，下面各个函数里的类型才是确定的
  const workspace = data;

  function add(col: string, text: string) {
    const next = addCard(workspace, col, text);
    if (!next) return;
    onChange(next);
    setDrafts(d => ({ ...d, [col]: '' }));
  }

  return (
    <div className="space-y-2">
      <div className={TPL_COL_GRID[spec.cols.length] ?? TPL_COL_GRID[3]} data-testid="cols">
        {spec.cols.map(col => {
          const cards = cardsInCol(workspace, col.key);
          return (
            <div key={col.key} className="min-w-0 rounded-lg border border-border bg-muted/20 p-2" data-testid={`col-${col.key}`}>
              <div className="text-sm font-semibold break-words">{col.label}</div>
              <div className="text-xs text-muted-foreground break-words">{col.hint}</div>
              <div className="mt-2 space-y-1.5">
                {cards.length === 0 && <div className="text-xs text-muted-foreground/70 px-1 py-1">{readOnly ? '没有填写' : '还没有内容'}</div>}
                {cards.map(card => (
                  <div key={card.id} className="flex items-center gap-1.5 rounded-md border border-border bg-card pl-2 pr-1 text-sm">
                    <span className="flex-1 min-w-0 break-words py-1.5">{card.text}</span>
                    {!readOnly && <RemoveButton label={`删除：${card.text}`} onClick={() => onChange(removeCard(workspace, card.id))} />}
                  </div>
                ))}
              </div>
              {!readOnly && (
                <input
                  className={cn(TPL_INPUT, 'mt-2')}
                  placeholder="添加一项，按回车添加"
                  aria-label={`在「${col.label}」里添加一项`}
                  value={drafts[col.key] ?? ''}
                  onChange={e => setDrafts(d => ({ ...d, [col.key]: e.target.value }))}
                  onKeyDown={e => { if (isConfirmEnter(e)) { e.preventDefault(); add(col.key, drafts[col.key] ?? ''); } }}
                  data-testid={`col-new-${col.key}`}
                />
              )}
            </div>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground break-words">在某一栏里输入文字后按回车添加。{readOnly ? '' : '点条目右边的 × 可以删除。'}</p>
    </div>
  );
}

/* ==================== 格子 ==================== */

function zoneLabel(spec: ZonesSpec, zone: string): string {
  const pos = parseZone(zone);
  return pos ? `${spec.rows[pos.row]} · ${spec.columns[pos.col]}` : '';
}

function ZonesEngine({ spec, workspace: data, onChange, onSelect, readOnly }: { spec: ZonesSpec; workspace: ZonesWorkspace | null; onChange: Change; onSelect?: EngineProps['onSelect']; readOnly: boolean }) {
  const [text, setText] = useState('');
  if (!data) return <EmptyContent />;
  // 赋给常量后，下面各个函数里的类型才是确定的
  const workspace = data;
  const selected = workspace.items.find(i => i.id === workspace.selectedId) ?? null;
  const select = (next: Workspace) => (onSelect ? onSelect(next) : onChange(next));

  function place(row: number, col: number) {
    if (!selected) return;
    onChange(moveZoneItem(workspace, selected.id, zoneKey(row, col)));
  }

  function add() {
    const next = addZoneItem(workspace, text);
    if (!next) return;
    onChange(next);
    setText('');
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_220px] gap-3">
      <div className={TPL_ZONE_GRID[spec.columns.length] ?? TPL_ZONE_GRID[2]} data-testid="zones">
        {spec.rows.map((rowLabel, ri) => spec.columns.map((colLabel, ci) => (
          <button
            type="button"
            key={`${ri}-${ci}`}
            className={cn(
              'min-h-[88px] min-w-0 rounded-lg border p-2 text-left align-top transition-colors break-words',
              readOnly
                ? 'cursor-default border-border bg-muted/20'
                : 'border-dashed border-slate-300 bg-slate-50 hover:border-primary hover:bg-blue-50 dark:border-slate-600 dark:bg-slate-900 dark:hover:border-primary dark:hover:bg-blue-950',
            )}
            onClick={() => place(ri, ci)}
            disabled={readOnly}
            aria-label={`把选中的事项放进：${rowLabel}·${colLabel}`}
            data-testid={`zone-${ri}-${ci}`}
          >
            <span className="block text-xs text-muted-foreground">{rowLabel} · {colLabel}</span>
            {itemsInZone(workspace.items, zoneKey(ri, ci)).map(item => (
              <span key={item.id} className="mt-1 block rounded-md border border-slate-200 bg-card px-2 py-1 text-xs break-words dark:border-slate-600">{item.text}</span>
            ))}
          </button>
        )))}
      </div>

      <div className="min-w-0 order-first md:order-last">
        <div className="text-xs text-muted-foreground">{readOnly ? '事项' : '事项：先选中一项，再点击格子'}</div>
        <div className="mt-1.5 space-y-1.5">
          {workspace.items.length === 0 && <div className="text-xs text-muted-foreground/70">{readOnly ? '没有填写' : '还没有事项，在下面添加。'}</div>}
          {workspace.items.map(item => {
            const active = workspace.selectedId === item.id;
            const where = item.zone ? zoneLabel(spec, item.zone) : '';
            return (
              <div key={item.id} className={cn('flex items-center gap-1 pl-1 rounded-md border text-sm', active ? 'border-violet-500 bg-violet-50 dark:bg-violet-950' : 'border-border bg-card')}>
                <button
                  type="button"
                  className="min-h-9 min-w-0 flex-1 text-left rounded px-2 py-1 break-words disabled:cursor-default"
                  onClick={() => select(selectZoneItem(workspace, item.id))}
                  disabled={readOnly}
                  aria-pressed={active}
                  data-testid={`zitem-${item.id}`}
                >
                  {item.text}
                  {where && <span className="block text-xs text-muted-foreground">已放入：{where}</span>}
                </button>
                {!readOnly && <RemoveButton label={`移除事项：${item.text}`} onClick={() => onChange(removeZoneItem(workspace, item.id))} />}
              </div>
            );
          })}
        </div>
        {!readOnly && (
          <div className="mt-2 flex gap-2">
            <input
              className={TPL_INPUT}
              placeholder="添加事项"
              aria-label="新事项的名称"
              value={text}
              onChange={e => setText(e.target.value)}
              onKeyDown={e => { if (isConfirmEnter(e)) { e.preventDefault(); add(); } }}
              data-testid="zone-new"
            />
            <button type="button" className={TPL_BUTTON_SECONDARY} onClick={add} data-testid="zone-add">添加</button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ==================== 逐项打分 ==================== */

function ScoreEngine({ spec, workspace: data, onChange, readOnly }: { spec: ScoreSpec; workspace: ScoreWorkspace | null; onChange: Change; readOnly: boolean }) {
  if (!data) return <EmptyContent />;
  // 赋给常量后，下面各个函数里的类型才是确定的
  const workspace = data;
  const weakest = weakestScores(workspace, spec.items);
  const scale = Array.from({ length: SCORE_MAX - SCORE_MIN + 1 }, (_, i) => SCORE_MIN + i);
  return (
    <div className="space-y-4" data-testid="score">
      {spec.items.map(item => {
        const score = workspace.scores[item.key];
        return (
          <div key={item.key} className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-sm font-medium">{item.label}</span>
              <span className="text-xs text-muted-foreground">{item.hint}</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
              <div role="radiogroup" aria-label={`${item.label}的得分`} className="flex gap-1">
                {scale.map(n => (
                  <button
                    type="button"
                    key={n}
                    role="radio"
                    aria-checked={score === n}
                    disabled={readOnly}
                    className={cn('w-9 h-9 rounded-lg border text-sm font-medium transition-colors disabled:cursor-default', score === n ? 'border-primary bg-primary/10 text-primary' : 'border-border text-foreground hover:bg-muted')}
                    onClick={() => onChange(setScore(workspace, item.key, n))}
                    data-testid={`score-${item.key}-${n}`}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 flex-1 min-w-[150px]">
                <div className="h-2.5 flex-1 rounded-full bg-primary/15 overflow-hidden" aria-hidden="true">
                  <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${scorePercent(score)}%` }} />
                </div>
                <span className="w-12 shrink-0 text-right text-sm tabular-nums text-muted-foreground" data-testid={`scorev-${item.key}`}>{score ?? '未评分'}</span>
              </div>
            </div>
          </div>
        );
      })}
      <div className={weakest ? TPL_NOTE_WARN : TPL_NOTE_INFO} data-testid="weakest">
        {weakest
          ? `最弱的一项${weakest.items.length > 1 ? '（有并列）' : ''}：${weakest.items.map(i => i.label).join('、')}（${weakest.items.length > 1 ? '各 ' : ''}${weakest.score} 分）`
          : '还没有打分。给每一项选 1 到 5 分后，这里会显示最弱的一项。'}
      </div>
    </div>
  );
}

/* ==================== 逐行录入 ==================== */

function ListEngine({ spec, workspace: data, onChange, readOnly }: { spec: ListSpec; workspace: ListWorkspace | null; onChange: Change; readOnly: boolean }) {
  if (!data) return <EmptyContent />;
  // 赋给常量后，下面各个函数里的类型才是确定的
  const workspace = data;
  const [labelCol, valueCol] = spec.columns;
  const isSum = spec.mode === 'sum';
  const pareto = isSum ? null : computePareto(workspace.rows);
  const bridge = isSum ? computeBridge(workspace) : null;

  return (
    <div className="space-y-3" data-testid="list">
      {isSum && (
        <div className="min-w-0">
          <label className={TPL_LABEL} htmlFor="tpl-list-opening">期初值</label>
          <input
            id="tpl-list-opening"
            className={cn(TPL_INPUT, 'sm:max-w-[220px]')}
            inputMode="decimal"
            placeholder="例如：20"
            value={workspace.opening}
            readOnly={readOnly}
            onChange={e => onChange({ ...workspace, opening: e.target.value })}
            data-testid="list-opening"
          />
        </div>
      )}

      <div className="space-y-2">
        {workspace.rows.length === 0 && <div className="text-xs text-muted-foreground">{readOnly ? '没有填写' : '还没有录入。点「添加一行」开始。'}</div>}
        {workspace.rows.map((row, i) => {
          const invalid = row.value.trim() !== '' && parseAmount(row.value) === null;
          let computed: string;
          let focus = false;
          if (isSum) {
            const r = bridge?.rows[i];
            computed = r && r.cumulative !== null ? `累计 ${fmt(r.cumulative)}` : '填写期初值后显示累计';
          } else {
            const r = pareto?.rows[i];
            computed = r ? `占比 ${r.share}% · 累计 ${r.cumulative}%` : '';
            focus = r?.focus === true;
          }
          return (
            <div key={row.id} className="rounded-lg border border-border p-2 space-y-1.5" data-testid={`list-row-${i}`}>
              <div className="flex gap-2">
                <input
                  className={TPL_INPUT}
                  aria-label={labelCol}
                  placeholder={labelCol}
                  value={row.label}
                  readOnly={readOnly}
                  onChange={e => onChange(updateListRow(workspace, row.id, { label: e.target.value }))}
                />
                <input
                  className={cn(TPL_INPUT, 'w-24 shrink-0')}
                  aria-label={valueCol}
                  placeholder={valueCol}
                  inputMode="decimal"
                  value={row.value}
                  readOnly={readOnly}
                  onChange={e => onChange(updateListRow(workspace, row.id, { value: e.target.value }))}
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="min-w-0 break-words" data-testid={`run-${i}`}>
                  {computed}
                  {focus && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-amber-700 dark:bg-amber-950 dark:text-amber-300">先处理</span>}
                  {invalid && <span className="ml-2 text-red-600">数字填写得不正确，计算时按 0 计</span>}
                </span>
                {!readOnly && <RemoveButton label="删除这一行" onClick={() => onChange(removeListRow(workspace, row.id))} />}
              </div>
            </div>
          );
        })}
      </div>

      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={TPL_BUTTON_SECONDARY} onClick={() => onChange(addListRow(workspace))} data-testid="list-add">添加一行</button>
          {!isSum && (
            <button type="button" className={TPL_BUTTON_SECONDARY} onClick={() => onChange(sortListRowsByValueDesc(workspace))} data-testid="list-sort">按数量从大到小排序</button>
          )}
        </div>
      )}

      {!isSum && pareto && (
        <div className={TPL_NOTE_INFO} data-testid="pareto-summary">
          {pareto.total === 0
            ? '录入数量后，这里会算出占比和累计占比。'
            : `合计 ${fmt(pareto.total)}。${pareto.focusCount > 0 ? `前 ${pareto.focusCount} 类累计占 ${pareto.focusShare}%，建议先处理这几类。` : `还没有累计占比达到 ${PARETO_THRESHOLD}% 的类别。`}`}
        </div>
      )}

      {isSum && bridge && (
        <div className="space-y-2">
          <div className={TPL_NOTE_INFO} data-testid="bridge-summary">
            {bridge.opening === null || bridge.computedClosing === null
              ? '填写期初值后，这里会逐项累计并算出期末值。'
              : <>期初 {fmt(bridge.opening)}，各项变动合计 {bridge.totalDelta >= 0 ? '+' : ''}{fmt(bridge.totalDelta)}，计算得到的期末值为 <span className="font-semibold" data-testid="bridge-computed">{fmt(bridge.computedClosing)}</span>。</>}
          </div>
          <div className="min-w-0">
            <label className={TPL_LABEL} htmlFor="tpl-list-stated">实际期末值（选填，用来核对各项影响之和）</label>
            <input
              id="tpl-list-stated"
              className={cn(TPL_INPUT, 'sm:max-w-[220px]')}
              inputMode="decimal"
              placeholder="例如：26"
              value={workspace.closing}
              readOnly={readOnly}
              onChange={e => onChange({ ...workspace, closing: e.target.value })}
              data-testid="list-stated"
            />
          </div>
          {bridge.difference !== null && (
            <div className={bridge.difference === 0 ? TPL_NOTE_OK : TPL_NOTE_WARN} data-testid="bridge-check">
              {bridge.difference === 0
                ? '核对：期初值加上各项变动，与实际期末值一致。'
                : `核对：计算得到的期末值与实际期末值相差 ${fmt(Math.abs(bridge.difference))}，请检查是否有遗漏或重复的变动项。`}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ==================== 逐条自检 ==================== */

function CheckEngine({ spec, workspace: data, onChange, readOnly }: { spec: CheckSpec; workspace: CheckWorkspace | null; onChange: Change; readOnly: boolean }) {
  if (!data) return <EmptyContent />;
  // 赋给常量后，下面各个函数里的类型才是确定的
  const workspace = data;
  const { yes, total } = countChecks(workspace, spec.items);
  return (
    <div className="space-y-1" data-testid="check">
      {spec.items.map(item => (
        <label key={item.key} className="flex min-h-9 items-start gap-2.5 rounded-lg px-2 py-2 text-sm hover:bg-muted/50 cursor-pointer break-words">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
            checked={workspace.checks[item.key] === true}
            disabled={readOnly}
            onChange={e => onChange(setCheck(workspace, item.key, e.target.checked))}
            data-testid={`chk-${item.key}`}
          />
          <span className="min-w-0">{item.label}</span>
        </label>
      ))}
      <div className={TPL_NOTE_INFO} data-testid="yes-count">回答「是」：{yes} / {total} 条</div>
    </div>
  );
}
