/**
 * 方法面板：显示在项目详情里——这个项目用哪种方法做、做到哪一步、还差什么才算闭环
 *
 * - 还没有使用方法：选一种方法（下拉 + 确认），或展开「浏览方法库」查看全部方法
 * - 已经使用了方法：方法名称和适用场景、可勾选的步骤清单、闭环检查、「标记为已闭环」
 * - 进度只保存在本设备（见 lib/projectMethods），不进全局 store、不上云
 * - 伙伴的提示（只提示、不自己行动，做了什么由本人决定）：
 *   - 使用 8D 时，D4「根因分析」完成后有「复核助手」提示，面板末尾有「横向展开」
 *   - 不论是否使用了方法，面板末尾都有「跟踪：SPC 控制图」（见 SpcCard）
 */
import { Fragment, useMemo, useState } from 'react';
import { BookOpen, Check, CheckCircle2, ChevronDown, ClipboardList, Layers, Library, Lightbulb, PanelLeftClose, X } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { cn } from '@/lib/utils';
import { Section } from '@/components/detail-shared';
import {
  METHODS, TOOLS, METHOD_STAGES, getMethod, needsShare, closureConditions, isEightD, isStepDone,
  METHOD_8D_ROOT_CAUSE_CODE,
  type Method,
} from '@/lib/methods';
import {
  applyMethod, clearMethod, closeProject, getMethodState, isClosedState, markShared, toggleStep,
  setReviewNote, markReviewDismissed, markSpreadGenerated, preventionTaskPayload, todayKey,
  type ProjectMethodState,
} from '@/lib/projectMethods';
import { findSimilarProjects } from '@/lib/spread';
import { SpcCard } from '@/components/projects/SpcCard';

const SELECT = 'w-full border border-border rounded-lg px-3 py-2 text-sm bg-card focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary';

const CHECKED_BOX = 'bg-green-600 border-green-600 text-white';
const UNCHECKED_BOX = 'border-muted-foreground/40 bg-card text-transparent';

/** 「适用场景：……」这样的一行说明 */
function Info({ label, text }: { label: string; text: string }) {
  return (
    <p className="text-xs leading-relaxed mt-1.5">
      <span className="text-muted-foreground">{label}：</span>{text}
    </p>
  );
}

/** 勾选框图标（方框）和闭环检查图标（圆圈）共用 */
function Mark({ met, round }: { met: boolean; round?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'w-4 h-4 shrink-0 flex items-center justify-center border',
        round ? 'rounded-full' : 'rounded',
        met ? CHECKED_BOX : UNCHECKED_BOX,
      )}
    >
      <Check size={11} strokeWidth={3} />
    </span>
  );
}

/** 项目还没有使用方法：选一种方法，或浏览方法库 */
function MethodPicker({ projectId, onApplied }: { projectId: string; onApplied: (state: ProjectMethodState) => void }) {
  const [pick, setPick] = useState('');
  const [browseOpen, setBrowseOpen] = useState(false);
  const picked = getMethod(pick);

  const startMethod = (methodId: string) => {
    const next = applyMethod(projectId, methodId);
    if (next) onApplied(next);
  };

  return (
    <div className="p-4 sm:p-5 space-y-4">
      <div>
        <div className="text-sm font-semibold">这个项目还没有使用方法</div>
        <p className="text-xs text-muted-foreground mt-1 leading-relaxed">选一种方法，按照步骤把项目做完，最后闭环。</p>
      </div>

      <div>
        <label htmlFor="method-picker-select" className="block text-sm font-medium mb-1">选一种方法</label>
        <div className="flex gap-2">
          <select id="method-picker-select" className={cn(SELECT, 'flex-1 min-w-0')} value={pick} onChange={e => setPick(e.target.value)}>
            <option value="">请选择</option>
            {METHODS.map(method => <option key={method.id} value={method.id}>{method.name}（{method.stage}）</option>)}
          </select>
          <button
            type="button"
            disabled={!picked}
            onClick={() => pick && startMethod(pick)}
            className="inline-flex items-center gap-1 text-sm font-medium px-3 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Check size={14} /> 确认
          </button>
        </div>
        {picked && (
          <div className="mt-2 rounded-lg bg-muted/40 px-3 py-2">
            <Info label="适用场景" text={picked.when} />
            <Info label="约需时间" text={picked.about} />
            <Info label="产出" text={picked.output} />
          </div>
        )}
      </div>

      {/* 浏览方法库：折叠区域，按四个环节分组 */}
      <div className="rounded-lg border border-border">
        <button
          type="button"
          aria-expanded={browseOpen}
          onClick={() => setBrowseOpen(!browseOpen)}
          className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-sm font-medium rounded-lg hover:bg-muted/50 transition-colors"
        >
          <span className="flex items-center gap-1.5"><BookOpen size={15} className="text-primary" />浏览方法库</span>
          <ChevronDown size={15} className={cn('text-muted-foreground transition-transform', browseOpen && 'rotate-180')} />
        </button>
        {browseOpen && (
          <div className="border-t border-border px-3 py-3 space-y-4">
            {METHOD_STAGES.map(stage => (
              <div key={stage}>
                <div className="text-xs font-semibold text-muted-foreground mb-2">{stage}</div>
                <ul className="space-y-2">
                  {TOOLS.filter(tool => tool.stage === stage).map(tool => {
                    const methodId = tool.methodId;
                    return (
                      <li key={tool.id} className="rounded-lg bg-muted/40 px-3 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium">{tool.name}</span>
                          {methodId && (
                            <button
                              type="button"
                              onClick={() => startMethod(methodId)}
                              className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-md border border-primary/30 bg-card text-primary hover:bg-primary/10 transition-colors shrink-0"
                            >
                              用到此项目
                            </button>
                          )}
                        </div>
                        <Info label="适用场景" text={tool.when} />
                        <Info label="约需时间" text={tool.about} />
                        <Info label="产出" text={tool.output} />
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            <p className="text-xs text-muted-foreground leading-relaxed">带「用到此项目」的方法可以直接在这个项目里按步骤推进。</p>
          </div>
        )}
      </div>
    </div>
  );
}

/** 伙伴的提示卡：淡黄色底，和步骤清单区分开 */
const HINT_CARD = 'rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5';
const HINT_TEXT = 'text-sm leading-relaxed text-amber-900';
const PRIMARY_BUTTON = 'inline-flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
const QUIET_BUTTON = 'inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border border-border bg-card text-foreground hover:bg-muted/50 transition-colors';
const TEXT_INPUT = 'w-full border border-border rounded-lg px-3 py-2 text-sm bg-card focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary';

/**
 * 复核助手：使用 8D 的项目，D4「根因分析」完成后提醒本人再追问一层。
 * - 「补充说明」：写下的文字记在本机的方法状态里（reviewNote），并显示「已补充：……」
 * - 「保持现状」：记为已处理，之后不再提示
 * 伙伴只提示，不改动步骤进度。
 */
function ReviewHint({ projectId, record, onChange }: {
  projectId: string;
  record: ProjectMethodState;
  onChange: (state: ProjectMethodState | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  // 点过「保持现状」就不再提示
  if (record.reviewDismissed) return null;
  const note = record.reviewNote;

  const save = () => {
    // 还没有写过说明时，空内容等于没有填：留在输入状态
    if (note === undefined && !draft.trim()) return;
    onChange(setReviewNote(projectId, draft));
    setEditing(false);
  };

  return (
    <div role="status" className={HINT_CARD}>
      <p className={cn(HINT_TEXT, 'flex gap-1.5')}>
        <Lightbulb size={15} className="mt-0.5 shrink-0" />
        <span>
          <span className="font-semibold">复核助手：</span>
          {note !== undefined && !editing
            ? <><span className="font-semibold">已补充：</span>{note}</>
            : '请确认根因没有停在『操作员疏忽』这类说法上——通常还可以再追问一层：为什么会这样？'}
        </span>
      </p>
      {editing ? (
        <div className="mt-2 space-y-2">
          <label className="block">
            <span className="sr-only">补充说明</span>
            <textarea
              className={TEXT_INPUT}
              rows={3}
              maxLength={500}
              placeholder="例如：为什么会疏忽——作业指导书没有写清楚，还是培训没有到位？"
              value={draft}
              onChange={e => setDraft(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={save} className={PRIMARY_BUTTON}>保存</button>
            <button type="button" onClick={() => setEditing(false)} className={QUIET_BUTTON}>取消</button>
          </div>
        </div>
      ) : note !== undefined ? (
        <button type="button" onClick={() => { setDraft(note); setEditing(true); }} className={cn(QUIET_BUTTON, 'mt-2')}>修改</button>
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" onClick={() => { setDraft(''); setEditing(true); }} className={PRIMARY_BUTTON}>补充说明</button>
          <button type="button" onClick={() => onChange(markReviewDismissed(projectId))} className={QUIET_BUTTON}>保持现状</button>
        </div>
      )}
    </div>
  );
}

/**
 * 横向展开：使用 8D 的项目，让伙伴扫描名称或描述相似的其他项目（见 lib/spread），
 * 由本人勾选后为它们生成预防任务。已经生成过预防任务的项目不再重复生成。
 */
function SpreadSection({ projectId, record, onChange }: {
  projectId: string;
  record: ProjectMethodState;
  onChange: (state: ProjectMethodState | null) => void;
}) {
  const { state, dispatch } = useStore();
  const [scanned, setScanned] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const project = state.projects.find(item => item.id === projectId && !item.deletedAt);
  // 扫描之后候选列表跟着项目数据更新，不需要再扫一次
  const candidates = useMemo(
    () => (scanned && project ? findSimilarProjects(project, state.projects) : []),
    [scanned, project, state.projects],
  );
  const generated = new Set(record.spreadGenerated ?? []);
  const pending = candidates.filter(candidate => !generated.has(candidate.id));

  const toggle = (id: string) => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const generate = () => {
    const targets = pending.filter(candidate => selected.has(candidate.id));
    if (!project || !state.currentUser || targets.length === 0) return;
    const today = todayKey();
    for (const target of targets) {
      dispatch({
        type: 'ADD_TASK',
        payload: preventionTaskPayload({
          sourceTitle: project.title,
          targetTitle: target.title,
          leaderId: state.currentUser.id,
          today,
        }),
      });
    }
    onChange(markSpreadGenerated(projectId, targets.map(target => target.id)));
    setSelected(new Set());
  };

  return (
    <Section title="横向展开">
      <p className="text-xs text-muted-foreground leading-relaxed">
        把这个项目解决问题的经验，用到相似的项目上，避免同类问题在别处再发生。
      </p>

      {!scanned ? (
        <button type="button" onClick={() => setScanned(true)} className={cn(PRIMARY_BUTTON, 'mt-3')}>
          <Layers size={14} /> 让伙伴扫描相似的项目，做横向展开
        </button>
      ) : candidates.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">没有找到相似的项目（名称或描述里至少要有 2 个共同的词）。</p>
      ) : (
        <>
          <ul className="mt-3 space-y-2">
            {candidates.map(candidate => {
              const isGenerated = generated.has(candidate.id);
              const checked = isGenerated || selected.has(candidate.id);
              return (
                <li key={candidate.id}>
                  <label className={cn(
                    'flex items-start gap-2.5 rounded-lg border px-3 py-2.5 transition-colors',
                    isGenerated ? 'border-border bg-muted/30' : 'cursor-pointer border-border hover:bg-muted/50',
                    !isGenerated && selected.has(candidate.id) && 'border-primary/40 bg-primary/5',
                  )}>
                    <input
                      type="checkbox"
                      className="mt-0.5 accent-primary"
                      checked={checked}
                      disabled={isGenerated}
                      onChange={() => toggle(candidate.id)}
                      aria-label={`为项目「${candidate.title}」生成预防任务`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium break-words">{candidate.title}</span>
                      {candidate.description && <span className="block text-xs text-muted-foreground mt-0.5 line-clamp-2">{candidate.description}</span>}
                    </span>
                    {isGenerated && <span className="shrink-0 text-[10px] text-green-700 bg-green-100 px-1.5 py-0.5 rounded">已生成预防任务</span>}
                  </label>
                </li>
              );
            })}
          </ul>
          {pending.length > 0 && (
            <>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={selected.size === 0 || !state.currentUser}
                  onClick={generate}
                  title={state.currentUser ? undefined : '没有当前用户，无法指定负责人'}
                  className={PRIMARY_BUTTON}
                >
                  为选中的项目生成预防任务
                </button>
                {selected.size > 0 && <span className="text-xs text-muted-foreground">已选 {selected.size} 个</span>}
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
                生成的是负责人为你本人、7 天后截止的任务，描述里会写明借鉴的是哪个项目。
              </p>
            </>
          )}
        </>
      )}
    </Section>
  );
}

/** 已经使用了方法：步骤清单、闭环检查、标记闭环 */
function MethodProgress({ projectId, method, record, onChange, onCleared }: {
  projectId: string;
  method: Method;
  record: ProjectMethodState;
  /** 每次操作后用函数返回的进度刷新界面 */
  onChange: (state: ProjectMethodState | null) => void;
  onCleared: () => void;
}) {
  const conditions = closureConditions(method, record);
  const allMet = conditions.every(condition => condition.met);
  const closed = isClosedState(method, record);
  const doneCount = record.done.filter(Boolean).length;

  const clear = () => {
    if (!confirm('清除后，这个项目的步骤进度会全部清空。确认清除方法？')) return;
    clearMethod(projectId);
    onCleared();
  };

  return (
    <>
      {closed && (
        <div className="px-4 sm:px-5 py-3 bg-green-50 border-b border-border flex items-center gap-2 text-sm font-medium text-green-700">
          <CheckCircle2 size={16} /> 这个项目的方法已闭环
        </div>
      )}

      <Section
        title="方法"
        action={
          <button type="button" onClick={clear} className="text-xs font-normal text-muted-foreground hover:text-destructive transition-colors">
            清除方法
          </button>
        }
      >
        <div className="flex items-center gap-2">
          <h3 className="text-base font-semibold">{method.name}</h3>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary font-medium">{method.stage}</span>
        </div>
        <Info label="适用场景" text={method.when} />
        <Info label="约需时间" text={method.about} />
        <Info label="产出" text={method.output} />
      </Section>

      <Section title="步骤清单" action={<span className="text-xs font-normal text-muted-foreground">{doneCount}/{method.steps.length} 已完成</span>}>
        <ul className="space-y-2">
          {method.steps.map((step, index) => {
            const done = record.done[index] === true;
            // 使用 8D 时，D4「根因分析」一完成，就在这一步下面给出复核提示
            const showReviewHint = step.code === METHOD_8D_ROOT_CAUSE_CODE && isEightD(method) && isStepDone(method, record, step.code);
            return (
              <Fragment key={step.code}>
                <li>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={done}
                    aria-label={`${step.code} ${step.title}`}
                    onClick={() => onChange(toggleStep(projectId, index))}
                    className={cn(
                      'w-full text-left flex gap-3 rounded-lg border px-3 py-2.5 transition-colors cursor-pointer',
                      done ? 'border-green-200 bg-green-50/60' : 'border-border hover:bg-muted/50 active:bg-muted',
                    )}
                  >
                    <span className="mt-0.5"><Mark met={done} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-primary shrink-0">{step.code}</span>
                        <span className={cn('text-sm', done ? 'text-foreground/80' : 'font-medium')}>{step.title}</span>
                        {done && <span className="ml-auto text-[10px] text-green-700 bg-green-100 px-1.5 py-0.5 rounded shrink-0">已完成</span>}
                      </span>
                      <span className={cn('block text-xs mt-1 leading-relaxed', done ? 'text-foreground/70' : 'text-muted-foreground')}>
                        完成条件：{step.criteria}
                      </span>
                    </span>
                  </button>
                </li>
                {showReviewHint && (
                  <li>
                    <ReviewHint projectId={projectId} record={record} onChange={onChange} />
                  </li>
                )}
              </Fragment>
            );
          })}
        </ul>
      </Section>

      <Section title="闭环检查">
        <ul className="space-y-2">
          {conditions.map(condition => (
            <li key={condition.label} className="flex items-center gap-2 text-sm">
              <Mark met={condition.met} round />
              <span className={cn(!condition.met && 'text-muted-foreground')}>{condition.label}</span>
              <span className={cn('ml-auto text-[10px] px-1.5 py-0.5 rounded', condition.met ? 'bg-green-100 text-green-700' : 'bg-muted text-muted-foreground')}>
                {condition.met ? '已满足' : '未满足'}
              </span>
            </li>
          ))}
        </ul>

        {/* 8D 要求「经验已沉淀」：这里只做记录，不写入知识库 */}
        {needsShare(method) && (
          record.shared ? (
            <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Check size={13} className="text-green-600 shrink-0" /> 已记录，可在知识库中补充经验
            </p>
          ) : (
            <button
              type="button"
              onClick={() => onChange(markShared(projectId))}
              className="mt-3 inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-primary/30 bg-primary/5 text-primary hover:bg-primary/10 transition-colors"
            >
              <Library size={14} /> 把经验沉淀到知识库
            </button>
          )
        )}

        <button
          type="button"
          disabled={!allMet || closed}
          onClick={() => { closeProject(projectId); onChange(getMethodState(projectId)); }}
          className="mt-4 w-full inline-flex items-center justify-center gap-1.5 text-sm font-medium px-3 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <CheckCircle2 size={16} /> {closed ? '已闭环' : '标记为已闭环'}
        </button>
        {!allMet && <p className="mt-1.5 text-xs text-muted-foreground">闭环条件全部满足后，可以标记为已闭环。</p>}
      </Section>

      {/* 横向展开：把经验用到相似的项目上（8D 的 D7「预防再发生」要求类似的产品或工序也做过排查） */}
      {isEightD(method) && <SpreadSection projectId={projectId} record={record} onChange={onChange} />}
    </>
  );
}

/** 方法面板的内容。projectId 变化时请通过 key 让它重新挂载 */
export function MethodPanel({ projectId }: { projectId: string }) {
  // record：这个项目当前的方法进度。每次操作后用函数返回值刷新，不必再读一次存储
  const [record, setRecord] = useState<ProjectMethodState | null>(() => getMethodState(projectId));
  const method = record ? getMethod(record.methodId) : undefined;

  return (
    <>
      {!record || !method
        ? <MethodPicker projectId={projectId} onApplied={setRecord} />
        : (
          <MethodProgress
            projectId={projectId}
            method={method}
            record={record}
            onChange={setRecord}
            onCleared={() => setRecord(null)}
          />
        )}
      {/* SPC 跟踪不依赖项目是否使用了方法，所以放在两种状态的外面 */}
      <SpcCard projectId={projectId} />
    </>
  );
}

const PANEL_TITLE = (
  <span className="flex items-center gap-2 text-sm font-semibold">
    <ClipboardList size={16} className="text-primary" /> 方法
  </span>
);

/**
 * 方法面板在项目页的落位：项目详情是右侧的抽屉，所以方法面板贴在窗口左侧与它并排。
 * - 电脑端：左侧并排显示，可以收起成一条窄边，再点开
 * - 手机端：详情占满全屏，改为左下角的「方法」按钮，点开后整屏显示
 *
 * 只在优化布局下由项目页挂载；现有布局不渲染这个组件。
 */
export function MethodPanelDock({ projectId }: { projectId: string }) {
  const [expanded, setExpanded] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <>
      {/* 电脑端 */}
      <aside
        aria-label="方法面板"
        className={cn(
          'hidden md:flex fixed inset-y-0 left-0 z-50 flex-col bg-card border-r border-border shadow-xl',
          // 详情抽屉默认宽 480px：方法面板最多占剩下的宽度（再留 20px 给滚动条），避免被抽屉盖住
          expanded ? 'w-[380px] max-w-[calc(100vw_-_500px)]' : 'w-10',
        )}
      >
        {expanded ? (
          <>
            <div className="px-4 sm:px-5 py-3 border-b border-border flex items-center justify-between gap-2 shrink-0">
              {PANEL_TITLE}
              <button
                type="button"
                aria-label="收起方法面板"
                title="收起"
                onClick={() => setExpanded(false)}
                className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
              >
                <PanelLeftClose size={16} />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto">
              <MethodPanel projectId={projectId} />
            </div>
          </>
        ) : (
          <button
            type="button"
            aria-label="展开方法面板"
            title="展开方法面板"
            onClick={() => setExpanded(true)}
            className="h-full w-full flex flex-col items-center justify-center gap-2 text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
          >
            <ClipboardList size={16} />
            <span className="[writing-mode:vertical-rl] text-xs font-medium tracking-widest">方法</span>
          </button>
        )}
      </aside>

      {/* 手机端 */}
      <button
        type="button"
        onClick={() => setMobileOpen(true)}
        className="md:hidden fixed left-3 z-[60] inline-flex items-center gap-1.5 rounded-full bg-primary text-primary-foreground shadow-lg px-3.5 py-2.5 text-sm font-medium active:scale-95 transition-transform"
        // 让开手机底部导航（高 4rem）和安全区
        style={{ bottom: 'calc(4rem + env(safe-area-inset-bottom, 0px) + 0.75rem)' }}
      >
        <ClipboardList size={16} /> 方法
      </button>
      {mobileOpen && (
        <div role="dialog" aria-modal="true" aria-label="方法面板" className="md:hidden fixed inset-0 z-[60] flex flex-col bg-card">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2 shrink-0">
            {PANEL_TITLE}
            <button
              type="button"
              aria-label="关闭方法面板"
              onClick={() => setMobileOpen(false)}
              className="p-1 rounded hover:bg-muted transition-colors"
            >
              <X size={18} />
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto">
            <MethodPanel projectId={projectId} />
          </div>
        </div>
      )}
    </>
  );
}
