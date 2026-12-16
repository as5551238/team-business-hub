/**
 * 模版库 · 详情
 *
 * 分析模型和工作模版都用同样的五个部分：简介、使用说明、案例、模版、使用。
 * - 分析模型的「模型使用」是操作区，填完保存为一条分析记录（笔记）。
 * - 工作模版的「使用」是一键部署（内置项目模板）或从模板创建（团队自己的模板）。
 * 另有查看已保存分析记录的只读页面。
 */
import { useId, useMemo, useState, type ReactNode } from 'react';
import { ChevronLeft, Copy } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { notify } from '@/lib/assistant/feedback';
import { itemsVisibleTo } from '@/lib/assistant/scope';
import { isNoteDeleted } from '@/store/noteMeta';
import { getModel, SOURCE_LABELS, stageName, type AnalysisModel, type TemplateSpec } from '@/lib/templateLibrary';
import { draftWorkspace, hasWorkspaceContent, isWorkspaceEmpty, type TreeNode, type Workspace } from '@/lib/templateOps';
import {
  buildTemplateRecordData, buildTemplateRecordNote, buildTemplateRecordNoteUpdates, isTemplateRecordNote, parseTemplateRecord,
  templateRecordCount, type TemplateRecord,
} from '@/lib/templateRecord';
import {
  deployProjectTemplate, goalDraftFromTemplate, goalPayloadFromDraft, noteHtmlFromContent, plannedTaskCount,
  projectDraftFromTemplate, projectPayloadFromDraft, readTemplateContent, taskPayloadFromTemplate, taskPayloadFromText,
  type BuiltinProjectTemplate,
} from '@/lib/templateDeploy';
import { FOLDERS, typeLabels } from '@/pages/admin/constants';
import type { Note, Template } from '@/types';
import { cn } from '@/lib/utils';
import type { WorkItem } from '@/lib/templateSearch';
import { TemplateEngine } from './TemplateEngines';
import { CreateFromBundleModal } from '@/components/bundle/BundleEntry';
import { bundleData } from '@/lib/bundleTemplateStore';
import { describeBundle } from '@/lib/bundleTemplate';
import { newSession, loadSession, storeSession, type ModelSession } from './templateSession';
import {
  TPL_BUTTON_DANGER, TPL_BUTTON_PRIMARY, TPL_BUTTON_SECONDARY, TPL_CARD, TPL_INPUT, TPL_LABEL, TPL_NOTE_INFO, TPL_NOTE_OK,
  TPL_NOTE_WARN, TPL_TAG_DRAFT, TPL_TAG_MODEL, TPL_TAG_NEUTRAL, TPL_TAG_WORK, TPL_TEXTAREA,
} from './templateStyles';

type DetailTab = 'intro' | 'steps' | 'case' | 'tpl' | 'use';

const MODEL_TABS: ReadonlyArray<{ key: DetailTab; label: string }> = [
  { key: 'intro', label: '模型简介' },
  { key: 'steps', label: '使用说明' },
  { key: 'case', label: '案例' },
  { key: 'tpl', label: '模型模版' },
  { key: 'use', label: '模型使用' },
];

const WORK_TABS: ReadonlyArray<{ key: DetailTab; label: string }> = [
  { key: 'intro', label: '模版简介' },
  { key: 'steps', label: '使用说明' },
  { key: 'case', label: '案例' },
  { key: 'tpl', label: '模版内容' },
  { key: 'use', label: '使用' },
];

type UseStatus = { kind: 'ok' | 'error' | 'info'; text: string } | null;

/** 每种操作界面的使用提示 */
const ENGINE_HINTS: Record<TemplateSpec['kind'], string> = {
  form: '逐项填写。每一项都有提示，写不出来时可以先留空。',
  tree: '点「选中」选定一个分支，在下方输入名称后，新分支会添加到它的下面。分支可以改名、删除，也可以直接转成任务。',
  cols: '在每一栏里输入文字，按回车添加一条；点条目右边的 × 可以删除。',
  zones: '先在事项列表里选中一项，再点击格子，事项就会放进去。要调整时重新选中，再点另一个格子。',
  score: '给每一项选 1 到 5 分。条形表示得分高低，下面会显示最弱的一项。',
  list: '逐行录入名称和数字，占比、累计占比或累计值会自动计算。',
  check: '逐条回答「是」或「否」，下面会统计回答「是」的条数。',
};

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function StatusBox({ status }: { status: UseStatus }) {
  if (!status) return null;
  return (
    <div
      className={status.kind === 'ok' ? TPL_NOTE_OK : status.kind === 'error' ? TPL_NOTE_WARN : TPL_NOTE_INFO}
      role={status.kind === 'error' ? 'alert' : undefined}
      data-testid={status.kind === 'ok' ? 'saved-ok' : undefined}
    >
      {status.text}
    </div>
  );
}

/** 详情页共用的外框：返回、标题、五个部分的切换 */
function DetailShell({ title, subtitle, tags, tabs, tab, onTab, onBack, backLabel, children }: {
  title: ReactNode;
  subtitle?: ReactNode;
  tags: ReactNode;
  tabs: ReadonlyArray<{ key: DetailTab; label: string }>;
  tab: DetailTab;
  onTab: (tab: DetailTab) => void;
  onBack: () => void;
  backLabel: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col min-h-0 min-w-0" data-testid="detail">
      <div className="flex flex-wrap items-start gap-2 px-3 sm:px-4 pt-3 flex-shrink-0">
        <button type="button" className={TPL_BUTTON_SECONDARY} onClick={onBack} data-testid="back">
          <ChevronLeft size={16} />{backLabel}
        </button>
        <div className="min-w-0 flex-1 basis-60">
          <h2 className="text-base sm:text-sm font-semibold break-words">{title}</h2>
          {subtitle && <div className="text-xs text-muted-foreground break-words">{subtitle}</div>}
          <div className="mt-1.5 flex flex-wrap gap-1">{tags}</div>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5 px-3 sm:px-4 py-3 flex-shrink-0" data-testid="detail-tabs">
        {tabs.map(t => (
          <button
            type="button"
            key={t.key}
            className={cn('min-h-9 px-3 rounded-lg border text-sm font-medium transition-colors', tab === t.key ? 'border-primary bg-primary/10 text-primary' : 'border-border text-foreground hover:bg-muted')}
            aria-pressed={tab === t.key}
            onClick={() => onTab(t.key)}
            data-testid={`dtab-${t.key}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {/* 每次切换部分都从顶部开始显示 */}
      <div key={tab} className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 pb-4 space-y-3" data-testid="detail-body">
        {children}
      </div>
    </div>
  );
}

function StepsList({ steps, tips }: { steps: readonly string[]; tips?: ReadonlyArray<readonly string[]> }) {
  return (
    <ol className="list-decimal pl-5 space-y-2.5 text-sm leading-relaxed">
      {steps.map((step, i) => (
        <li key={i} className="min-w-0 break-words">
          <span>{step}</span>
          {tips?.[i] && <span className="block text-xs text-muted-foreground">{tips[i][1]}</span>}
        </li>
      ))}
    </ol>
  );
}

function CaseBox({ title, children, note }: { title?: string; children: ReactNode; note?: string }) {
  return (
    <>
      <div className="rounded-lg border border-border p-3 text-sm leading-relaxed break-words">
        {title && <div className="font-semibold mb-1">{title}</div>}
        <div>{children}</div>
      </div>
      {note && <div className="text-xs text-muted-foreground">{note}</div>}
    </>
  );
}

/* ==================== 分析模型 ==================== */

interface ModelDetailProps {
  model: AnalysisModel;
  /** 继续填写某条已保存的记录时传入它的编号 */
  recordId: string | null;
  onBack: () => void;
}

function isOwnRecord(note: Note | undefined, userId: string | null): note is Note {
  return !!note && !!userId && isTemplateRecordNote(note) && note.createdBy === userId && !isNoteDeleted(note.tags);
}

/** 根据一条已保存的记录恢复这次填写；记录已经不存在或读不出来时，改用暂存的内容 */
function initialSession(model: AnalysisModel, recordId: string | null, notes: ReadonlyArray<Note>, userId: string | null): ModelSession {
  if (recordId) {
    const note = notes.find(n => n.id === recordId);
    if (isOwnRecord(note, userId)) {
      const parsed = parseTemplateRecord(note);
      if (parsed.ok) {
        return { workspace: parsed.record.data.workspace, goalId: parsed.record.data.goalId, draft: 'none', recordId, savedContent: null };
      }
    }
  }
  return loadSession(userId, model);
}

export function ModelDetail({ model, recordId, onBack }: ModelDetailProps) {
  const { state, dispatch } = useStore();
  const userId = state.currentUser?.id ?? null;
  const notes = state.notes ?? [];
  // 个人聚焦：「关联目标」只列出本人负责或参与的目标（管理员看全部）
  const goals = useMemo(() => itemsVisibleTo(state.goals, state.currentUser), [state.goals, state.currentUser]);

  // 继续填写某条记录时直接进入「模型使用」
  const [tab, setTab] = useState<DetailTab>(recordId ? 'use' : 'intro');
  const [session, setState] = useState<ModelSession>(() => initialSession(model, recordId, notes, userId));
  const [status, setStatus] = useState<UseStatus>(null);

  /** 每次修改都写进暂存，返回模版库再回来时内容还在 */
  function commit(next: ModelSession) {
    setState(next);
    storeSession(userId, model.id, next);
  }

  /** 改动了填写的内容 */
  function changeWorkspace(workspace: Workspace) {
    setStatus(null);
    commit({ ...session, workspace, draft: session.draft === 'untouched' ? 'modified' : session.draft });
  }

  /** 只是换了一个选中的分支或事项，不算改动草稿 */
  function selectOnly(workspace: Workspace) {
    commit({ ...session, workspace });
  }

  function handleDraft() {
    if (session.draft !== 'none' || hasWorkspaceContent(session.workspace)) {
      if (!window.confirm('生成草稿会替换当前填写的内容，是否继续？')) return;
    }
    commit({ ...session, workspace: draftWorkspace(model), draft: 'untouched' });
    setStatus(null);
    notify('已生成草稿，请逐项确认或修改');
  }

  function handleReset() {
    if ((session.draft !== 'none' || hasWorkspaceContent(session.workspace)) && !window.confirm('清空后这次填写的内容会全部去掉，已经保存的分析记录不受影响。确定清空吗？')) return;
    commit(newSession(model));
    setStatus(null);
  }

  function handleSave() {
    if (!userId) {
      setStatus({ kind: 'error', text: '请先登录，再保存分析记录。' });
      return;
    }
    if (isWorkspaceEmpty(session.workspace)) {
      setStatus({ kind: 'error', text: '还没有填写内容。可以先填写，或点「生成草稿」。' });
      return;
    }
    if (session.draft === 'untouched' && !window.confirm('当前内容还是草稿，确定按草稿原样保存吗？')) return;
    const goal = goals.find(g => g.id === session.goalId) ?? null;
    const data = buildTemplateRecordData(model, session.workspace, goal ? { id: goal.id, title: goal.title } : null, { isDraft: session.draft === 'untouched' });
    const content = JSON.stringify(data);
    // 优先更新这次填写已经保存的那条记录：先按记录编号找，再按上次保存时写入的内容找
    let target = session.recordId ? notes.find(n => n.id === session.recordId) : undefined;
    if (!isOwnRecord(target, userId) && session.savedContent) {
      target = notes.find(n => n.content === session.savedContent);
    }
    const own = isOwnRecord(target, userId) ? target : undefined;
    if (own) {
      dispatch({ type: 'UPDATE_NOTE', payload: { id: own.id, updates: buildTemplateRecordNoteUpdates(data, own.tags, userId) } });
    } else {
      dispatch({ type: 'ADD_NOTE', payload: buildTemplateRecordNote(data, templateRecordCount(notes, userId, model.id) + 1, userId) });
    }
    commit({ ...session, draft: 'none', recordId: own?.id ?? session.recordId, savedContent: content });
    setStatus({
      kind: 'ok',
      text: `已保存为分析记录，可以在「笔记」的「分析记录」文件夹里找到${goal ? `，并已关联到目标「${goal.title}」` : ''}。`,
    });
    notify('已保存为分析记录');
  }

  /** 把一个分支转成一项任务；返回是否已经生成 */
  function convertBranch(node: TreeNode): boolean {
    if (!userId) {
      notify('请先登录，再把分支转成任务');
      return false;
    }
    const goal = goals.find(g => g.id === session.goalId) ?? null;
    const title = node.text.trim().slice(0, 120) || '未命名分支';
    dispatch({ type: 'ADD_TASK', payload: taskPayloadFromText(title, `来源：模版库「${model.name}」的分支：${node.text}`, userId, goal ? goal.id : null, '分析行动项') });
    notify(`已把「${title}」转成一项任务，可以在任务中心查看`);
    return true;
  }

  const linkedGoalMissing = session.goalId !== null && !goals.some(g => g.id === session.goalId);

  const tabs: Record<DetailTab, ReactNode> = {
    intro: (
      <>
        <p className="text-sm leading-relaxed break-words">{model.intro}</p>
        <div className="text-xs text-muted-foreground break-words">来源：{model.origin}（{SOURCE_LABELS[model.source]}）</div>
      </>
    ),
    steps: (
      <>
        <StepsList steps={model.steps.map(s => s[0])} tips={model.steps} />
        <div className={TPL_NOTE_WARN} data-testid="misuse">{model.misuse}</div>
      </>
    ),
    case: (
      <CaseBox title={model.caseStudy.title} note="示例中的人物和数字均为虚构。">{model.caseStudy.story}</CaseBox>
    ),
    tpl: (
      <>
        <ul className="list-disc pl-5 space-y-1 text-sm leading-relaxed break-words">
          {model.templateNotes.map(n => <li key={n}>{n}</li>)}
        </ul>
        <div className="text-xs text-muted-foreground">空白的结构可以在「模型使用」里直接填写。</div>
      </>
    ),
    use: (
      <div className="space-y-3">
        <div className={TPL_NOTE_INFO}>{ENGINE_HINTS[model.spec.kind]}</div>
        <div className={TPL_CARD}>
          <TemplateEngine spec={model.spec} workspace={session.workspace} onChange={changeWorkspace} onSelect={selectOnly} readOnly={false} onConvertBranch={convertBranch} />
        </div>

        <div className={cn(TPL_CARD, 'bg-muted/30 space-y-2')} data-testid="use-actions">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={TPL_BUTTON_SECONDARY} onClick={handleDraft} data-testid="draft">生成草稿</button>
            <label className="flex flex-wrap items-center gap-2 min-w-0 flex-1 basis-56">
              <span className="text-sm text-muted-foreground">关联目标：</span>
              <select
                className={cn(TPL_INPUT, 'w-auto min-w-[150px] max-w-full')}
                value={session.goalId ?? ''}
                onChange={e => { setStatus(null); commit({ ...session, goalId: e.target.value || null }); }}
                data-testid="goal-sel"
              >
                <option value="">（不关联）</option>
                {linkedGoalMissing && <option value={session.goalId ?? ''}>（原先关联的目标已删除，或不在你的范围内）</option>}
                {goals.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
              </select>
            </label>
            <button type="button" className={TPL_BUTTON_PRIMARY} onClick={handleSave} data-testid="save">保存为分析记录</button>
            <button type="button" className={TPL_BUTTON_SECONDARY} onClick={handleReset} data-testid="reset">清空重填</button>
          </div>
          <DraftNote draft={session.draft} />
          {!state.currentUser && <div className="text-xs text-muted-foreground">登录后才能保存分析记录。</div>}
          <div data-testid="save-status"><StatusBox status={status} /></div>
        </div>
      </div>
    ),
  };

  return (
    <DetailShell
      title={<>{model.name} <span className="text-xs font-normal text-muted-foreground break-words">{model.en}</span></>}
      tags={(
        <>
          <span className={TPL_TAG_MODEL}>分析模型</span>
          <span className={TPL_TAG_NEUTRAL}>{SOURCE_LABELS[model.source]}</span>
          <span className={TPL_TAG_NEUTRAL}>{stageName(model.stage)}</span>
        </>
      )}
      tabs={MODEL_TABS}
      tab={tab}
      onTab={setTab}
      onBack={onBack}
      backLabel="返回模版库"
    >
      {tabs[tab]}
    </DetailShell>
  );
}

function DraftNote({ draft }: { draft: ModelSession['draft'] }) {
  if (draft === 'untouched') {
    return (
      <div className={TPL_NOTE_WARN} data-testid="draft-note">
        <span className={TPL_TAG_DRAFT}>当前内容是草稿</span>，需要你确认或修改后再保存。
      </div>
    );
  }
  if (draft === 'modified') {
    return (
      <div className={TPL_NOTE_WARN} data-testid="draft-note">
        <span className={TPL_TAG_DRAFT}>来自草稿</span>，你已经在草稿上做了修改。请确认无误后再保存。
      </div>
    );
  }
  return <div className="text-xs text-muted-foreground">可以先填写，也可以先「生成草稿」再修改。保存后成为一条分析记录，只有你自己可见。</div>;
}

/* ==================== 查看已保存的分析记录 ==================== */

export function RecordView({ record, goalTitle, canEdit, onBack, onContinue, onDelete }: {
  record: TemplateRecord;
  goalTitle: string | null;
  canEdit: boolean;
  onBack: () => void;
  onContinue: () => void;
  onDelete: () => void;
}) {
  const model = getModel(record.data.modelId);
  return (
    <DetailShell
      title={record.title}
      subtitle={record.updatedAt ? `保存于 ${formatTime(record.updatedAt)}` : undefined}
      tags={(
        <>
          <span className={TPL_TAG_MODEL}>分析记录</span>
          <span className={TPL_TAG_NEUTRAL}>{record.data.modelName}</span>
          {goalTitle && <span className={TPL_TAG_NEUTRAL}>关联目标：{goalTitle}</span>}
        </>
      )}
      tabs={[{ key: 'use', label: '填写的内容' }]}
      tab="use"
      onTab={() => undefined}
      onBack={onBack}
      backLabel="返回模版库"
    >
      {model ? (
        <div className={TPL_CARD}>
          <TemplateEngine spec={model.spec} workspace={record.data.workspace} onChange={() => undefined} readOnly />
        </div>
      ) : (
        <div className={TPL_NOTE_WARN}>保存这条记录的模型已不存在，无法按原样显示。</div>
      )}
      <div className="text-xs text-muted-foreground break-words" data-testid="record-summary">
        摘要：{record.data.summary || '（没有填写内容）'}
        {record.data.isDraft && '。这条记录保存时仍是未经修改的草稿。'}
      </div>
      <div className="flex flex-wrap gap-2">
        {canEdit && <button type="button" className={TPL_BUTTON_PRIMARY} onClick={onContinue} data-testid="record-continue">继续填写</button>}
        {canEdit && <button type="button" className={TPL_BUTTON_DANGER} onClick={onDelete} data-testid="record-delete">删除这条记录</button>}
      </div>
    </DetailShell>
  );
}

/* ==================== 工作模版 ==================== */

type WorkUseResult = { kind: 'ok' | 'error' | 'info'; text: string } | null;

/** 模版内容：包含哪些目标、项目、任务、文档及数量 */
function WorkContents({ item }: { item: WorkItem }) {
  if (item.kind === 'builtin') {
    const t: BuiltinProjectTemplate = item.template;
    const planned = plannedTaskCount(t);
    return (
      <div className="space-y-3">
        <div className="text-sm font-semibold">包含的内容</div>
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className={cn(TPL_CARD, 'p-3')}><dt className="text-xs text-muted-foreground">目标</dt><dd className="text-lg font-semibold" data-testid="has-goals">{t.goals.length}</dd></div>
          <div className={cn(TPL_CARD, 'p-3')}><dt className="text-xs text-muted-foreground">项目</dt><dd className="text-lg font-semibold" data-testid="has-projects">{t.projects.length}</dd></div>
          <div className={cn(TPL_CARD, 'p-3')}><dt className="text-xs text-muted-foreground">任务（各项目规划的）</dt><dd className="text-lg font-semibold" data-testid="has-tasks">{planned}</dd></div>
          <div className={cn(TPL_CARD, 'p-3')}><dt className="text-xs text-muted-foreground">文档</dt><dd className="text-lg font-semibold">0</dd></div>
        </dl>
        <div>
          <div className="text-sm font-semibold">目标</div>
          <ul className="mt-1 space-y-1.5 text-sm">
            {t.goals.map((g, i) => (
              <li key={i} className="rounded-lg border border-border p-2 break-words">
                <div className="font-medium">{g.title}</div>
                {g.keyResults.length > 0 && <ul className="mt-1 list-disc pl-4 text-xs text-muted-foreground">{g.keyResults.map((kr, j) => <li key={j}>{kr}</li>)}</ul>}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <div className="text-sm font-semibold">项目</div>
          <ul className="mt-1 flex flex-wrap gap-1.5 text-sm">
            {t.projects.map((p, i) => (
              <li key={i} className="rounded-lg border border-border px-2 py-1 break-words">{p.title}<span className="ml-1.5 text-xs text-muted-foreground">（规划了 {p.taskCount} 个任务）</span></li>
            ))}
          </ul>
        </div>
        <div className={TPL_NOTE_INFO} data-testid="content-note">
          一键部署会生成上面的 {t.goals.length} 个目标和 {t.projects.length} 个项目。各项目规划的标准任务（共 {planned} 个）不会自动创建，部署后需要在项目里添加。
        </div>
      </div>
    );
  }

  // 整组模板：这里列出模板里的事项，不显示原始内容
  if (item.kind === 'team' && item.bundle) {
    const bundle = bundleData(item.template);
    const counts = bundle ? describeBundle(bundle) : '';
    return (
      <div className="space-y-3">
        <div className="text-sm font-semibold">包含的内容</div>
        <div className="text-sm" data-testid="bundle-content-summary">{counts}</div>
        <ul className="space-y-1 text-sm">
          {(bundle?.items ?? []).map(i => <li key={i.key} className="break-all"><span className="text-xs text-muted-foreground mr-1">{{ goal: '目标', project: '项目', task: '任务' }[i.kind]}</span>{i.title}</li>)}
        </ul>
        <div className="text-sm break-words">{item.template.description || '这个模板没有填写说明。'}</div>
        <div className={TPL_NOTE_INFO}>整组模板创建时会一次生成上面的全部事项，并恢复它们之间的归属和前置关系。</div>
      </div>
    );
  }
  const tpl: Template = item.template;
  const data = readTemplateContent(tpl.content);
  const detail = data
    ? [textLine('名称', data.title), textLine('说明', data.description)].filter(Boolean)
    : (tpl.content || '').trim();
  return (
    <div className="space-y-3">
      <div className="text-sm font-semibold">包含的内容</div>
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {(['goal', 'project', 'task', 'document'] as const).map(type => (
          <div key={type} className={cn(TPL_CARD, 'p-3')}>
            <dt className="text-xs text-muted-foreground">{typeLabels[type]}</dt>
            <dd className="text-lg font-semibold" data-testid={`has-${type}`}>{tpl.type === type ? 1 : 0}</dd>
          </div>
        ))}
      </dl>
      <div className="text-sm break-words">{tpl.description || '这个模板没有填写说明。'}</div>
      {detail && (
        <div>
          <div className="text-sm font-semibold">模板内容</div>
          <pre className="mt-1 whitespace-pre-wrap break-words rounded-lg border border-border bg-muted/20 p-2 text-xs leading-relaxed" data-testid="team-content">{detail}</pre>
        </div>
      )}
      <div className={TPL_NOTE_INFO}>
        {tpl.type === 'task' ? '从模板创建时会生成 1 项任务。' : tpl.type === 'goal' ? '从模板创建时会生成 1 个目标。' : tpl.type === 'project' ? '从模板创建时会生成 1 个项目。' : '用此模板会新建 1 篇笔记。'}
      </div>
    </div>
  );
}

function textLine(label: string, value: unknown): string {
  return typeof value === 'string' && value.trim() ? `${label}：${value}` : '';
}

export function WorkDetail({ item, onBack, onOpenNotes }: { item: WorkItem; onBack: () => void; onOpenNotes?: () => void }) {
  const [tab, setTab] = useState<DetailTab>('intro');
  const isBuiltin = item.kind === 'builtin';

  const tabs: Record<DetailTab, ReactNode> = {
    intro: (
      <>
        <p className="text-sm leading-relaxed break-words">{item.intro}</p>
        <div className="text-xs text-muted-foreground">
          {isBuiltin ? '内置项目模板，与「管理中心 › 模板市场」是同一份模板。' : `团队自己保存的${typeLabels[item.template.type]}模板。`}
        </div>
      </>
    ),
    steps: <StepsList steps={item.steps} />,
    case: <CaseBox>{item.example}</CaseBox>,
    tpl: <WorkContents item={item} />,
    use: item.kind === 'team' && item.bundle ? <BundleWorkUse item={item} /> : <WorkUse item={item} onOpenNotes={onOpenNotes} />,
  };

  return (
    <DetailShell
      title={item.name}
      tags={(
        <>
          <span className={TPL_TAG_WORK}>工作模版</span>
          <span className={TPL_TAG_NEUTRAL}>{isBuiltin ? '内置项目模板' : '团队自定义'}</span>
          {!isBuiltin && <span className={TPL_TAG_NEUTRAL}>{typeLabels[item.template.type]}</span>}
          <span className={TPL_TAG_NEUTRAL}>{stageName(item.stage)}</span>
        </>
      )}
      tabs={WORK_TABS}
      tab={tab}
      onTab={setTab}
      onBack={onBack}
      backLabel="返回模版库"
    >
      {tabs[tab]}
    </DetailShell>
  );
}

const NOTE_FOLDERS = FOLDERS.filter(f => f !== '全部');

/** 整组模板的使用：打开确认窗口，一次性创建模板里的全部事项 */
function BundleWorkUse({ item }: { item: WorkItem }) {
  const [open, setOpen] = useState(false);
  if (item.kind !== 'team') return null;
  const data = bundleData(item.template);
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground" data-testid="bundle-work-summary">这是一个整组模板：{data ? describeBundle(data) : ''}。创建时可以指定名称后缀、开始日期和负责人，新事项都还没有开始，进度为 0。</p>
      <button type="button" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors cursor-pointer min-h-[40px]" onClick={() => setOpen(true)} data-testid="bundle-work-use">从整组模板创建</button>
      {open && <CreateFromBundleModal templates={[item.template]} tpl={item.template} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** 工作模版的使用：一键部署，或从模板创建 */
function WorkUse({ item, onOpenNotes }: { item: WorkItem; onOpenNotes?: () => void }) {
  const { state, dispatch } = useStore();
  const userId = state.currentUser?.id ?? null;
  const [result, setResult] = useState<WorkUseResult>(null);
  const formId = useId();

  // 目标、项目模板：先带入名称和说明，确认后再创建（与目标页、项目页的「从模板创建」相同）
  const [goalDraft, setGoalDraft] = useState(() => (item.kind === 'team' && item.template.type === 'goal' ? goalDraftFromTemplate(item.template) : null));
  const [projectDraft, setProjectDraft] = useState(() => (item.kind === 'team' && item.template.type === 'project' ? projectDraftFromTemplate(item.template) : null));
  const [folder, setFolder] = useState('工作');

  function needLogin(): boolean {
    if (userId) return false;
    setResult({ kind: 'error', text: '请先登录后再使用这个模版。' });
    return true;
  }

  function handleDeploy() {
    if (item.kind !== 'builtin' || needLogin()) return;
    const t = item.template;
    if (!window.confirm(`将按「${t.name}」创建 ${t.goals.length} 个目标和 ${t.projects.length} 个项目，负责人是你，确定部署吗？`)) return;
    const r = deployProjectTemplate(t, dispatch, userId as string);
    setResult({ kind: 'ok', text: `已部署：生成 目标 ${r.goals} 个、项目 ${r.projects} 个，负责人是你。可以到目标页和项目页查看。` });
    notify('已部署到团队');
  }

  function handleCreateTask() {
    if (item.kind !== 'team' || needLogin()) return;
    const payload = taskPayloadFromTemplate(item.template, userId as string);
    dispatch({ type: 'ADD_TASK', payload });
    setResult({ kind: 'ok', text: `已创建任务「${payload.title}」，可以到任务中心查看。` });
  }

  function handleCreateGoal() {
    if (!goalDraft || needLogin() || !goalDraft.title.trim()) return;
    const payload = goalPayloadFromDraft({ ...goalDraft, title: goalDraft.title.trim() }, userId as string);
    dispatch({ type: 'ADD_GOAL', payload });
    setResult({ kind: 'ok', text: `已创建目标「${payload.title}」，可以到目标页补充关键结果和期限。` });
  }

  function handleCreateProject() {
    if (!projectDraft || needLogin() || !projectDraft.title.trim()) return;
    const payload = projectPayloadFromDraft({ ...projectDraft, title: projectDraft.title.trim() }, userId as string);
    dispatch({ type: 'ADD_PROJECT', payload });
    setResult({ kind: 'ok', text: `已创建项目「${payload.title}」，可以到项目页指定负责人和时间。` });
  }

  function handleCreateNote() {
    if (item.kind !== 'team' || needLogin()) return;
    const tpl = item.template;
    dispatch({
      type: 'ADD_NOTE',
      payload: {
        title: tpl.title || '新建笔记', content: noteHtmlFromContent(tpl.content), folder, color: '#ffffff', isPinned: false,
        category: tpl.category || '', tags: [], linkedItemId: null, linkedItemType: null,
        createdBy: userId as string, updatedBy: userId as string,
      },
    });
    setResult({ kind: 'ok', text: `已新建笔记「${tpl.title}」，放在「${folder}」文件夹里，可以继续编辑。`, });
  }

  async function handleCopy() {
    if (item.kind !== 'team') return;
    try {
      await navigator.clipboard.writeText(item.template.content);
      setResult({ kind: 'info', text: '模版内容已复制。' });
    } catch {
      setResult({ kind: 'error', text: '当前环境无法自动复制，请在「模版内容」里选择文字复制。' });
    }
  }

  if (item.kind === 'builtin') {
    const t = item.template;
    return (
      <div className={cn(TPL_CARD, 'space-y-3')} data-testid="work-use">
        <div>
          <div className="text-sm font-semibold">一键部署到团队</div>
          <div className="text-xs text-muted-foreground">与「管理中心 › 模板市场」的一键部署是同一个功能。部署后生成的目标和项目由你负责，可以按实际情况修改名称、负责人和截止时间。</div>
        </div>
        <div className="text-xs text-muted-foreground" data-testid="deploy-note">
          部署后生成：目标 {t.goals.length} 个、项目 {t.projects.length} 个，负责人都是你（各项目规划的标准任务不会自动创建）。
        </div>
        <button type="button" className={TPL_BUTTON_PRIMARY} onClick={handleDeploy} data-testid="deploy">一键部署到团队</button>
        <div data-testid="deploy-result"><StatusBox status={result} /></div>
      </div>
    );
  }

  const tpl = item.template;
  return (
    <div className={cn(TPL_CARD, 'space-y-3')} data-testid="work-use">
      <div>
        <div className="text-sm font-semibold">从模板创建</div>
        <div className="text-xs text-muted-foreground">
          {tpl.type === 'task' && '与任务页的「使用模板创建」相同：直接生成一项任务。'}
          {tpl.type === 'goal' && '与目标页的「从模板创建」相同：先带入名称和说明，确认后创建目标。'}
          {tpl.type === 'project' && '与项目页的「从模板创建」相同：先带入名称和说明，确认后创建项目。'}
          {tpl.type === 'document' && '用这个模板新建一篇笔记，再到笔记里填写具体内容。'}
        </div>
      </div>

      {tpl.type === 'task' && (
        <>
          <div className="text-xs text-muted-foreground" data-testid="deploy-note">创建后生成：任务 1 项。</div>
          <button type="button" className={TPL_BUTTON_PRIMARY} onClick={handleCreateTask} data-testid="deploy">从模板创建</button>
        </>
      )}

      {tpl.type === 'goal' && goalDraft && (
        <>
          <div className="min-w-0">
            <label className={TPL_LABEL} htmlFor={`${formId}-goal-title`}>目标名称</label>
            <input id={`${formId}-goal-title`} className={TPL_INPUT} value={goalDraft.title} onChange={e => setGoalDraft({ ...goalDraft, title: e.target.value })} data-testid="create-title" />
          </div>
          <div className="min-w-0">
            <label className={TPL_LABEL} htmlFor={`${formId}-goal-desc`}>说明</label>
            <textarea id={`${formId}-goal-desc`} className={TPL_TEXTAREA} value={goalDraft.description} onChange={e => setGoalDraft({ ...goalDraft, description: e.target.value })} data-testid="create-desc" />
          </div>
          <div className="text-xs text-muted-foreground" data-testid="deploy-note">创建后生成：目标 1 个。关键结果和期限创建后到目标页补充。</div>
          <button type="button" className={TPL_BUTTON_PRIMARY} onClick={handleCreateGoal} disabled={!goalDraft.title.trim()} data-testid="deploy">创建目标</button>
        </>
      )}

      {tpl.type === 'project' && projectDraft && (
        <>
          <div className="min-w-0">
            <label className={TPL_LABEL} htmlFor={`${formId}-project-title`}>项目名称</label>
            <input id={`${formId}-project-title`} className={TPL_INPUT} value={projectDraft.title} onChange={e => setProjectDraft({ ...projectDraft, title: e.target.value })} data-testid="create-title" />
          </div>
          <div className="min-w-0">
            <label className={TPL_LABEL} htmlFor={`${formId}-project-desc`}>说明</label>
            <textarea id={`${formId}-project-desc`} className={TPL_TEXTAREA} value={projectDraft.description} onChange={e => setProjectDraft({ ...projectDraft, description: e.target.value })} data-testid="create-desc" />
          </div>
          <div className="text-xs text-muted-foreground" data-testid="deploy-note">创建后生成：项目 1 个。负责人和时间创建后到项目页设置。</div>
          <button type="button" className={TPL_BUTTON_PRIMARY} onClick={handleCreateProject} disabled={!projectDraft.title.trim()} data-testid="deploy">创建项目</button>
        </>
      )}

      {tpl.type === 'document' && (
        <>
          <div className="min-w-0">
            <label className={TPL_LABEL} htmlFor={`${formId}-folder`}>新建笔记放在哪个文件夹</label>
            <select id={`${formId}-folder`} className={cn(TPL_INPUT, 'w-auto min-w-[150px] max-w-full')} value={folder} onChange={e => setFolder(e.target.value)} data-testid="note-folder">
              {NOTE_FOLDERS.map(f => <option key={f} value={f}>{f}</option>)}
            </select>
            <div className="mt-1 text-xs text-muted-foreground">「工作」文件夹里的笔记全团队可见，其他文件夹只有本人可见。</div>
          </div>
          <div className="text-xs text-muted-foreground" data-testid="deploy-note">创建后生成：笔记 1 篇。</div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={TPL_BUTTON_PRIMARY} onClick={handleCreateNote} data-testid="deploy">用此模板新建笔记</button>
            <button type="button" className={TPL_BUTTON_SECONDARY} onClick={handleCopy} data-testid="copy-content"><Copy size={14} />复制模版内容</button>
            {onOpenNotes && (
              <button type="button" className={TPL_BUTTON_SECONDARY} onClick={onOpenNotes} data-testid="open-notes">去笔记中编辑</button>
            )}
          </div>
        </>
      )}

      <div data-testid="deploy-result"><StatusBox status={result} /></div>
    </div>
  );
}
