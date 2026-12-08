/**
 * 团队伙伴的面板（只读部分）：精力分布、跨目标跨项目的发现、两张固定说明卡片
 * 这些面板只读取数据，不修改任何事项。
 */
import { useMemo, type ReactNode } from 'react';
import { BarChart3, Radar, Lightbulb, Scale } from 'lucide-react';
import { useStore } from '@/store/useStore';
import {
  buildFocus, buildCrossFindings, PARTNER_AUTONOMY_ITEMS, PARTNER_VALUE_ITEMS,
  type PartnerCardItem,
} from '@/lib/partnerAgents';
import { PartnerPanel, EmptyLine } from './Panel';
import { dataOf } from './shared';

/** 精力分布：每位成员名下高优先级任务占其未完成任务的比例 */
export function FocusPanel() {
  const { state } = useStore();
  const { tasks, goals, projects, members } = state;
  const rows = useMemo(() => buildFocus(dataOf({ tasks, goals, projects, members })), [tasks, goals, projects, members]);

  return (
    <PartnerPanel title="精力分布" hint="高优先级任务占未完成任务的比例" testId="partner-focus">
      {rows.length === 0 ? (
        <EmptyLine>还没有成员。</EmptyLine>
      ) : (
        <div className="space-y-2.5">
          {rows.map(row => (
            <div key={row.memberId} className="space-y-1" data-testid="partner-focus-row">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-sm truncate">{row.name}</span>
                <span className="text-muted-foreground whitespace-nowrap">
                  {row.rate === null ? '暂无未完成任务' : `高优先级 ${row.high} / 未完成 ${row.open}（${row.rate}%）`}
                </span>
              </div>
              <div
                className="h-2 rounded-full bg-muted overflow-hidden"
                role="img"
                aria-label={row.rate === null ? `${row.name}：暂无未完成任务` : `${row.name}：高优先级任务占未完成任务的 ${row.rate}%`}
              >
                <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${row.rate ?? 0}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
        <Scale size={14} className="mt-0.5 flex-shrink-0" />
        <span>只用于帮助调整，不用于评价。高优先级 = 优先级为「高」或「紧急」的任务；未完成 = 未完成且未取消的任务。</span>
      </p>
    </PartnerPanel>
  );
}

/** 跨目标、跨项目的发现：可能重复的项目、可能成为瓶颈的参与人 */
export function CrossFindingsPanel() {
  const { state } = useStore();
  const { tasks, goals, projects, members } = state;
  const findings = useMemo(() => buildCrossFindings(dataOf({ tasks, goals, projects, members })), [tasks, goals, projects, members]);

  return (
    <PartnerPanel title="跨目标、跨项目的发现" hint="从现有数据里找出来的，需要你来判断" testId="partner-cross-findings">
      {findings.length === 0 ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Radar size={14} />
          没有发现名称明显相似的项目，也没有人同时参与 3 项以上未完成任务。
        </div>
      ) : (
        <ul className="space-y-2">
          {findings.map((finding, index) => (
            <li key={`${finding.kind}-${finding.ids.join('-')}-${index}`} className={`rounded-lg border p-3 ${finding.kind === 'duplicate' ? 'border-amber-200 bg-amber-50' : 'border-border bg-background/50'}`} data-testid="partner-finding" data-kind={finding.kind}>
              <BarChart3 size={14} className="text-muted-foreground mb-1" />
              <div className="text-sm font-medium">{finding.title}</div>
              <div className="text-xs text-muted-foreground mt-1">{finding.detail}</div>
            </li>
          ))}
        </ul>
      )}
    </PartnerPanel>
  );
}

function Card({ title, subtitle, items, icon }: { title: string; subtitle?: string; items: PartnerCardItem[]; icon: ReactNode }) {
  return (
    <div className="bg-card border border-border rounded-xl p-4 md:p-5 space-y-3" data-testid="partner-value-card">
      <h2 className="text-sm font-semibold flex items-center gap-2">
        {icon}
        {title}
        {subtitle && <span className="text-xs font-normal text-muted-foreground">{subtitle}</span>}
      </h2>
      <dl className="space-y-2">
        {items.map(item => (
          <div key={item.title} className="flex items-start gap-3 text-sm">
            <dt className="text-xs font-semibold rounded-md border border-border bg-muted px-2 py-0.5 min-w-[3.5rem] text-center flex-shrink-0">{item.title}</dt>
            <dd className="flex-1 min-w-0">{item.text}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** 两张固定说明卡片 */
export function PartnerValueCards() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <Card title="伙伴能自己做多少" items={PARTNER_AUTONOMY_ITEMS} icon={<Lightbulb size={16} className="text-primary" />} />
      <Card title="伙伴对业务的帮助" items={PARTNER_VALUE_ITEMS} icon={<BarChart3 size={16} className="text-primary" />} />
    </div>
  );
}
