import React from 'react';
import { lazyLoad } from '@/lib/lazyLoad';
import { viewRegistry } from '@/lib/viewRegistry';
import { LayoutGrid, ListTodo, Table, TrendingUp, Clock } from 'lucide-react';

const ProjectTreeNode = lazyLoad(() =>
  import('@/pages/projects/views').then(m => ({ default: m.ProjectTreeNode }))
);
const ProjectListView = lazyLoad(() =>
  import('@/pages/projects/views').then(m => ({ default: m.ProjectListView }))
);
const ProjectTableView = lazyLoad(() =>
  import('@/pages/projects/views').then(m => ({ default: m.ProjectTableView }))
);
const ProjectKanbanView = lazyLoad(() =>
  import('@/pages/projects/views').then(m => ({ default: m.ProjectKanbanView }))
);
const ProjectMatrixView = lazyLoad(() =>
  import('@/pages/projects/views').then(m => ({ default: m.ProjectMatrixView }))
);
const ProjectTimelineView = lazyLoad(() =>
  import('@/pages/projects/views').then(m => ({ default: m.ProjectTimelineView }))
);

// Project detail view wraps ProjectTreeNode in a container
const ProjectDetailView: React.FC<any> = (props) => {
  const { filteredProjects, members, expandedIds, toggleExpand, tags, depth, setDetailItem, commentCounts, batchProps } = props;
  return (
    <div className="space-y-4">
      {filteredProjects.filter((p: any) => !p.parentId).map((project: any) => (
        <React.Suspense key={project.id} fallback={null}>
          <ProjectTreeNode project={project} filteredProjects={filteredProjects} members={members} expandedIds={expandedIds} toggleExpand={toggleExpand} tags={tags} depth={0} setDetailItem={setDetailItem} commentCounts={commentCounts} batchProps={batchProps} />
        </React.Suspense>
      ))}
    </div>
  );
};

/** 项目中心视图命名空间 — 与任务中心隔离，防 id 冲突覆盖 */
export const PROJECTS_VIEW_NS = 'projects';

export function registerProjectViews() {
  viewRegistry.register([
    { id: 'detail', label: '详细', icon: LayoutGrid, component: ProjectDetailView, order: 0 },
    { id: 'list', label: '清单', icon: ListTodo, component: ProjectListView, order: 1 },
    { id: 'table', label: '全量', icon: Table, component: ProjectTableView, order: 2 },
    { id: 'kanban', label: '看板', icon: LayoutGrid, component: ProjectKanbanView, order: 3 },
    { id: 'matrix', label: '四象限', icon: TrendingUp, component: ProjectMatrixView, order: 4 },
    { id: 'timeline', label: '时间线', icon: Clock, component: ProjectTimelineView, order: 5 },
  ], PROJECTS_VIEW_NS);
}

registerProjectViews();
