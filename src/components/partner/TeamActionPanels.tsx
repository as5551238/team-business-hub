/**
 * 团队伙伴的面板（行动部分）：行动效果跟踪、给每个人的反馈草稿、一对一提纲
 *
 * - 行动效果跟踪是本地清单，只保存在这台设备的浏览器存储里（键以 tbh-review-actions- 开头）
 * - 反馈草稿只有管理者（管理员、经理、负责人）能看到，其他角色只看到一句说明
 * - 这些面板不修改任何任务、目标、项目
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Copy, Check, Trash2 } from 'lucide-react';
import { useStore } from '@/store/useStore';
import {
  addReviewAction, removeReviewAction, reviewActionKey, setReviewActionStatus, parseReviewActions, serializeReviewActions,
  buildFeedbackDrafts, buildOneOnOneOutlines, canViewFeedbackDrafts, oneOnOneText,
  REVIEW_ACTION_STATUS_LABELS, type ReviewAction, type ReviewActionStatus,
} from '@/lib/partnerAgents';
import { PartnerPanel, EmptyLine } from './Panel';
import { BTN_SECONDARY, dataOf, usePartnerNow } from './shared';

function readStorage(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function writeStorage(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* 存储不可用时清单只在本次页面内有效 */ }
}

const REVIEW_ACTION_STATUSES: ReviewActionStatus[] = ['doing', 'effective'];

/** 行动效果跟踪：一份本地清单，可以添加「行动 + 负责人」并标记「已见效 / 进行中」 */
export function ActionTrackerPanel() {
  const { state } = useStore();
  // 清单按「团队 + 当前用户」区分
  const key = reviewActionKey(`${state.currentTeamId ?? 'no-team'}-${state.currentUser?.id ?? 'no-user'}`);
  const [loadedKey, setLoadedKey] = useState(key);
  const [actions, setActions] = useState<ReviewAction[]>(() => parseReviewActions(readStorage(key)));
  const [title, setTitle] = useState('');
  const [owner, setOwner] = useState('');

  // 切换团队或账号后，重新读取对应的清单，避免把上一份清单写到另一个键下
  if (loadedKey !== key) {
    setLoadedKey(key);
    setActions(parseReviewActions(readStorage(key)));
  }

  useEffect(() => {
    writeStorage(key, serializeReviewActions(actions));
  }, [key, actions]);

  function add(event: FormEvent) {
    event.preventDefault();
    setActions(prev => addReviewAction(prev, { title, owner }, new Date()));
    setTitle('');
    setOwner('');
  }

  const effective = actions.filter(action => action.status === 'effective').length;

  return (
    <PartnerPanel title="行动效果跟踪" hint={actions.length > 0 ? `共 ${actions.length} 项，其中 ${effective} 项已见效` : '只保存在这台设备上'} testId="partner-actions">
      <form onSubmit={add} className="flex flex-col sm:flex-row gap-2">
        <input
          aria-label="行动"
          data-testid="partner-action-title"
          className="flex-1 border border-border rounded-lg px-3 py-1.5 text-sm bg-card focus:outline-none focus:ring-1 focus:ring-primary"
          placeholder="行动，例如：把周会从 60 分钟缩短到 30 分钟"
          value={title}
          maxLength={100}
          onChange={e => setTitle(e.target.value)}
        />
        <input
          aria-label="负责人"
          data-testid="partner-action-owner"
          className="sm:w-32 border border-border rounded-lg px-3 py-1.5 text-sm bg-card focus:outline-none focus:ring-1 focus:ring-primary"
          placeholder="负责人"
          value={owner}
          maxLength={30}
          onChange={e => setOwner(e.target.value)}
        />
        <button type="submit" className={BTN_SECONDARY} disabled={!title.trim()} data-testid="partner-action-add">添加</button>
      </form>

      {actions.length === 0 ? (
        <EmptyLine>还没有记录。做了一项调整后，可以记在这里，过一段时间标记它有没有见效。</EmptyLine>
      ) : (
        <ul className="divide-y divide-border/50" data-testid="partner-action-list">
          {actions.map(action => (
            <li key={action.id} className="flex flex-col sm:flex-row sm:items-center gap-2 py-2" data-testid="partner-action-item" data-status={action.status}>
              <span className="flex-1 min-w-0 text-sm">
                <span className="break-words">{action.title}</span>
                {action.owner && <span className="ml-2 text-xs text-muted-foreground">负责人：{action.owner}</span>}
              </span>
              <span className="flex items-center gap-1">
                <span role="group" aria-label="状态" className="flex items-center gap-1">
                  {REVIEW_ACTION_STATUSES.map(status => {
                    const active = action.status === status;
                    return (
                      <button
                        key={status}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setActions(prev => setReviewActionStatus(prev, action.id, status, new Date()))}
                        className={`text-xs px-2 py-1 rounded-md border transition-colors ${active ? (status === 'effective' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-primary/10 border-primary/30 text-primary') : 'border-border text-muted-foreground hover:bg-muted'}`}
                        data-testid={`partner-action-${status}`}
                      >
                        {REVIEW_ACTION_STATUS_LABELS[status]}
                      </button>
                    );
                  })}
                </span>
                <button type="button" aria-label="删除这条行动" className="p-1 rounded-md text-muted-foreground hover:text-destructive hover:bg-muted transition-colors" onClick={() => setActions(prev => removeReviewAction(prev, action.id))}>
                  <Trash2 size={14} />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </PartnerPanel>
  );
}

/** 给每个人的反馈草稿：一句观察 + 一条建议话题，只有管理者能看到 */
export function FeedbackDraftsPanel() {
  const { state } = useStore();
  const now = usePartnerNow();
  const viewerId = state.currentUser?.id ?? '';
  const canView = canViewFeedbackDrafts(state.currentUser?.role);
  const { tasks, goals, projects, members, comments } = state;
  const drafts = useMemo(
    () => (canView ? buildFeedbackDrafts(dataOf({ tasks, goals, projects, members, comments }), viewerId, now) : []),
    [canView, tasks, goals, projects, members, comments, viewerId, now],
  );

  if (!canView) {
    return (
      <PartnerPanel title="给每个人的反馈草稿" testId="partner-feedback">
        <EmptyLine>只有管理者能看到</EmptyLine>
      </PartnerPanel>
    );
  }

  return (
    <PartnerPanel title="给每个人的反馈草稿" hint="依据每位成员的逾期任务、今天到期的事和未认领的求助" testId="partner-feedback">
      {drafts.length === 0 ? (
        <EmptyLine>团队里还没有其他成员。</EmptyLine>
      ) : (
        <ul className="space-y-2">
          {drafts.map(draft => (
            <li key={draft.memberId} className="rounded-lg border border-border bg-background/50 p-3 space-y-1" data-testid="partner-feedback-item">
              <div className="text-sm font-medium">{draft.name}</div>
              <div className="text-sm">
                <span className="text-muted-foreground">观察：</span>{draft.observation}
              </div>
              <div className="text-sm">
                <span className="text-muted-foreground">建议话题：</span>{draft.topic}
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">草稿只是根据现有记录整理的起点，怎么说、说不说由你决定。</p>
    </PartnerPanel>
  );
}

/** 复制文字到剪贴板；成功返回 true */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* 继续尝试下面的备用方式 */ }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

/** 一对一提纲：每位成员三条，可以复制 */
export function OneOnOnePanel() {
  const { state } = useStore();
  const now = usePartnerNow();
  const viewerId = state.currentUser?.id ?? '';
  const { tasks, goals, projects, members, comments } = state;
  const outlines = useMemo(
    () => buildOneOnOneOutlines(dataOf({ tasks, goals, projects, members, comments }), viewerId, now),
    [tasks, goals, projects, members, comments, viewerId, now],
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);

  async function copy(outline: (typeof outlines)[number]) {
    const ok = await copyText(oneOnOneText(outline));
    setCopyFailed(!ok);
    if (!ok) return;
    setCopiedId(outline.memberId);
    window.setTimeout(() => setCopiedId(current => (current === outline.memberId ? null : current)), 2000);
  }

  return (
    <PartnerPanel title="一对一提纲" hint="每位成员三条，提纲只是参考，以对方说的为准" testId="partner-one-on-one">
      {outlines.length === 0 ? (
        <EmptyLine>团队里还没有其他成员。</EmptyLine>
      ) : (
        <ul className="space-y-3">
          {outlines.map(outline => {
            const lines: { label: string; text: string }[] = [
              { label: '建议话题', text: outline.topic },
              { label: '本周哪件事最花精力', text: outline.focus },
              { label: '有什么可以帮忙移开', text: outline.help },
            ];
            return (
              <li key={outline.memberId} className="rounded-lg border border-border bg-background/50 p-3 space-y-2" data-testid="partner-one-on-one-item">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">{outline.name}</span>
                  <button type="button" className={BTN_SECONDARY} onClick={() => copy(outline)} data-testid="partner-one-on-one-copy">
                    {copiedId === outline.memberId ? <Check size={14} /> : <Copy size={14} />}
                    {copiedId === outline.memberId ? '已复制' : '复制'}
                  </button>
                </div>
                <ul className="space-y-1.5">
                  {lines.map(line => (
                    <li key={line.label} className="text-sm">
                      <span className="text-muted-foreground">{line.label}：</span>{line.text}
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
      {copyFailed && <p role="alert" className="text-xs text-red-600">复制没有成功，请手动选中文字复制。</p>}
      <p className="text-xs text-muted-foreground">伙伴没有耗时数据，「最花精力」一栏给出的是本周讨论最多的事项，仅供提问时参考。</p>
    </PartnerPanel>
  );
}
