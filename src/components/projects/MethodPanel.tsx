/**
 * 方法面板：显示在项目详情里——这个项目用哪种方法做、做到哪一步、还差什么才算闭环
 *
 * - 还没有使用方法：选一种方法（下拉 + 确认），或展开「浏览方法库」查看全部方法
 * - 已经使用了方法：方法名称和适用场景、可勾选的步骤清单、闭环检查、「标记为已闭环」
 * - 进度只保存在本设备（见 lib/projectMethods），不进全局 store、不上云
 */
import { useState } from 'react';
import { BookOpen, Check, CheckCircle2, ChevronDown, ClipboardList, Library, PanelLeftClose, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Section } from '@/components/detail-shared';
import {
  METHODS, TOOLS, METHOD_STAGES, getMethod, needsShare, closureConditions,
  type Method,
} from '@/lib/methods';
import {
  applyMethod, clearMethod, closeProject, getMethodState, isClosedState, markShared, toggleStep,
  type ProjectMethodState,
} from '@/lib/projectMethods';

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
            return (
              <li key={step.code}>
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
    </>
  );
}

/** 方法面板的内容。projectId 变化时请通过 key 让它重新挂载 */
export function MethodPanel({ projectId }: { projectId: string }) {
  // record：这个项目当前的方法进度。每次操作后用函数返回值刷新，不必再读一次存储
  const [record, setRecord] = useState<ProjectMethodState | null>(() => getMethodState(projectId));
  const method = record ? getMethod(record.methodId) : undefined;

  if (!record || !method) return <MethodPicker projectId={projectId} onApplied={setRecord} />;
  return (
    <MethodProgress
      projectId={projectId}
      method={method}
      record={record}
      onChange={setRecord}
      onCleared={() => setRecord(null)}
    />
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
