/**
 * 帮助与更新说明
 *
 * 四块内容：
 * 1. 更新说明：每次更新的日期、影响对象、改了什么和 3 分钟上手指南（数据在 lib/updates.ts）
 * 2. 按角色的上手指南：员工、经理、管理员各一份，用标签切换（数据在 lib/roleGuides.ts）
 * 3. 重新查看新手引导：打开引导向导（新手引导不再自动出现，需要时在这里打开）
 * 4. 提交反馈：保存在本机，并给团队里的管理员发应用内通知（规则在 lib/helpFeedback.ts）
 *
 * 只对管理员开放（入口和页面都是），电脑和手机上都一样。入口和本页还受「帮助与更新说明」开关控制：
 * 开关关闭时入口不显示，管理员直接打开地址时只看到一句未开启的说明。
 */
import { Suspense, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CircleHelp, ChevronRight } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { useAssistantFeatures } from '@/lib/assistant/core';
import { listUpdates } from '@/lib/updates';
import { ROLE_GUIDES, guideForRole, guideRoleFor, type GuideRole } from '@/lib/roleGuides';
import { HELP_FEEDBACK_MAX_LENGTH, feedbackNotifications, submitHelpFeedback } from '@/lib/helpFeedback';
import { cn } from '@/lib/utils';
import { lazyLoad } from '@/lib/lazyLoad';
import { useIsPhoneWidth } from '@/lib/mobileTasksView';

// 引导向导按需加载：不点「重新查看新手引导」就不加载这部分代码
const OnboardingWizard = lazyLoad(() => import('@/components/OnboardingWizard').then(m => ({ default: m.OnboardingWizard })));

/** 卡片：标题加内容，四块内容共用同一种样式 */
function Card({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="bg-card border border-border rounded-xl p-4 sm:p-5 space-y-3" aria-labelledby={id}>
      <h2 id={id} className="text-base font-semibold m-0">{title}</h2>
      {children}
    </section>
  );
}

/** 带序号的一步 */
function Step({ index, children }: { index: number; children: ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <span className="w-5 h-5 mt-0.5 rounded-full bg-primary/10 text-primary text-xs font-semibold flex items-center justify-center shrink-0">{index}</span>
      <span className="flex-1 min-w-0">{children}</span>
    </li>
  );
}

/** 页面上的按钮：手机上可点高度不小于 44 像素，电脑端保持原来的 36 像素 */
const BUTTON = 'inline-flex items-center justify-center min-h-[44px] md:min-h-9 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors';
const BUTTON_PRIMARY = `${BUTTON} bg-primary text-primary-foreground hover:bg-primary/90`;

type FeedbackResult = { ok: true; total: number } | { ok: false; problem: string } | null;

export default function HelpPage() {
  const features = useAssistantFeatures();
  // 开关关闭时只显示一句说明，不加载页面内容
  if (!(features.master && features.on.help)) {
    return (
      <div className="p-6 text-sm text-muted-foreground" role="status" data-testid="feature-off-notice">
        「帮助与更新说明」尚未开启。可在 管理中心 › 设置 › 新功能开关 里打开。
      </div>
    );
  }
  return <HelpContent />;
}

function HelpContent() {
  const { state, dispatch } = useStore();
  const me = state.currentUser;
  // 默认显示与本人角色对应的那份指南
  const [guideRole, setGuideRole] = useState<GuideRole>(() => guideRoleFor(me?.role));
  const guide = guideForRole(guideRole);
  const [draft, setDraft] = useState('');
  const [feedbackResult, setFeedbackResult] = useState<FeedbackResult>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  // 手机上：更新说明只展开最新的一条，更早的点标题行再看（一屏能看到指南和反馈入口）；电脑端全部展开
  const phone = useIsPhoneWidth();
  const updates = listUpdates();
  const [expandedUpdates, setExpandedUpdates] = useState<Set<string>>(() => new Set(updates[0] ? [updates[0].id] : []));
  const updateOpen = (id: string) => !phone || expandedUpdates.has(id);
  const toggleUpdate = (id: string) => setExpandedUpdates(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  function submitFeedback() {
    const result = submitHelpFeedback(draft);
    if (!result.ok) {
      setFeedbackResult({ ok: false, problem: result.problem });
      return;
    }
    // 给团队里的管理员各发一条通知（提交人本人是管理员时不给自己发）
    for (const notice of feedbackNotifications(result.record, state.members, { id: me?.id, name: me?.name })) {
      dispatch({ type: 'ADD_NOTIFICATION', payload: notice });
    }
    setDraft('');
    setFeedbackResult({ ok: true, total: result.total });
  }

  return (
    <div className="h-full overflow-y-auto" data-testid="help-page">
      <div className="mx-auto w-full max-w-3xl px-4 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-5">
        {/* 标题。手机上默认收起：壳层顶栏已经写着「帮助与更新说明」 */}
        <header className="page-chrome space-y-1" data-testid="help-header">
          <h1 className="text-xl font-bold m-0">帮助与更新说明</h1>
          <p className="text-sm text-muted-foreground m-0">每次更新的说明和按角色的上手指南；遇到问题或有建议，可以在这里提交反馈。</p>
        </header>

        <Card id="help-updates-title" title="更新说明">
          {updates.map(update => {
            const heading = (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 flex-1">
                <h3 className="text-sm font-semibold m-0">{update.title}</h3>
                <span className="text-xs text-muted-foreground">{update.date}</span>
                <span className="text-xs px-1.5 py-0.5 rounded bg-primary/10 text-primary">影响：{update.audience}</span>
              </div>
            );
            return (
              <article key={update.id} className="border border-border rounded-lg p-3.5 sm:p-4 space-y-3" data-testid="update-item">
                {phone ? (
                  <button
                    type="button"
                    aria-expanded={updateOpen(update.id)}
                    data-testid="update-toggle"
                    onClick={() => toggleUpdate(update.id)}
                    className="w-full min-h-[44px] -m-2 p-2 flex items-center gap-2 text-left rounded-md active:bg-muted transition-colors"
                  >
                    {heading}
                    <ChevronRight size={16} className={cn('text-muted-foreground shrink-0 transition-transform', updateOpen(update.id) && 'rotate-90')} />
                  </button>
                ) : heading}
                {updateOpen(update.id) && (
                  <>
                <div className="space-y-1">
                  <div className="text-xs font-medium text-muted-foreground">改了什么</div>
                  <ul className="list-disc pl-5 space-y-1 text-sm m-0">
                    {update.changes.map(change => <li key={change}>{change}</li>)}
                  </ul>
                </div>
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-muted-foreground">3 分钟上手指南</div>
                  <ol className="space-y-2 text-sm m-0 p-0 list-none">
                    {update.guide.map((step, i) => <Step key={step} index={i + 1}>{step}</Step>)}
                  </ol>
                </div>
                  </>
                )}
              </article>
            );
          })}
        </Card>

        <Card id="help-guide-title" title="按角色的上手指南">
          <div role="tablist" aria-label="选择角色" className="flex flex-wrap gap-1.5">
            {ROLE_GUIDES.map(item => {
              const selected = item.role === guide.role;
              return (
                <button
                  key={item.role}
                  type="button"
                  role="tab"
                  id={`help-guide-tab-${item.role}`}
                  aria-selected={selected}
                  aria-controls="help-guide-panel"
                  onClick={() => setGuideRole(item.role)}
                  className={`inline-flex items-center justify-center min-h-[44px] md:min-h-9 px-3.5 py-1.5 rounded-lg text-sm font-medium border transition-colors ${selected ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted'}`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
          <div role="tabpanel" id="help-guide-panel" aria-labelledby={`help-guide-tab-${guide.role}`} className="space-y-2.5" data-testid="guide-text">
            <p className="text-sm text-muted-foreground m-0">{guide.summary}</p>
            <ol className="space-y-2.5 text-sm m-0 p-0 list-none">
              {guide.steps.map((step, i) => <Step key={step} index={i + 1}>{step}</Step>)}
            </ol>
          </div>
        </Card>

        <Card id="help-onboarding-title" title="新手引导">
          <p className="text-sm text-muted-foreground m-0">
            新手引导会请你选择行业、团队规模和核心关注，并推荐一套起始配置，随时可以跳过。首次使用时不再自动出现，需要时在这里重新查看。
          </p>
          <div>
            <button type="button" onClick={() => setWizardOpen(true)} className={`${BUTTON} border border-border text-foreground hover:bg-muted`} data-testid="reopen-onboarding">
              <CircleHelp size={14} />
              重新查看新手引导
            </button>
          </div>
        </Card>

        <Card id="help-feedback-title" title="提交反馈">
          <label htmlFor="help-feedback-input" className="block text-sm text-muted-foreground">遇到的问题或建议</label>
          <textarea
            id="help-feedback-input"
            value={draft}
            maxLength={HELP_FEEDBACK_MAX_LENGTH}
            rows={3}
            onChange={e => { setDraft(e.target.value); setFeedbackResult(null); }}
            placeholder="例如：在哪个页面遇到了什么问题，或者希望怎么改进"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary resize-y"
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">{draft.length} / {HELP_FEEDBACK_MAX_LENGTH}</span>
            <button type="button" onClick={submitFeedback} className={BUTTON_PRIMARY} data-testid="feedback-submit">提交反馈</button>
          </div>
          {feedbackResult && (feedbackResult.ok ? (
            <p role="status" className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 dark:bg-emerald-900/20 dark:text-emerald-300 dark:border-emerald-900/30 rounded-lg px-3 py-2 m-0" data-testid="feedback-ok">
              已收到 {feedbackResult.total} 条反馈
            </p>
          ) : (
            <p role="alert" className="text-sm text-red-600 bg-red-50 border border-red-200 dark:bg-red-900/20 dark:text-red-300 dark:border-red-900/30 rounded-lg px-3 py-2 m-0" data-testid="feedback-error">
              {feedbackResult.problem}
            </p>
          ))}
        </Card>
      </div>

      {/* 引导向导是整屏弹层：挂到页面最外层，不受本页滚动区域影响 */}
      {wizardOpen && createPortal(
        <Suspense fallback={null}><OnboardingWizard onComplete={() => setWizardOpen(false)} /></Suspense>,
        document.body,
      )}
    </div>
  );
}
