/**
 * 新布局（试用）的三个列表页（演示里的 simpleList、viewTasks、viewNotes、viewReports）
 *
 * 结构与演示一致：标题、一句说明、一张卡片，卡片里是列表行（.list 里的 .it）。
 * 行里的内容用应用里的真实数据；样式来自同目录的 demo.css。
 * 这三个页面是真实功能的简化视图，列表下方有「打开完整页面」（见 DemoShell）。
 * 任务中心另外有列表批量操作（开关 batch 打开时，见 DemoBatch）。
 */
import { useMemo, type ReactNode } from 'react';
import type { Knowledge, ReviewEntry, Task } from '@/types';
import { isFeatureOn } from '@/lib/assistant/core';
import { canUseTeamFeatures } from '@/lib/assistant/scope';
import { rangeFromViewing, visibleTasks, type VisibilityTask } from '@/lib/assistant/visibility';
import { usePermissions, useViewingMember } from '@/store/hooks';
import { useDemoView } from './DemoBoardView';
import { dueLabel } from './DemoBoardData';
import { DemoBatchHead, DemoBatchToolbar, DemoRowCheckbox, useDemoBatch } from './DemoBatch';

/** 任务优先级的说法（与演示的「高 / 中」一致） */
const PRIORITY_LABEL: Record<string, string> = { urgent: '紧急', high: '高', medium: '中', low: '低' };

/** 复盘周期与演示里报告的「周报 / 月报」叫法一致 */
const PERIOD_LABEL: Record<string, string> = { day: '日报', week: '周报', month: '月报', quarter: '季报', year: '年报' };

const OPEN_FULL = '打开完整页面';

/** 三个页面的属性：点「打开完整页面」时调用；不传时按钮仍然显示（由外壳组件传入处理） */
export interface DemoListPageProps {
  onOpenFull?: () => void;
}

/** 演示里 simpleList 的结构：标题、说明、一张卡片，卡片下方是「打开完整页面」。head 和 toolbar 是标题下方的两块可选内容（例如批量操作），不传时结构不变 */
function ListPage({ title, sub, onOpenFull, head, toolbar, children }: {
  title: string; sub: string; onOpenFull?: () => void; head?: ReactNode; toolbar?: ReactNode; children: ReactNode;
}) {
  return (
    <>
      <h1>{title}</h1>
      <p className="sub">{sub}</p>
      {head}
      {toolbar}
      <div className="card">
        <div className="list">{children}</div>
      </div>
      <div style={{ marginTop: 14 }}>
        <button type="button" className="btn" onClick={onOpenFull} data-testid="demo-open-full">{OPEN_FULL}</button>
      </div>
    </>
  );
}

/** 列表里没有任何内容时的一行说明 */
function EmptyRow({ text }: { text: string }) {
  return <div className="it" style={{ cursor: 'default' }}><div className="meta" style={{ gridColumn: '1 / -1' }}>{text}</div></div>;
}

/**
 * 任务中心：每行显示标题、挂在哪个项目、优先级、截止日期。
 * 显示范围与原有任务中心页面相同（已删除的不显示）：「界面分层」开关打开时按统一可见范围规则过滤，
 * 关闭时显示全部任务；未完成的排在前面。
 * 列表批量操作（开关 batch）：标题下方有「显示已完成（N）」和「批量操作」，进入批量模式后行上出现勾选框。
 * 开关关闭时列表与改动前一致。
 */
export function DemoTasksPage({ onOpenFull }: DemoListPageProps) {
  const { state, me, viewingOther, today } = useDemoView();
  const { viewingMemberId } = useViewingMember();
  const { can } = usePermissions();
  const projects = useMemo(() => new Map(state.projects.filter(project => !project.deletedAt).map(project => [project.id, project.title])), [state.projects]);
  const allRows = useMemo(() => {
    let list: Task[] = state.tasks.filter(task => !task.deletedAt);
    // 与原有任务中心页面的做法一致（pages/Tasks.tsx）
    if (isFeatureOn('layers')) {
      list = visibleTasks(state.tasks as VisibilityTask[], { id: me?.id, role: me?.role }, rangeFromViewing(viewingMemberId, me?.id), viewingMemberId) as Task[];
    } else if (viewingMemberId) {
      // 正在查看某位成员（包括本人）：只显示他负责或参与的
      list = list.filter(task => task.leaderId === viewingMemberId || (task.supporterIds ?? []).includes(viewingMemberId));
    }
    const open = (status: string) => status !== 'done' && status !== 'cancelled';
    return [...list].sort((a, b) => Number(open(a.status)) < Number(open(b.status)) ? 1 : Number(open(a.status)) > Number(open(b.status)) ? -1 : 0);
  }, [state.tasks, me?.id, me?.role, viewingMemberId]);
  // 列表批量操作（新）：受开关 batch 控制；开关关闭时 rows 就是 allRows，列表与改动前一致
  const batch = useDemoBatch('task', allRows, can('tasks_edit'), can('tasks_delete'));
  const rows = batch.rows;

  return (
    <ListPage
      title="任务中心"
      sub="页面保持不变。"
      onOpenFull={onOpenFull}
      head={batch.on ? <DemoBatchHead batch={batch} /> : undefined}
      toolbar={<DemoBatchToolbar batch={batch} />}
    >
      {rows.length === 0 && <EmptyRow text={viewingOther ? '这位成员当前范围内没有任务。' : '当前范围内没有任务。'} />}
      {rows.map((task: Task) => {
        const due = dueLabel(task.dueDate, today);
        const project = task.projectId ? projects.get(task.projectId) : undefined;
        return (
          <div key={task.id} data-batch-row-id={task.id} className={`it ${batch.batchMode && batch.rowSelect ? batch.rowClass(task.id) : ''}`} style={{ cursor: batch.batchMode && batch.rowSelect ? 'pointer' : 'default' }} onClick={batch.batchMode && batch.rowSelect ? batch.rowHandler(task.id, () => {}) : undefined}>
            {/* 批量模式下，行首的「任」标签换成勾选框（这一列的位置不变） */}
            {batch.batchMode ? (
              <DemoRowCheckbox title={task.title} selected={batch.isSelected(task.id)} onToggle={() => batch.toggleSelect(task.id)} />
            ) : (
              <span className="tag t-task">任</span>
            )}
            <div style={{ minWidth: 0 }}>
              <div className="ttl">{task.title}</div>
              <div className="meta">
                挂在「{project ?? '未挂项目'}」 · 优先级 {PRIORITY_LABEL[task.priority] ?? task.priority}
                {task.status === 'done' ? ' · 已完成' : ''}
              </div>
            </div>
            <span className="pill">{due ?? '无截止日期'}</span>
            <span />
          </div>
        );
      })}
    </ListPage>
  );
}

/**
 * 知识库：每行显示标题和来源。
 * 来源按条目本身判断：关联了项目的条目是项目闭环沉淀的经验，其余是手动创建。
 * 可见范围与知识库页面一致（「仅本人可见」的条目只有本人能看到；归档和草稿也在列表里），最近更新的排在前面。
 */
export function DemoNotesPage({ onOpenFull }: DemoListPageProps) {
  const { state, me } = useDemoView();
  const entries = useMemo(() => {
    const uid = me?.id;
    return (state.knowledge ?? [])
      .filter((entry: Knowledge) => {
        const visibility = entry.visibility ?? 'team';
        return visibility !== 'personal' || entry.memberId === uid;
      })
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }, [state.knowledge, me?.id]);

  return (
    <ListPage title="知识库" sub="页面保持不变。项目闭环时沉淀的经验会出现在这里。" onOpenFull={onOpenFull}>
      {entries.length === 0 && <EmptyRow text="还没有知识条目。" />}
      {entries.map((entry: Knowledge) => {
        const fromProject = (entry.relatedItems ?? []).length > 0;
        return (
          <div key={entry.id} className="it" style={{ cursor: 'default' }}>
            <span className="tag t-note">记</span>
            <div style={{ minWidth: 0 }}>
              <div className="ttl">{entry.title}</div>
              <div className="meta">{fromProject ? '来自项目闭环的经验' : '手动创建'}</div>
            </div>
            <span className="pill">{entry.visibility === 'personal' ? '仅本人可见' : '团队可见'}</span>
            <span />
          </div>
        );
      })}
    </ListPage>
  );
}

/**
 * 报告：应用里没有叫「报告」的独立数据，报告页保存的内容是「复盘」（state.reviews）。
 * 每行显示标题（周期 + 统计范围）和生成方式 / 时间。应用里的复盘都是用户在报告页手动保存的，
 * 没有「伙伴生成」的标记，所以不区分。
 */
export function DemoReportsPage({ onOpenFull }: DemoListPageProps) {
  const { state, me } = useDemoView();
  // 个人聚焦：只使用个人界面的人只看到本人的报告；按团队汇总的报告只对管理员显示
  const teamVisible = canUseTeamFeatures(me);
  const reviews = useMemo(() => {
    const uid = me?.id;
    return (state.reviews ?? [])
      .filter((review: ReviewEntry) => (review.memberId ? review.memberId === uid : teamVisible))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [state.reviews, me?.id, teamVisible]);

  return (
    <ListPage title="报告" sub="页面保持不变。" onOpenFull={onOpenFull}>
      {reviews.length === 0 && <EmptyRow text="还没有保存过的报告。在完整页面的「复盘」里保存后会出现在这里。" />}
      {reviews.map((review: ReviewEntry) => {
        const period = PERIOD_LABEL[review.period] ?? '复盘';
        const created = new Date(review.createdAt);
        const when = Number.isNaN(created.getTime()) ? '' : `${created.getFullYear()} 年 ${created.getMonth() + 1} 月 ${created.getDate()} 日`;
        return (
          <div key={review.id} className="it" style={{ cursor: 'default' }}>
            <span className="tag t-doc">文</span>
            <div style={{ minWidth: 0 }}>
              <div className="ttl">{period}（{review.periodStart} 至 {review.periodEnd}）</div>
              <div className="meta">手动创建{when ? ` · ${when}` : ''}</div>
            </div>
            <span className="pill">{review.memberId ? '个人' : '团队'}</span>
            <span />
          </div>
        );
      })}
    </ListPage>
  );
}
