/**
 * 项目中心（新布局（试用））
 *
 * 对照演示（TBH回归初衷总纲Demo.html）的 viewProjects、viewProj、closure、spcCard、aiReview、toolsHtml，
 * 以及新建项目弹层和 openModal、openDrawer。页面结构、类名和文字沿用演示，数据换成应用里的真实数据：
 * - 项目、挂在的目标、负责人：state.projects / state.goals / state.members
 * - 方法与步骤进度、闭环、复核助手、横向展开、SPC 提示的处理记录：lib/methods、lib/projectMethods（保存在本人设备上）
 * - 相似项目：lib/spread；控制图：lib/spc
 * 新建项目、生成调查任务和预防任务、把经验沉淀到知识库，都调用 store 里现有的 action。
 * 列表另有批量操作（开关 batch 打开时，见 DemoBatch）。
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStore } from '@/store/useStore';
import { usePermissions } from '@/store/hooks';
import type { Action } from '@/store/types';
import type { Project } from '@/types';
import {
  METHODS, METHOD_STAGES, TOOLS, closureConditions, getMethod, isEightD, isStepDone, needsShare,
  METHOD_8D_ROOT_CAUSE_CODE, type Method,
} from '@/lib/methods';
import {
  addDays, applyMethod, closeProject, getMethodState, getSpcHints, investigationTaskPayload, investigationTitle, isClosedState,
  markReviewDismissed, markShared, markSpcObserved, markSpcTaskGenerated, markSpreadGenerated, preventionTaskPayload,
  setReviewNote, todayKey, toggleStep, type ProjectMethodState, type SpcHints,
} from '@/lib/projectMethods';
import { findSimilarProjects } from '@/lib/spread';
import { MIN_SPC_POINTS, controlLimits, formatNumber, outOfControlIndices, pickSpcTask, type ControlLimits, type SpcPoint } from '@/lib/spc';
import { DemoDrawer, DemoMask, DemoModal, DemoToast, Pbar } from './DemoUi';
import { demoLog, demoToast, isSpcOn, turnSpcOn } from './DemoShared';
import { DemoBatchHead, DemoBatchToolbar, DemoRowCheckbox, useDemoBatch } from './DemoBatch';

/** 演示里弹层内输入框和下拉框的样式 */
const INPUT_STYLE = { width: '100%', border: '1px solid var(--line)', borderRadius: 9, padding: '7px 9px' } as const;

/** 进度百分比（0–100 的整数）；缺失或不是有效数字时按 0 处理 */
function progressOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value))) : 0;
}

type AddProjectPayload = Extract<Action, { type: 'ADD_PROJECT' }>['payload'];

export function DemoProjectsPage() {
  const { state, dispatch } = useStore();
  const { can } = usePermissions();
  const { goals, members, projects, currentUser } = state;
  const uid = currentUser?.id;

  // 正在查看详情的项目（演示里的 S.proj）
  const [projectId, setProjectId] = useState<string | null>(null);
  // 方法进度和 SPC 跟踪标记保存在本设备上，改动不会触发重新渲染：改动后让本组件重新渲染，重新读取
  const [, bumpVersion] = useState(0);
  const [showCreate, setShowCreate] = useState(false);
  // 「浏览方法库」抽屉：target 是从哪个项目的「方法」面板打开的，从列表或新建弹层打开时为 null
  const [drawer, setDrawer] = useState<{ open: boolean; target: string | null }>({ open: false, target: null });
  const [form, setForm] = useState({ name: '', goalId: '', methodId: '' });
  // 新建项目时：新项目的 id 由 store 生成，先记下创建前有哪些项目，等新项目出现在状态里再应用方法、打开详情
  const pendingRef = useRef<{ methodId: string | null; knownIds: Set<string>; at: number } | null>(null);

  useEffect(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    // 超过 5 秒新项目还没有出现就放弃，避免误认之后才出现的项目
    if (Date.now() - pending.at > 5000) {
      pendingRef.current = null;
      return;
    }
    const created = state.projects.filter(p => !pending.knownIds.has(p.id));
    if (created.length === 0) return;
    pendingRef.current = null;
    const project = created[created.length - 1];
    if (pending.methodId) applyMethod(project.id, pending.methodId);
    setProjectId(project.id);
    bumpVersion(value => value + 1);
  }, [state.projects]);

  const allProjects = projects.filter(p => !p.deletedAt);
  // 列表批量操作（新）：受开关 batch 控制。开关打开且没有勾选「显示已完成」时，已完成的项目不显示；开关关闭时就是 allProjects
  const batch = useDemoBatch('project', allProjects, can('projects_edit'), can('projects_delete'));
  const visibleProjects = batch.rows;
  const activeGoals = goals.filter(g => !g.deletedAt);
  const goalTitleOf = (id: string | null) => (id ? goals.find(g => g.id === id && !g.deletedAt)?.title ?? '' : '');
  const memberNameOf = (id: string | null | undefined) => (id ? members.find(m => m.id === id)?.name ?? '未知' : '未指定');
  const detail = projectId ? visibleProjects.find(p => p.id === projectId) : undefined;
  const overlaysOpen = showCreate || drawer.open;

  const refresh = () => bumpVersion(value => value + 1);
  const closeOverlays = () => {
    setShowCreate(false);
    setDrawer({ open: false, target: null });
  };
  const openProject = (id: string) => {
    setProjectId(id);
    window.scrollTo(0, 0);
  };

  // 按 Esc 关闭弹层（与演示相同）
  useEffect(() => {
    if (!overlaysOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setShowCreate(false);
      setDrawer({ open: false, target: null });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [overlaysOpen]);

  function openCreate() {
    setForm({ name: '', goalId: activeGoals[0]?.id ?? '', methodId: '' });
    setShowCreate(true);
  }

  /** 新建项目：字段与项目页的 handleCreate 相同 */
  function createProject() {
    const title = form.name.trim() || '未命名项目';
    const method = getMethod(form.methodId) ?? null;
    const today = todayKey();
    pendingRef.current = { methodId: method ? method.id : null, knownIds: new Set(projects.map(p => p.id)), at: Date.now() };
    const payload: AddProjectPayload = {
      title,
      description: '',
      goalId: form.goalId || null,
      parentId: null,
      status: 'todo',
      priority: 'medium',
      startDate: today,
      endDate: addDays(today, 30),
      leaderId: currentUser?.id || '',
      supporterIds: [],
      tags: [],
      category: '',
      taskCount: 0,
      appType: 'personal',
      discussionThreadId: null,
      summary: '',
      teamId: '__default__',
      attachments: [],
      trackingRecords: [],
      repeatCycle: 'none',
    };
    dispatch({ type: 'ADD_PROJECT', payload });
    closeOverlays();
    demoLog(uid, 'project', `新建项目「${title}」${method ? `，使用方法「${method.name}」` : ''}`);
    demoToast(method ? `已创建项目，并按「${method.name}」生成了步骤` : '已创建项目');
  }

  /** 从方法库把一种方法应用到当前项目 */
  function applyToProject(target: string, methodId: string) {
    const method = getMethod(methodId);
    const targetProject = visibleProjects.find(p => p.id === target);
    if (!method || !targetProject || !applyMethod(target, methodId)) return;
    closeOverlays();
    setProjectId(target);
    refresh();
    demoLog(uid, 'method', `给项目「${targetProject.title}」应用了方法「${method.name}」`);
    demoToast('已应用方法，并生成了步骤和完成条件');
  }

  return (
    <>
      {detail ? (
        <ProjectDetail
          key={detail.id}
          project={detail}
          record={getMethodState(detail.id)}
          goalTitle={goalTitleOf(detail.goalId)}
          ownerName={memberNameOf(detail.leaderId)}
          onBack={() => setProjectId(null)}
          onRefresh={refresh}
          onOpenTools={id => setDrawer({ open: true, target: id })}
        />
      ) : (
        <>
          <h1>项目中心</h1>
          <p className="sub">页面保持不变。新增的只有一处：新建项目时，可以选一种做事方法。</p>
          {/* 列表批量操作（新）：标题下方是「显示已完成（N）」「全选」和「批量操作」；开关 batch 关闭时不显示 */}
          {batch.on && <DemoBatchHead batch={batch} />}
          <DemoBatchToolbar batch={batch} />
          <div className="card">
            <div className="card-h">
              <h2>全部项目</h2>
              <span style={{ display: 'flex', gap: 8 }}>
                <button className="btn sm" onClick={() => setDrawer({ open: true, target: null })}>浏览方法库</button>
                <button className="btn pri sm" onClick={openCreate}>新建项目</button>
              </span>
            </div>
            {visibleProjects.length === 0 && <div className="why">还没有项目。点「新建项目」创建第一个。</div>}
            {visibleProjects.map(project => (
              <ProjectRow
                key={project.id}
                project={project}
                goalTitle={goalTitleOf(project.goalId)}
                ownerName={memberNameOf(project.leaderId)}
                onOpen={() => openProject(project.id)}
                onRowClick={batch.batchMode && batch.rowSelect ? batch.rowHandler(project.id, () => openProject(project.id)) : undefined}
                rowClassName={batch.batchMode ? batch.rowClass(project.id) : undefined}
                checkbox={batch.batchMode ? (
                  <DemoRowCheckbox title={project.title} selected={batch.isSelected(project.id)} onToggle={() => batch.toggleSelect(project.id)} />
                ) : undefined}
              />
            ))}
          </div>
          <div className="muted-note">方法库不占一级入口，只在两个地方出现：新建项目的时候，和项目里面的「方法」面板。</div>
        </>
      )}

      {/* 新建项目弹层 */}
      <DemoModal open={showCreate} onClose={closeOverlays}>
        <h2>新建项目</h2>
        <div className="sec">
          <div className="why">项目名称</div>
          <input
            style={INPUT_STYLE}
            value={form.name}
            onChange={event => setForm(value => ({ ...value, name: event.target.value }))}
          />
        </div>
        <div className="sec">
          <div className="why">挂到目标</div>
          <select style={INPUT_STYLE} value={form.goalId} onChange={event => setForm(value => ({ ...value, goalId: event.target.value }))}>
            {activeGoals.length === 0 && <option value="">暂无目标</option>}
            {activeGoals.map(goal => <option key={goal.id} value={goal.id}>{goal.title}</option>)}
          </select>
        </div>
        <div className="sec">
          <div className="why">做事方法（可选）</div>
          <select style={INPUT_STYLE} value={form.methodId} onChange={event => setForm(value => ({ ...value, methodId: event.target.value }))}>
            <option value="">不使用方法</option>
            {METHODS.map(method => <option key={method.id} value={method.id}>{method.name}</option>)}
          </select>
          <div style={{ marginTop: 8 }}>
            <button className="btn sm" onClick={() => setDrawer({ open: true, target: null })}>浏览方法库</button>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
          <button className="btn" onClick={closeOverlays}>取消</button>
          <button className="btn pri" onClick={createProject}>创建</button>
        </div>
      </DemoModal>

      {/* 浏览方法库抽屉 */}
      <DemoDrawer open={drawer.open} onClose={() => setDrawer({ open: false, target: null })}>
        <ToolsContent target={drawer.target} onApply={applyToProject} />
      </DemoDrawer>

      <DemoMask open={overlaysOpen} onClose={closeOverlays} />
      <DemoToast />
    </>
  );
}

/** 项目列表里的一行。进入批量模式后，行首多一个勾选框（checkbox）；点勾选框不会打开项目 */
function ProjectRow({ project, goalTitle, ownerName, onOpen, checkbox, onRowClick, rowClassName }: {
  project: Project;
  goalTitle: string;
  ownerName: string;
  onOpen: () => void;
  checkbox?: ReactNode;
  /** 批量模式下点击整行（功能开关打开时才提供）：切换这一行的选中 */
  onRowClick?: (event: React.MouseEvent<HTMLDivElement>) => void;
  /** 批量模式下这一行的样式（已选中有底色） */
  rowClassName?: string;
}) {
  const record = getMethodState(project.id);
  const method = record ? getMethod(record.methodId) : undefined;
  const closed = isClosedState(method, record);
  return (
    <div
      className={`prow ${rowClassName || ''}`}
      data-batch-row-id={project.id}
      role="button"
      tabIndex={0}
      onClick={onRowClick ?? onOpen}
      onKeyDown={event => {
        // 只处理焦点在这一行上时的按键：焦点在行内的勾选框上时（例如按空格键勾选），不打开项目
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen();
        }
      }}
    >
      {checkbox}
      <div className="t">
        <b>{project.title}</b>
        <div className="krs">
          挂在「{goalTitle || '未挂目标'}」 · 负责人 {ownerName}
          {method && <> · <span className="tag t-goal">{method.name}</span></>}
          {isSpcOn(project.id) && <> · <span className="tag t-biz">SPC 跟踪</span></>}
          {closed && <> · <span className="tag t-life">已闭环</span></>}
        </div>
      </div>
      <Pbar value={progressOf(project.progress)} />
    </div>
  );
}

/** 项目详情（对照 viewProj） */
function ProjectDetail({ project, record, goalTitle, ownerName, onBack, onRefresh, onOpenTools }: {
  project: Project;
  record: ProjectMethodState | null;
  goalTitle: string;
  ownerName: string;
  onBack: () => void;
  onRefresh: () => void;
  onOpenTools: (projectId: string) => void;
}) {
  const method = record ? getMethod(record.methodId) : undefined;
  const closed = isClosedState(method, record);
  const spcOn = isSpcOn(project.id);

  return (
    <>
      <button className="btn sm" style={{ marginBottom: 10 }} onClick={onBack}>← 全部项目</button>
      <h1 style={{ fontSize: 20 }}>{project.title}</h1>
      <p className="sub">挂在「{goalTitle || '未挂目标'}」 · 负责人 {ownerName}{closed ? ' · 已闭环' : ''}</p>
      <div className="grid g-2col">
        <div>
          {method && record ? (
            <>
              <div className="card">
                <div className="card-h">
                  <h2>方法：{method.name}</h2>
                  <span className="hint">{method.when}</span>
                </div>
                {method.steps.map((step, index) => {
                  const done = record.done[index] === true;
                  return (
                    <div className={done ? 'step done' : 'step'} key={step.code}>
                      <button
                        className="no"
                        aria-label="切换完成"
                        disabled={closed}
                        onClick={() => {
                          toggleStep(project.id, index);
                          onRefresh();
                        }}
                      >
                        {done ? '✓' : step.code}
                      </button>
                      <div className="t">
                        <b>{step.title}</b>
                        <div className="why">完成条件：{step.criteria}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
              {isEightD(method) && (
                <>
                  <ReviewHint project={project} record={record} onRefresh={onRefresh} />
                  <SpreadSection project={project} record={record} onRefresh={onRefresh} />
                </>
              )}
            </>
          ) : (
            <div className="card">
              <div className="card-h">
                <h2>方法</h2>
                <button className="btn sm" onClick={() => onOpenTools(project.id)}>选一种方法</button>
              </div>
              <div className="why">这个项目还没有使用方法。选一种之后，项目里会生成相应的步骤和完成条件。</div>
            </div>
          )}
        </div>
        <div>
          {method && record && <ClosureCard project={project} method={method} record={record} closed={closed} onRefresh={onRefresh} />}
          {spcOn ? (
            <DemoSpcCard key={project.id} project={project} />
          ) : (
            <div className="card">
              <div className="card-h">
                <h2>跟踪</h2>
                <button className="btn sm" onClick={() => { turnSpcOn(project.id); onRefresh(); }}>添加 SPC 控制图</button>
              </div>
              <div className="why">需要判断过程是否稳定时，可以给项目加一张控制图。超出控制限的点会提醒你生成调查任务。</div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

/**
 * 复核助手（对照 aiReview 的前半部分）：使用 8D 的项目，D4「根因分析」完成后提醒再追问一层。
 * 应用里没有记录根因的原文，所以由本人把追问的结果写下来，记在本机的方法进度里；
 * 「保持现状」记为已处理，之后不再提示。伙伴只提示，不改动步骤进度。
 */
function ReviewHint({ project, record, onRefresh }: {
  project: Project;
  record: ProjectMethodState;
  onRefresh: () => void;
}) {
  const { state } = useStore();
  const uid = state.currentUser?.id;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  if (record.reviewDismissed) return <div className="why">你选择了保持现状。</div>;
  if (record.reviewNote !== undefined) return <div className="ai-note">已补充根因：{record.reviewNote}</div>;
  // D4 还没有完成时不提示
  if (!isStepDone(getMethod(record.methodId), record, METHOD_8D_ROOT_CAUSE_CODE)) return null;

  function save() {
    const text = draft.trim();
    if (!text) {
      demoToast('先写点什么');
      return;
    }
    setReviewNote(project.id, text);
    setEditing(false);
    onRefresh();
    demoLog(uid, 'review', '复核助手补充了 D4 的根因');
    demoToast('已补充根因');
  }

  function dismiss() {
    markReviewDismissed(project.id);
    onRefresh();
  }

  return (
    <div className="sug">
      <div><b>复核助手</b>：请确认 D4 的根因没有停在「操作员疏忽」这类说法上——通常还可以再追问一层：为什么会这样？</div>
      <div className="lv">伙伴只提出疑问，由你来决定</div>
      {editing && (
        <textarea
          className="ar"
          style={{ marginTop: 8 }}
          maxLength={500}
          placeholder="写下再追问一层得到的原因"
          value={draft}
          onChange={event => setDraft(event.target.value)}
        />
      )}
      <div className="acts">
        {editing ? (
          <>
            <button className="btn pri sm" onClick={save}>保存</button>
            <button className="btn sm" onClick={() => setEditing(false)}>取消</button>
          </>
        ) : (
          <>
            <button className="btn pri sm" onClick={() => { setDraft(''); setEditing(true); }}>追问并补充</button>
            <button className="btn sm" onClick={dismiss}>保持现状</button>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * 横向展开（对照 aiReview 的后半部分）：让伙伴扫描名称或描述相似的其他项目（lib/spread），
 * 由本人决定为哪些项目生成预防任务。已经生成过的不再重复生成。
 */
function SpreadSection({ project, record, onRefresh }: {
  project: Project;
  record: ProjectMethodState;
  onRefresh: () => void;
}) {
  const { state, dispatch } = useStore();
  const uid = state.currentUser?.id;
  const [scanned, setScanned] = useState(false);
  // 扫描之后候选列表跟着项目数据更新，不需要再扫一次
  const candidates = useMemo(
    () => (scanned ? findSimilarProjects(project, state.projects) : []),
    [scanned, project, state.projects],
  );
  const generated = new Set(record.spreadGenerated ?? []);

  function scan() {
    setScanned(true);
    const count = findSimilarProjects(project, state.projects).length;
    demoLog(uid, 'spread', '扫描了相似工序（横向展开）');
    demoToast(`扫描完成，找到 ${count} 处相似工序`);
  }

  function prevent(targetTitle: string, targetId: string) {
    if (!uid) {
      demoToast('没有当前用户，无法指定负责人');
      return;
    }
    dispatch({
      type: 'ADD_TASK',
      payload: preventionTaskPayload({ sourceTitle: project.title, targetTitle, leaderId: uid, today: todayKey() }),
    });
    markSpreadGenerated(project.id, [targetId]);
    onRefresh();
    demoLog(uid, 'spread', '按横向展开的建议生成了预防任务');
    demoToast('已生成预防任务');
  }

  if (!scanned) {
    return (
      <div style={{ marginTop: 12 }}>
        <button className="btn sm" onClick={scan}>让伙伴扫描相似工序，做横向展开</button>{' '}
        <span className="why">这是一次多助手协同，用量比普通对话高，只用在这种值得的地方</span>
      </div>
    );
  }

  return (
    <div className="sec">
      <h3>横向展开建议</h3>
      {candidates.length === 0 && <div className="why">没有找到相似的项目（名称或描述里至少要有 2 个共同的词）。</div>}
      {candidates.map(candidate => {
        const done = generated.has(candidate.id);
        return (
          <div className="cond" key={candidate.id}>
            <span>
              {candidate.title}
              {candidate.description && <div className="why">{candidate.description}</div>}
            </span>
            <button className="btn sm" disabled={done} onClick={() => prevent(candidate.title, candidate.id)}>
              {done ? '已生成预防任务' : '生成预防任务'}
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** 闭环检查（对照 closure 和 viewProj 右侧的卡片） */
function ClosureCard({ project, method, record, closed, onRefresh }: {
  project: Project;
  method: Method;
  record: ProjectMethodState;
  closed: boolean;
  onRefresh: () => void;
}) {
  const { state, dispatch } = useStore();
  const uid = state.currentUser?.id;
  const conditions = closureConditions(method, record);
  const left = conditions.filter(condition => !condition.met).length;

  /** 把经验沉淀到知识库：记下「已沉淀」，并在知识库里生成一条真实的条目（已有条目时不重复创建） */
  function share() {
    markShared(project.id);
    const exists = state.knowledge.some(entry => (entry.relatedItems ?? []).some(item => item.itemId === project.id && item.itemType === 'project'));
    if (!exists) {
      dispatch({
        type: 'ADD_KNOWLEDGE',
        payload: {
          title: `经验沉淀：${project.title}`,
          content: [
            `来源：项目「${project.title}」使用方法「${method.name}」，${state.currentUser?.name ?? ''} 把它标记为经验已沉淀。`,
            '步骤完成情况：',
            ...method.steps.map((step, index) => `- ${step.code} ${step.title}：${record.done[index] === true ? '已完成' : '未完成'}`),
            '请在这里补充问题、原因、对策和经验。',
          ].join('\n'),
          tags: [],
          memberId: uid ?? '',
          relatedItems: [{ itemId: project.id, itemType: 'project' }],
          visibility: 'team',
        },
      });
    }
    onRefresh();
    demoLog(uid, 'share', `把「${project.title}」的经验沉淀到知识库`);
    demoToast('经验已沉淀到知识库');
  }

  function finish() {
    if (!closeProject(project.id)) return;
    onRefresh();
    demoLog(uid, 'close', `项目「${project.title}」已闭环`);
    demoToast('这个项目已闭环');
  }

  return (
    <div className="card">
      <div className="card-h">
        <h2>闭环检查</h2>
        <span className="hint">条件满足后才能标记完成</span>
      </div>
      {conditions.map(condition => (
        <div className="cond" key={condition.label}>
          <span>{condition.label}</span>
          <b>{condition.met ? '✓ 已满足' : '○ 未满足'}</b>
        </div>
      ))}
      {needsShare(method) && !record.shared && !closed && (
        <div style={{ marginTop: 10 }}>
          <button className="btn sm" onClick={share}>把经验沉淀到知识库</button>
        </div>
      )}
      <div style={{ marginTop: 12 }}>
        <button className="btn pri" disabled={closed || left > 0} onClick={finish}>标记为已闭环</button>{' '}
        <span className="why">
          {closed ? '这个项目已经闭环。' : left > 0 ? `还有 ${left} 项条件没有满足。` : '所有闭环条件都已满足。'}
        </span>
      </div>
    </div>
  );
}

/** 跟踪：SPC 控制图（对照 spcCard） */
function DemoSpcCard({ project }: { project: Project }) {
  const { state, dispatch } = useStore();
  const uid = state.currentUser?.id;
  // 已经处理过的提示（生成过调查任务、点过先观察）。每次操作后用函数返回值刷新
  const [hints, setHints] = useState<SpcHints>(() => getSpcHints(project.id));

  const source = pickSpcTask(state.tasks, project.id);
  const task = source?.task;
  const points = source?.points ?? [];
  const values = points.map(point => point.value);
  const limits = controlLimits(values);
  const outOfControl = limits ? outOfControlIndices(values, limits) : [];
  const taskId = task?.id ?? '';
  const generated = new Set(hints.generated[taskId] ?? []);
  const observed = new Set(hints.observed[taskId] ?? []);
  // 还需要本人处理的超限点：点过「先观察」的不再提示
  const pending = outOfControl.filter(index => !observed.has(points[index].recordId));
  const waiting = pending.filter(index => !generated.has(points[index].recordId));
  const done = pending.filter(index => generated.has(points[index].recordId));
  const enough = points.length >= MIN_SPC_POINTS && limits !== null;

  function generate(point: SpcPoint) {
    if (!task || !uid) {
      demoToast('没有当前用户，无法指定负责人');
      return;
    }
    dispatch({
      type: 'ADD_TASK',
      payload: investigationTaskPayload({
        projectTitle: project.title,
        taskTitle: task.title,
        recordIndex: point.index,
        value: point.value,
        leaderId: uid,
        today: todayKey(),
      }),
    });
    setHints(markSpcTaskGenerated(project.id, task.id, point.recordId));
    demoLog(uid, 'spc', '经你点击，生成了调查任务');
    demoToast('已生成调查任务');
  }

  function observe(point: SpcPoint) {
    if (!task) return;
    setHints(markSpcObserved(project.id, task.id, point.recordId));
  }

  return (
    <div className="card">
      <div className="card-h">
        <h2>跟踪：SPC 控制图</h2>
        <span className="hint">{task ? `${task.title} · 最近 ${points.length} 个样本` : '还没有测量记录'}</span>
      </div>
      {enough && limits ? (
        <>
          <SpcChart points={points} limits={limits} outOfControl={outOfControl} />
          {outOfControl.length === 0 && <div className="why">最近 {points.length} 个样本都在控制限以内，过程稳定。</div>}
          {waiting.map(index => {
            const point = points[index];
            return (
              <div className="sug" key={point.recordId}>
                <div>第 {index + 1} 个点超出控制限（{formatNumber(point.value)}），过程里可能出现了特殊原因。</div>
                <div className="lv">伙伴只提示，不会自己行动</div>
                <div className="acts">
                  <button className="btn pri sm" onClick={() => generate(point)}>生成调查任务</button>
                  <button className="btn sm" onClick={() => observe(point)}>先观察</button>
                </div>
              </div>
            );
          })}
          {done.map(index => {
            const point = points[index];
            return (
              <div key={point.recordId}>
                <div className="ai-note">已生成调查任务「{investigationTitle(task?.title ?? '', point.index)}」，放在任务中心。</div>
              </div>
            );
          })}
          {pending.length < outOfControl.length && <div className="why">你选择了先观察。出现新的超限点时再提醒。</div>}
        </>
      ) : (
        <div className="why">
          <div>需要至少 {MIN_SPC_POINTS} 个测量记录</div>
          <div>
            {source ? `任务「${task?.title ?? ''}」目前有 ${points.length} 个带数值的跟踪记录。` : '这个项目下的任务还没有带数值的跟踪记录。'}
            可以在任务的「跟踪」页签里添加记录，并在「结果」里填上数值（例如 10.25），伙伴会把它当作测量值画到图上。
          </div>
        </div>
      )}
    </div>
  );
}

/** 控制图：中心线实线，上下控制限红色虚线，超出控制限的点用红色大点标出（与演示的 spcCard 相同） */
function SpcChart({ points, limits, outOfControl }: { points: SpcPoint[]; limits: ControlLimits; outOfControl: number[] }) {
  const count = points.length;
  const x0 = 34;
  const dx = 470 / Math.max(1, count - 1);
  // 纵向范围：控制限和数据点都要画在图里，上下各留一点空白
  let low = Math.min(limits.lcl, ...points.map(point => point.value));
  let high = Math.max(limits.ucl, ...points.map(point => point.value));
  if (low === high) {
    low -= 1;
    high += 1;
  }
  const padding = (high - low) * 0.12;
  low -= padding;
  high += padding;
  const y = (value: number) => 150 - ((value - low) / (high - low)) * 140;
  const right = x0 + dx * (count - 1);
  const rule = (value: number, color: string, dashed: boolean) => (
    <line x1={x0} y1={y(value)} x2={right} y2={y(value)} stroke={color} strokeWidth={1} strokeDasharray={dashed ? '5 4' : undefined} />
  );
  const label = (value: number, color: string, name: string) => (
    <text x={2} y={y(value) + 4} fontSize={10} fill={color}>{name} {formatNumber(value)}</text>
  );
  const path = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${(x0 + dx * index).toFixed(1)} ${y(point.value).toFixed(1)} `).join('');
  const out = new Set(outOfControl);

  return (
    <svg viewBox="0 0 520 168" style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label="SPC 控制图">
      {rule(limits.ucl, '#b91c1c', true)}
      {rule(limits.center, '#9ca3af', false)}
      {rule(limits.lcl, '#b91c1c', true)}
      {label(limits.ucl, '#b91c1c', 'UCL')}
      {label(limits.center, '#6b7280', 'CL')}
      {label(limits.lcl, '#b91c1c', 'LCL')}
      <path d={path} fill="none" stroke="#0f766e" strokeWidth={2} />
      {points.map((point, index) => {
        const bad = out.has(index);
        return (
          <circle
            key={`${point.recordId}-${index}`}
            cx={x0 + dx * index}
            cy={y(point.value)}
            r={bad ? 6 : 3.5}
            fill={bad ? '#b91c1c' : '#0f766e'}
          />
        );
      })}
    </svg>
  );
}

/** 浏览方法库抽屉里的内容（对照 toolsHtml） */
function ToolsContent({ target, onApply }: { target: string | null; onApply: (target: string, methodId: string) => void }) {
  return (
    <>
      <h2 style={{ margin: '10px 0 4px' }}>方法库</h2>
      <div className="why" style={{ marginBottom: 6 }}>按「思考、做事、跟踪、闭环」四步整理。方法只在新建项目或项目的方法面板里使用，不占一级入口。</div>
      {METHOD_STAGES.map((stage, index) => (
        <div key={stage}>
          <h3 style={{ marginTop: 12 }}><span className={`stg g${index + 1}`}>{stage}</span></h3>
          {TOOLS.filter(tool => tool.stage === stage).map(tool => {
            const methodId = tool.methodId;
            return (
              <div className="tool" key={tool.id}>
                <b>{tool.name}</b>
                {methodId && <> <span className="tag t-ok">可直接应用到项目</span></>}
                <div className="why">适用：{tool.when} · 约需：{tool.about} · 产出：{tool.output}</div>
                {methodId && target && (
                  <div style={{ marginTop: 6 }}>
                    <button className="btn sm" onClick={() => onApply(target, methodId)}>应用到当前项目</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}
