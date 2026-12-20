/**
 * 模版库 · 首页
 *
 * 顶部是标题和数量，然后是五个阶段、搜索和筛选、六个「按问题找」，
 * 下面分两组列出分析模型和工作模版，最后是本人保存过的分析记录。
 * 搜索框自己保存输入的文字：输入过程中不查找，点「搜索」或按回车才查找，所以不会打断中文输入法。
 */
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  CATEGORY_OPTIONS, MODELS, QUESTIONS, SOURCE_LABELS, STAGES, stageName,
  type AnalysisModel, type CategoryKey,
} from '@/lib/templateLibrary';
import { workCategoryLabel, workEmptyMessage, type LibraryFilters, type LibraryResult, type WorkItem } from '@/lib/templateSearch';
import type { TemplateRecord, UnreadableTemplateRecord } from '@/lib/templateRecord';
import { typeLabels } from '@/pages/admin/constants';
import { cn } from '@/lib/utils';
import {
  TPL_BUTTON_DANGER, TPL_BUTTON_PRIMARY, TPL_BUTTON_SECONDARY, TPL_CARD, TPL_INPUT, TPL_NOTE_WARN,
  TPL_TAG_MODEL, TPL_TAG_NEUTRAL, TPL_TAG_WORK,
} from './templateStyles';
import { useSe27 } from '@/hooks/useSe27';
import { PhoneTools } from './mobileSlimUi';
import { useFocusSearchOnRequest, useKnowledgePhone } from './mobileSlim';

export interface LibraryHomeProps {
  filters: LibraryFilters;
  /** 修改查找条件（阶段、类型、领域、问题，以及搜索后得到的关键词） */
  onFilters: (patch: Partial<LibraryFilters>) => void;
  /** 「清空」：去掉关键词和问题，类型与领域恢复为全部（与演示相同） */
  onClearSearch: () => void;
  result: LibraryResult;
  totalWorks: number;
  records: TemplateRecord[];
  unreadable: UnreadableTemplateRecord[];
  loggedIn: boolean;
  goalTitleOf: (goalId: string | null) => string;
  onOpenModel: (id: AnalysisModel['id']) => void;
  onOpenWork: (id: string) => void;
  onOpenRecord: (id: string) => void;
  onContinueRecord: (record: TemplateRecord) => void;
  onDeleteRecord: (record: TemplateRecord) => void;
}

/** 是否是「按回车确认」：中文输入法选字时按的回车不算 */
function isConfirmEnter(e: KeyboardEvent<HTMLElement>): boolean {
  return e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229;
}

/** focusable：手机上传入 true，壳层顶栏菜单里的「搜索」会把焦点放进这个输入框 */
function SearchBox({ initial, onSearch, onClear, focusable }: { initial: string; onSearch: (keyword: string) => void; onClear: () => void; focusable?: boolean }) {
  const [text, setText] = useState(initial);
  const inputRef = useRef<HTMLInputElement>(null);

  function search() {
    onSearch(text.trim());
  }

  return (
    <div className="flex flex-1 min-w-[210px] items-center gap-2">
      <input
        ref={inputRef}
        className={TPL_INPUT}
        placeholder="输入名称或关键词，例如：九宫格、OKR、投诉、7S"
        aria-label="搜索分析模型和工作模版"
        value={text}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (isConfirmEnter(e)) { e.preventDefault(); search(); } }}
        data-testid="search"
        data-search-input={focusable || undefined}
      />
      <button type="button" className={TPL_BUTTON_PRIMARY} onClick={search} data-testid="search-btn">搜索</button>
      <button
        type="button"
        className={TPL_BUTTON_SECONDARY}
        onClick={() => { setText(''); onClear(); inputRef.current?.focus(); }}
        data-testid="search-clear"
      >
        清空
      </button>
    </div>
  );
}

/** 点选按钮：阶段、问题 */
function ChoiceButton({ active, onClick, children, testId, ariaLabel }: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  testId: string;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      className={cn('min-h-[44px] md:min-h-9 px-3 rounded-lg border text-left text-sm transition-colors break-words', active ? 'border-primary bg-primary/10 text-primary font-medium' : 'border-border text-foreground hover:bg-muted')}
      aria-pressed={active}
      aria-label={ariaLabel}
      onClick={onClick}
      data-testid={testId}
    >
      {children}
    </button>
  );
}

function EmptyLine({ children, testId }: { children: ReactNode; testId?: string }) {
  return <div className="text-sm text-muted-foreground break-words" data-testid={testId}>{children}</div>;
}

function ModelCard({ model, matchedIn, onOpen }: { model: AnalysisModel; matchedIn: string | undefined; onOpen: () => void }) {
  // 施耐德2027 的「报告与模版外观」图层打开时，卡片顶部加一块封面
  const se27Charts = useSe27().charts;
  return (
    <button
      type="button"
      className="flex min-h-9 min-w-0 flex-col items-stretch gap-1.5 rounded-xl border border-border bg-card p-3 text-left transition-colors hover:border-primary/60 hover:shadow-sm"
      onClick={onOpen}
      data-testid={`item-${model.id}`}
      data-kind="model"
    >
      {se27Charts && <span data-se27-el="tpl-cover" data-tone={(model.name.length + model.en.length) % 3} aria-hidden="true" />}
      <span className="text-sm font-medium break-words">{model.name}</span>
      <span className="text-xs text-muted-foreground break-words">{model.en}</span>
      <span className="line-clamp-3 text-xs text-muted-foreground break-words">{model.intro}</span>
      <span className="flex flex-wrap gap-1">
        <span className={TPL_TAG_MODEL}>分析模型</span>
        <span className={TPL_TAG_NEUTRAL}>{SOURCE_LABELS[model.source]}</span>
        <span className={TPL_TAG_NEUTRAL}>{stageName(model.stage)}</span>
        {matchedIn && <span className={TPL_TAG_NEUTRAL}>关键词出现在：{matchedIn}</span>}
      </span>
    </button>
  );
}

function WorkCard({ item, matchedIn, onOpen }: { item: WorkItem; matchedIn: string | undefined; onOpen: () => void }) {
  // 施耐德2027 的「报告与模版外观」图层打开时，卡片顶部加一块封面
  const se27Charts = useSe27().charts;
  return (
    <button
      type="button"
      className="flex min-h-9 min-w-0 flex-col items-stretch gap-1.5 rounded-xl border border-border bg-card p-3 text-left transition-colors hover:border-primary/60 hover:shadow-sm"
      onClick={onOpen}
      data-testid={`item-${item.id}`}
      data-kind="work"
    >
      {se27Charts && <span data-se27-el="tpl-cover" data-tone={item.name.length % 3} aria-hidden="true" />}
      <span className="text-sm font-medium break-words">{item.name}</span>
      <span className="line-clamp-3 text-xs text-muted-foreground break-words">{item.intro}</span>
      <span className="flex flex-wrap gap-1">
        <span className={TPL_TAG_WORK}>工作模版</span>
        <span className={TPL_TAG_NEUTRAL}>{item.kind === 'builtin' ? '内置项目模板' : `团队自定义 · ${typeLabels[item.template.type]}`}</span>
        <span className={TPL_TAG_NEUTRAL}>{workCategoryLabel(item)}</span>
        <span className={TPL_TAG_NEUTRAL}>{stageName(item.stage)}</span>
        {matchedIn && <span className={TPL_TAG_NEUTRAL}>关键词出现在：{matchedIn}</span>}
      </span>
    </button>
  );
}

export function TemplateLibraryHome(props: LibraryHomeProps) {
  const { filters, result } = props;
  const isPhone = useKnowledgePhone();
  useFocusSearchOnRequest(isPhone);
  const byQuestion = filters.questionId !== null;
  const nothingShown = !result.showModels && !result.showWorks;

  return (
    <div className="flex flex-1 flex-col min-h-0 min-w-0" data-testid="tpl-pane">
      {/* 电脑上从上到下依次是说明、按阶段浏览、搜索与筛选、分析模型、工作模版、我的分析记录。
          手机上（见 mobileSlim.ts）：前三块放进默认收起的工具栏块，主屏直接是分析模型、工作模版和分析记录 */}
      {isPhone ? (
        <>
          <PhoneTools testId="tpl-tools" className="max-h-[60vh] overflow-y-auto">
            <div className="space-y-3">
            <section className={TPL_CARD} data-testid="tpl-head">
              <h2 className="text-base font-semibold">模版库</h2>
              <p className="mt-0.5 text-xs text-muted-foreground break-words">按五个阶段浏览，或按问题、类型、领域和关键词查找。这里同时收录分析模型和工作模版。</p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <span className={TPL_TAG_MODEL} data-testid="tpl-count-models">分析模型 {MODELS.length} 个</span>
                <span className={TPL_TAG_WORK} data-testid="tpl-count-works">工作模版 {props.totalWorks} 个</span>
                <span className="text-muted-foreground" data-testid="tpl-showing">
                  当前显示：分析模型 {result.models.length} 个、工作模版 {result.works.length} 个{result.filtered ? '（已按条件筛选）' : ''}
                </span>
              </div>
            </section>

            <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2" data-testid="stages" aria-label="按阶段浏览">
              <button
                type="button"
                className={cn('rounded-xl border p-2.5 text-left min-w-0 transition-colors', !byQuestion && filters.stage === 'all' ? 'border-primary bg-primary/5' : 'border-border bg-card hover:bg-muted/50')}
                aria-pressed={!byQuestion && filters.stage === 'all'}
                onClick={() => props.onFilters({ stage: 'all', questionId: null })}
                data-testid="stage-all"
              >
                <span className="block text-sm font-semibold">全部</span>
                <span className="block text-xs text-muted-foreground break-words">查看所有分析模型和工作模版（{MODELS.length + props.totalWorks} 个）</span>
              </button>
              {STAGES.map(stage => {
                const active = !byQuestion && filters.stage === stage.key;
                return (
                  <button
                    type="button"
                    key={stage.key}
                    className={cn('rounded-xl border p-2.5 text-left min-w-0 transition-colors', active ? 'border-primary bg-primary/5' : 'border-border bg-card hover:bg-muted/50')}
                    aria-pressed={active}
                    onClick={() => props.onFilters({ stage: stage.key, questionId: null })}
                    data-testid={`stage-${stage.key}`}
                  >
                    <span className="block text-sm font-semibold">{stage.name}</span>
                    <span className="block text-xs text-muted-foreground break-words">{stage.question}</span>
                  </button>
                );
              })}
            </section>

            <section className={TPL_CARD} data-testid="tpl-filters">
              <div className="flex flex-wrap items-center gap-2">
                <SearchBox
                  initial={filters.keyword}
                  onSearch={keyword => props.onFilters({ keyword })}
                  onClear={props.onClearSearch}
                focusable={isPhone}
                />
                <select
                  className={cn(TPL_INPUT, 'w-auto min-w-[120px] max-w-full')}
                  aria-label="按类型筛选"
                  value={filters.type}
                  onChange={e => props.onFilters({ type: e.target.value as LibraryFilters['type'] })}
                  data-testid="type-sel"
                >
                  <option value="all">全部类型</option>
                  <option value="model">分析模型</option>
                  <option value="work">工作模版</option>
                </select>
                <select
                  className={cn(TPL_INPUT, 'w-auto min-w-[130px] max-w-full')}
                  aria-label="按领域筛选"
                  value={filters.category}
                  onChange={e => props.onFilters({ category: e.target.value as CategoryKey })}
                  data-testid="cat-sel"
                >
                  {CATEGORY_OPTIONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">按问题找：</span>
                {QUESTIONS.map(q => (
                  <ChoiceButton
                    key={q.id}
                    active={filters.questionId === q.id}
                    onClick={() => props.onFilters({ questionId: filters.questionId === q.id ? null : q.id })}
                    testId={`q-${q.id}`}
                  >
                    {q.question}
                  </ChoiceButton>
                ))}
                {byQuestion && <ChoiceButton active={false} onClick={() => props.onFilters({ questionId: null })} testId="q-clear">清除问题</ChoiceButton>}
              </div>
            </section>
            </div>
          </PhoneTools>
          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
        {nothingShown && (
          <div className={TPL_CARD}>
            <EmptyLine>「按问题找」只查找分析模型。要看工作模版，请把类型改回「全部类型」或清除所选的问题。</EmptyLine>
          </div>
        )}

        {result.showModels && (
          <section className={TPL_CARD} data-testid="group-m">
            <h3 className="mb-3 flex flex-wrap items-center gap-2 text-sm font-semibold">
              分析模型<span className={TPL_TAG_MODEL}>帮你想清楚</span>
            </h3>
            {result.models.length > 0 ? (
              <div className="grid grid-cols-1 min-[480px]:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
                {result.models.map(model => (
                  <ModelCard key={model.id} model={model} matchedIn={filters.keyword ? result.matchFields.get(model.id) : undefined} onOpen={() => props.onOpenModel(model.id)} />
                ))}
              </div>
            ) : (
              <EmptyLine testId="no-model">
                {byQuestion
                  ? '这个问题对应的分析模型没有找到。'
                  : result.modelEmptyByKeyword
                    ? <>没有找到名称或内容包含「{filters.keyword.trim()}」的分析模型。</>
                    : '当前条件下没有分析模型。'}
              </EmptyLine>
            )}
          </section>
        )}

        {result.showWorks && (
          <section className={TPL_CARD} data-testid="group-w">
            <h3 className="mb-3 flex flex-wrap items-center gap-2 text-sm font-semibold">
              工作模版<span className={TPL_TAG_WORK}>帮你直接做事</span>
              <span className="text-xs font-normal text-muted-foreground">内置模板与「管理中心 › 模板市场」是同一份数据</span>
            </h3>
            {result.works.length > 0 ? (
              <div className="grid grid-cols-1 min-[480px]:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
                {result.works.map(item => (
                  <WorkCard key={item.id} item={item} matchedIn={filters.keyword ? result.matchFields.get(item.id) : undefined} onOpen={() => props.onOpenWork(item.id)} />
                ))}
              </div>
            ) : (
              <EmptyLine testId="no-work">{workEmptyMessage(result.workEmpty, filters)}</EmptyLine>
            )}
          </section>
        )}

        <section className={TPL_CARD} data-testid="tpl-records">
          <h3 className="flex flex-wrap items-baseline gap-2 text-sm font-semibold">
            我的分析记录
            <span className="text-xs font-normal text-muted-foreground">
              共 {props.records.length} 条。保存在「笔记」的「分析记录」文件夹里，只有本人可见。
            </span>
          </h3>
          {!props.loggedIn && <p className="mt-1 text-xs text-muted-foreground">登录后可以看到自己保存的分析记录。</p>}
          {props.records.length === 0 && props.unreadable.length === 0 && (
            <p className="mt-2 text-xs text-muted-foreground">还没有分析记录。打开一个分析模型，在「模型使用」里填写后保存，就会出现在这里。</p>
          )}
          <ul className="mt-1 divide-y divide-border/60">
            {props.records.map(record => {
              const goal = props.goalTitleOf(record.data.goalId) || record.data.goalTitle || '';
              return (
                <li key={record.id} className="flex flex-wrap items-center gap-2 py-2" data-testid={`record-${record.id}`}>
                  <div className="min-w-0 flex-1 basis-56">
                    <button type="button" className="text-left text-sm font-medium break-words hover:text-primary" onClick={() => props.onOpenRecord(record.id)}>
                      {record.title}
                    </button>
                    <div className="text-xs text-muted-foreground break-words">
                      {record.data.modelName}{goal ? ` · 关联：${goal}` : ''}
                      {record.updatedAt ? ` · ${record.updatedAt.slice(0, 10)}` : ''}
                    </div>
                  </div>
                  <button type="button" className={TPL_BUTTON_SECONDARY} onClick={() => props.onOpenRecord(record.id)} data-testid={`record-view-${record.id}`}>查看</button>
                  <button type="button" className={TPL_BUTTON_SECONDARY} onClick={() => props.onContinueRecord(record)} data-testid={`record-continue-${record.id}`}>继续填写</button>
                  <button type="button" className={TPL_BUTTON_DANGER} onClick={() => props.onDeleteRecord(record)} data-testid={`record-delete-${record.id}`}>删除</button>
                </li>
              );
            })}
          </ul>
          {props.unreadable.length > 0 && (
            <div className={cn(TPL_NOTE_WARN, 'mt-2')} data-testid="tpl-records-unreadable">
              <div className="mb-1 font-medium">有 {props.unreadable.length} 条记录的内容无法读取（例如在笔记里被改动过）。这些记录不影响其他记录，可以在「笔记」的「分析记录」文件夹里查看或删除。</div>
              <ul className="space-y-0.5">
                {props.unreadable.map(u => <li key={u.id} className="break-words">{u.title || '无标题'}：{u.reason}</li>)}
              </ul>
            </div>
          )}
        </section>
          </div>
        </>
      ) : (
      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3">

        <section className={TPL_CARD} data-testid="tpl-head">
          <h2 className="text-base font-semibold">模版库</h2>
          <p className="mt-0.5 text-xs text-muted-foreground break-words">按五个阶段浏览，或按问题、类型、领域和关键词查找。这里同时收录分析模型和工作模版。</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <span className={TPL_TAG_MODEL} data-testid="tpl-count-models">分析模型 {MODELS.length} 个</span>
            <span className={TPL_TAG_WORK} data-testid="tpl-count-works">工作模版 {props.totalWorks} 个</span>
            <span className="text-muted-foreground" data-testid="tpl-showing">
              当前显示：分析模型 {result.models.length} 个、工作模版 {result.works.length} 个{result.filtered ? '（已按条件筛选）' : ''}
            </span>
          </div>
        </section>

        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2" data-testid="stages" aria-label="按阶段浏览">
          <button
            type="button"
            className={cn('rounded-xl border p-2.5 text-left min-w-0 transition-colors', !byQuestion && filters.stage === 'all' ? 'border-primary bg-primary/5' : 'border-border bg-card hover:bg-muted/50')}
            aria-pressed={!byQuestion && filters.stage === 'all'}
            onClick={() => props.onFilters({ stage: 'all', questionId: null })}
            data-testid="stage-all"
          >
            <span className="block text-sm font-semibold">全部</span>
            <span className="block text-xs text-muted-foreground break-words">查看所有分析模型和工作模版（{MODELS.length + props.totalWorks} 个）</span>
          </button>
          {STAGES.map(stage => {
            const active = !byQuestion && filters.stage === stage.key;
            return (
              <button
                type="button"
                key={stage.key}
                className={cn('rounded-xl border p-2.5 text-left min-w-0 transition-colors', active ? 'border-primary bg-primary/5' : 'border-border bg-card hover:bg-muted/50')}
                aria-pressed={active}
                onClick={() => props.onFilters({ stage: stage.key, questionId: null })}
                data-testid={`stage-${stage.key}`}
              >
                <span className="block text-sm font-semibold">{stage.name}</span>
                <span className="block text-xs text-muted-foreground break-words">{stage.question}</span>
              </button>
            );
          })}
        </section>

        <section className={TPL_CARD} data-testid="tpl-filters">
          <div className="flex flex-wrap items-center gap-2">
            <SearchBox
              initial={filters.keyword}
              onSearch={keyword => props.onFilters({ keyword })}
              onClear={props.onClearSearch}
            />
            <select
              className={cn(TPL_INPUT, 'w-auto min-w-[120px] max-w-full')}
              aria-label="按类型筛选"
              value={filters.type}
              onChange={e => props.onFilters({ type: e.target.value as LibraryFilters['type'] })}
              data-testid="type-sel"
            >
              <option value="all">全部类型</option>
              <option value="model">分析模型</option>
              <option value="work">工作模版</option>
            </select>
            <select
              className={cn(TPL_INPUT, 'w-auto min-w-[130px] max-w-full')}
              aria-label="按领域筛选"
              value={filters.category}
              onChange={e => props.onFilters({ category: e.target.value as CategoryKey })}
              data-testid="cat-sel"
            >
              {CATEGORY_OPTIONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">按问题找：</span>
            {QUESTIONS.map(q => (
              <ChoiceButton
                key={q.id}
                active={filters.questionId === q.id}
                onClick={() => props.onFilters({ questionId: filters.questionId === q.id ? null : q.id })}
                testId={`q-${q.id}`}
              >
                {q.question}
              </ChoiceButton>
            ))}
            {byQuestion && <ChoiceButton active={false} onClick={() => props.onFilters({ questionId: null })} testId="q-clear">清除问题</ChoiceButton>}
          </div>
        </section>

        {nothingShown && (
          <div className={TPL_CARD}>
            <EmptyLine>「按问题找」只查找分析模型。要看工作模版，请把类型改回「全部类型」或清除所选的问题。</EmptyLine>
          </div>
        )}

        {result.showModels && (
          <section className={TPL_CARD} data-testid="group-m">
            <h3 className="mb-3 flex flex-wrap items-center gap-2 text-sm font-semibold">
              分析模型<span className={TPL_TAG_MODEL}>帮你想清楚</span>
            </h3>
            {result.models.length > 0 ? (
              <div className="grid grid-cols-1 min-[480px]:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
                {result.models.map(model => (
                  <ModelCard key={model.id} model={model} matchedIn={filters.keyword ? result.matchFields.get(model.id) : undefined} onOpen={() => props.onOpenModel(model.id)} />
                ))}
              </div>
            ) : (
              <EmptyLine testId="no-model">
                {byQuestion
                  ? '这个问题对应的分析模型没有找到。'
                  : result.modelEmptyByKeyword
                    ? <>没有找到名称或内容包含「{filters.keyword.trim()}」的分析模型。</>
                    : '当前条件下没有分析模型。'}
              </EmptyLine>
            )}
          </section>
        )}

        {result.showWorks && (
          <section className={TPL_CARD} data-testid="group-w">
            <h3 className="mb-3 flex flex-wrap items-center gap-2 text-sm font-semibold">
              工作模版<span className={TPL_TAG_WORK}>帮你直接做事</span>
              <span className="text-xs font-normal text-muted-foreground">内置模板与「管理中心 › 模板市场」是同一份数据</span>
            </h3>
            {result.works.length > 0 ? (
              <div className="grid grid-cols-1 min-[480px]:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
                {result.works.map(item => (
                  <WorkCard key={item.id} item={item} matchedIn={filters.keyword ? result.matchFields.get(item.id) : undefined} onOpen={() => props.onOpenWork(item.id)} />
                ))}
              </div>
            ) : (
              <EmptyLine testId="no-work">{workEmptyMessage(result.workEmpty, filters)}</EmptyLine>
            )}
          </section>
        )}

        <section className={TPL_CARD} data-testid="tpl-records">
          <h3 className="flex flex-wrap items-baseline gap-2 text-sm font-semibold">
            我的分析记录
            <span className="text-xs font-normal text-muted-foreground">
              共 {props.records.length} 条。保存在「笔记」的「分析记录」文件夹里，只有本人可见。
            </span>
          </h3>
          {!props.loggedIn && <p className="mt-1 text-xs text-muted-foreground">登录后可以看到自己保存的分析记录。</p>}
          {props.records.length === 0 && props.unreadable.length === 0 && (
            <p className="mt-2 text-xs text-muted-foreground">还没有分析记录。打开一个分析模型，在「模型使用」里填写后保存，就会出现在这里。</p>
          )}
          <ul className="mt-1 divide-y divide-border/60">
            {props.records.map(record => {
              const goal = props.goalTitleOf(record.data.goalId) || record.data.goalTitle || '';
              return (
                <li key={record.id} className="flex flex-wrap items-center gap-2 py-2" data-testid={`record-${record.id}`}>
                  <div className="min-w-0 flex-1 basis-56">
                    <button type="button" className="text-left text-sm font-medium break-words hover:text-primary" onClick={() => props.onOpenRecord(record.id)}>
                      {record.title}
                    </button>
                    <div className="text-xs text-muted-foreground break-words">
                      {record.data.modelName}{goal ? ` · 关联：${goal}` : ''}
                      {record.updatedAt ? ` · ${record.updatedAt.slice(0, 10)}` : ''}
                    </div>
                  </div>
                  <button type="button" className={TPL_BUTTON_SECONDARY} onClick={() => props.onOpenRecord(record.id)} data-testid={`record-view-${record.id}`}>查看</button>
                  <button type="button" className={TPL_BUTTON_SECONDARY} onClick={() => props.onContinueRecord(record)} data-testid={`record-continue-${record.id}`}>继续填写</button>
                  <button type="button" className={TPL_BUTTON_DANGER} onClick={() => props.onDeleteRecord(record)} data-testid={`record-delete-${record.id}`}>删除</button>
                </li>
              );
            })}
          </ul>
          {props.unreadable.length > 0 && (
            <div className={cn(TPL_NOTE_WARN, 'mt-2')} data-testid="tpl-records-unreadable">
              <div className="mb-1 font-medium">有 {props.unreadable.length} 条记录的内容无法读取（例如在笔记里被改动过）。这些记录不影响其他记录，可以在「笔记」的「分析记录」文件夹里查看或删除。</div>
              <ul className="space-y-0.5">
                {props.unreadable.map(u => <li key={u.id} className="break-words">{u.title || '无标题'}：{u.reason}</li>)}
              </ul>
            </div>
          )}
        </section>
      </div>
      )}
    </div>
  );
}
