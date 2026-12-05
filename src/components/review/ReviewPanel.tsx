/**
 * 回顾面板（只挂在优化布局的「团队」标签里）
 *
 * - 选择节奏后点「生成回顾」才计算并显示结果；不自动生成，也不自动发送通知。
 * - 每条风险带「通知当事人和经理」按钮：点击后用 store 现有的 ADD_NOTIFICATION 给收件人各发一条站内通知。
 *   通知的 type 只用 overdue / reminder，relatedType / relatedId 指向风险对应的事项，都是数据库允许的取值。
 * - 同一条风险、同一位收件人、同一天只发一条（通知 id 按天确定），重复点击或在另一台设备上操作都不会重复打扰对方。
 * - 发送前会按最新数据重新核对：风险对应的事项已经不在最新回顾里（例如已经处理）时，不发并说明原因。
 */
import { useMemo, useState } from 'react';
import { AlertTriangle, BellRing, CheckCircle2, ClipboardCheck, RefreshCw } from 'lucide-react';
import type { Member } from '@/types';
import { useStore } from '@/store/useStore';
import type { Action } from '@/store/types';
import { useNavLayout } from '@/lib/navLayout';
import {
  buildReview, riskRecipients, CADENCE_LABELS, CADENCE_ORDER,
  type Cadence, type Review, type ReviewData, type Risk,
} from '@/lib/reviewCadence';

type NotificationPayload = Extract<Action, { type: 'ADD_NOTIFICATION' }>['payload'];

interface Recipient {
  member: Member;
  /** 这个人当天应收到的通知 id，重复发送时 store 和数据库都会按 id 去重 */
  id: string;
  role: 'owner' | 'manager';
}

interface NotifyLog {
  id: string;
  time: string;
  /** 「已通知 X 位当事人、Y 位经理」 */
  text: string;
  riskText: string;
}

/** 本地日期 YYYY-MM-DD */
function dayKey(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

function notificationId(cadence: Cadence, risk: Risk, memberId: string, today: string): string {
  return `nrvw_${cadence}_${risk.relatedType ?? 'item'}_${risk.relatedId ?? ''}_${memberId}_${today}`;
}

/** 同一节奏下，一个事项最多对应一条风险，所以用关联事项来判断「是不是同一条风险」 */
function sameItem(a: Risk, b: Risk): boolean {
  return a.relatedType === b.relatedType && a.relatedId === b.relatedId;
}

function recipientsOf(cadence: Cadence, risk: Risk, members: Member[], today: string): Recipient[] {
  const { owners, managers } = riskRecipients(risk, members);
  return [
    ...owners.map((member): Recipient => ({ member, role: 'owner', id: notificationId(cadence, risk, member.id, today) })),
    ...managers.map((member): Recipient => ({ member, role: 'manager', id: notificationId(cadence, risk, member.id, today) })),
  ];
}

function buildNotification(recipient: Recipient, risk: Risk, context: { reviewTitle: string; sender: string; ownerNames: string; createdAt: string }): NotificationPayload {
  const from = context.sender ? `${context.sender}在「${context.reviewTitle}」中发现风险：` : `「${context.reviewTitle}」发现风险：`;
  const body = recipient.role === 'owner'
    ? `你负责的${risk.text}`
    : `${risk.text}（当事人：${context.ownerNames}）`;
  return {
    id: recipient.id,
    type: risk.notifyType ?? 'reminder',
    title: `${context.reviewTitle}：发现风险`,
    message: `${from}${body}。建议做法：${risk.action}`,
    relatedId: risk.relatedId ?? '',
    relatedType: risk.relatedType ?? 'task',
    memberId: recipient.member.id,
    read: false,
    createdAt: context.createdAt,
  };
}

const LEVEL_STYLE: Record<Risk['level'], { label: string; card: string; chip: string }> = {
  high: { label: '高风险', card: 'border-red-200 bg-red-50', chip: 'bg-red-100 text-red-700' },
  medium: { label: '中风险', card: 'border-amber-200 bg-amber-50', chip: 'bg-amber-100 text-amber-700' },
};

const BTN_SECONDARY = 'inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-border hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed transition-colors';
const BTN_PRIMARY = 'inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-primary/30 bg-primary/5 text-primary hover:bg-primary/10 transition-colors';

export function ReviewPanel() {
  const { state, dispatch } = useStore();
  const [cadence, setCadence] = useState<Cadence>('day');
  const [review, setReview] = useState<Review | null>(null);
  const [logs, setLogs] = useState<NotifyLog[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  // 已有的通知 id：用来判断某条风险今天的通知是否已经发过
  const knownIds = useMemo(() => new Set((state.notifications ?? []).map(n => n.id)), [state.notifications]);
  // 双保险：「团队」标签本身只在优化布局出现，这里再按布局确认一次，保证现有布局下绝不会渲染
  const [layout] = useNavLayout();
  if (layout !== 'optimized') return null;

  const dataOf = (): ReviewData => ({ tasks: state.tasks, goals: state.goals, projects: state.projects, members: state.members });

  function generate(withCadence: Cadence) {
    setReview(buildReview(withCadence, dataOf(), new Date()));
    setNotice(null);
  }

  function selectCadence(next: Cadence) {
    setCadence(next);
    // 已经生成过回顾时，切换节奏直接按新节奏重新生成；还没生成过就保持未生成
    if (review) generate(next);
  }

  function recipientsOfRisk(risk: Risk): Recipient[] {
    return recipientsOf(review?.cadence ?? cadence, risk, state.members, dayKey(new Date()));
  }

  function isNotified(risk: Risk): boolean {
    const list = recipientsOfRisk(risk);
    return list.length > 0 && list.every(r => knownIds.has(r.id));
  }

  function notify(risk: Risk) {
    const cadenceOfReview = review?.cadence ?? cadence;
    // 发送前按最新数据重新核对，避免把已经处理掉的风险再发出去
    const latest = buildReview(cadenceOfReview, dataOf(), new Date());
    const live = latest.risks.find(r => sameItem(r, risk));
    if (!live) {
      setNotice(`「${risk.text}」已不在最新的回顾里（可能已经处理），这次没有发送。可以重新生成回顾查看最新情况。`);
      return;
    }
    const list = recipientsOf(cadenceOfReview, live, state.members, dayKey(new Date()));
    if (list.length === 0) return;

    const { owners } = riskRecipients(live, state.members);
    const ownerNames = owners.map(m => m.name).filter(name => typeof name === 'string' && name.trim()).join('、') || '未指定';
    const context = {
      reviewTitle: latest.title,
      sender: state.currentUser?.name?.trim() ?? '',
      ownerNames,
      createdAt: new Date().toISOString(),
    };
    for (const recipient of list) {
      dispatch({ type: 'ADD_NOTIFICATION', payload: buildNotification(recipient, live, context) });
    }
    const ownerCount = list.filter(r => r.role === 'owner').length;
    const managerCount = list.length - ownerCount;
    const time = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    setLogs(prev => [...prev, { id: `${context.createdAt}-${prev.length}`, time, text: `已通知 ${ownerCount} 位当事人、${managerCount} 位经理`, riskText: live.text }]);
  }

  return (
    <section className="bg-card border border-border rounded-xl p-4 md:p-5 space-y-4" data-testid="review-panel">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <h2 className="text-sm font-semibold flex items-center gap-2">
          <ClipboardCheck size={16} className="text-primary" />
          回顾
          <span className="text-xs font-normal text-muted-foreground">每天看任务、每周看重点、每月看指标、每季度回顾、每年复盘</span>
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="回顾节奏" className="flex flex-wrap items-center gap-0.5 bg-muted/50 rounded-lg p-0.5">
            {CADENCE_ORDER.map(c => {
              const active = cadence === c;
              return (
                <button
                  key={c}
                  type="button"
                  aria-pressed={active}
                  data-testid={`review-cadence-${c}`}
                  onClick={() => selectCadence(c)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${active ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  {CADENCE_LABELS[c]}
                </button>
              );
            })}
          </div>
          <button type="button" data-testid="review-generate" onClick={() => generate(cadence)} className={BTN_PRIMARY}>
            <RefreshCw size={14} />
            生成回顾
          </button>
        </div>
      </div>

      {!review ? (
        <p className="text-xs text-muted-foreground">选择节奏后点击「生成回顾」。回顾只在你点击时生成，通知也只在你点击「通知当事人和经理」时发送，不会自动发送。</p>
      ) : (
        <div className="space-y-4 animate-fade-in" data-testid="review-result">
          <div>
            <h3 className="text-base font-semibold">{review.title}</h3>
            <p className="text-sm text-muted-foreground mt-1">{review.summary}</p>
          </div>

          {/* 条目和风险放在可滚动区域里，条目很多时不会把「团队」标签里的其他面板挤到很下面 */}
          <div className="max-h-[32rem] overflow-y-auto pr-1 space-y-4">
            <div className="space-y-1.5">
              <h4 className="text-xs font-semibold text-muted-foreground">回顾内容</h4>
              <ul className="space-y-1.5">
                {review.items.map((item, index) => (
                  <li key={index} className="flex items-start gap-2 text-sm" data-status={item.status}>
                    {item.status === 'ok'
                      ? <CheckCircle2 size={16} className="text-green-600 mt-0.5 shrink-0" aria-label="正常" />
                      : <AlertTriangle size={16} className="text-amber-600 mt-0.5 shrink-0" aria-label="需要留意" />}
                    <span>{item.text}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-muted-foreground">风险（{review.risks.length}）</h4>
              {review.risks.length === 0 ? (
                <p className="text-xs text-muted-foreground">本次回顾没有发现风险。</p>
              ) : (
                <ul className="space-y-2">
                  {review.risks.map((risk, index) => {
                    const notified = isNotified(risk);
                    const list = recipientsOfRisk(risk);
                    const ownerCount = list.filter(r => r.role === 'owner').length;
                    const style = LEVEL_STYLE[risk.level];
                    return (
                      <li key={`${risk.relatedType}-${risk.relatedId}-${index}`} className={`border rounded-lg p-3 space-y-1.5 ${style.card}`} data-testid="review-risk" data-level={risk.level}>
                        <div className="flex items-start gap-2">
                          <span className={`shrink-0 text-[11px] font-medium px-1.5 py-0.5 rounded ${style.chip}`}>{style.label}</span>
                          <p className="text-sm font-medium flex-1">{risk.text}</p>
                        </div>
                        <p className="text-xs text-muted-foreground">依据：{risk.evidence}</p>
                        <p className="text-xs text-muted-foreground">建议做法：{risk.action}</p>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            data-testid="review-notify"
                            disabled={notified || list.length === 0}
                            onClick={() => notify(risk)}
                            className={notified ? BTN_SECONDARY : BTN_PRIMARY}
                          >
                            {notified ? <CheckCircle2 size={14} /> : <BellRing size={14} />}
                            {notified ? '已通知' : list.length === 0 ? '暂无收件人' : '通知当事人和经理'}
                          </button>
                          <span className="text-xs text-muted-foreground">
                            {list.length === 0 ? '没有可通知的当事人或经理' : `发给 ${ownerCount} 位当事人、${list.length - ownerCount} 位经理`}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {notice && <p role="status" className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{notice}</p>}

          {logs.length > 0 && (
            <div className="space-y-1.5" data-testid="review-log">
              <h4 className="text-xs font-semibold text-muted-foreground">通知记录</h4>
              <ul className="space-y-1">
                {logs.map(log => (
                  <li key={log.id} className="text-xs text-muted-foreground">
                    <span className="text-foreground font-medium">{log.text}</span>
                    <span className="mx-1.5">·</span>{log.time}<span className="mx-1.5">·</span>{log.riskText}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
