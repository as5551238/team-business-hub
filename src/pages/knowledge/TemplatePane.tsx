/**
 * 模版库 · 主面板（知识库的「模版」子模块）
 *
 * 分析模型来自 lib/templateLibrary.ts；工作模版来自模板市场的内置模板和团队自己保存的模板，
 * 两边是同一份数据。这个面板只在功能开关 tpl 打开时显示（判断在 Knowledge.tsx）。
 */
import { useMemo, useState } from 'react';
import { useStore } from '@/store/useStore';
import { TEMPLATE_CATALOG } from '@/lib/templateDeploy';
import { getModel, type ModelId } from '@/lib/templateLibrary';
import { buildWorkItems, DEFAULT_FILTERS, filterLibrary, type LibraryFilters } from '@/lib/templateSearch';
import { listTemplateRecords, type TemplateRecord } from '@/lib/templateRecord';
import { hasWorkspaceContent } from '@/lib/templateOps';
import { ModelDetail, RecordView, WorkDetail } from './TemplateDetail';
import { TemplateLibraryHome } from './TemplateLibraryHome';
import { loadSession } from './templateSession';

type Location =
  | { name: 'library' }
  /** 分析模型的详情；recordId 有值时表示继续填写这条已保存的记录 */
  | { name: 'model'; id: ModelId; recordId: string | null }
  | { name: 'work'; id: string }
  | { name: 'record'; id: string };

const LIBRARY: Location = { name: 'library' };

export default function TemplatePane({ onOpenNotes }: { onOpenNotes?: () => void }) {
  const { state, dispatch } = useStore();
  const [location, setLocation] = useState<Location>(LIBRARY);
  // 查找条件放在这里，进出详情页后回来时保持不变
  const [filters, setFilters] = useState<LibraryFilters>(DEFAULT_FILTERS);

  const teamTemplates = state.templates;
  const notes = state.notes;
  const goals = state.goals ?? [];
  const viewerId = state.currentUser?.id ?? null;

  const works = useMemo(() => buildWorkItems(TEMPLATE_CATALOG, teamTemplates), [teamTemplates]);
  const result = useMemo(() => filterLibrary(filters, works), [filters, works]);
  const { records, unreadable } = useMemo(() => listTemplateRecords(notes, viewerId), [notes, viewerId]);

  const backToLibrary = () => setLocation(LIBRARY);

  function patchFilters(patch: Partial<LibraryFilters>) {
    setFilters(prev => ({ ...prev, ...patch }));
  }

  function clearSearch() {
    // 与演示相同：「清空」同时去掉所选的问题，类型和领域恢复为全部
    setFilters(prev => ({ ...prev, keyword: '', questionId: null, type: 'all', category: 'all' }));
  }

  function continueRecord(record: TemplateRecord) {
    const model = getModel(record.data.modelId);
    if (!model) return;
    // 这个模型里还有没有保存的填写内容时先确认：继续填写这条记录会替换那些内容
    const cached = loadSession(viewerId, model);
    const unsaved = !cached.recordId && !cached.savedContent && hasWorkspaceContent(cached.workspace);
    if (unsaved && !window.confirm(`「${model.name}」里还有没有保存的填写内容，继续填写这条记录会替换它。是否继续？`)) return;
    setLocation({ name: 'model', id: model.id, recordId: record.id });
  }

  function deleteRecord(record: TemplateRecord) {
    if (!window.confirm(`确定把「${record.title}」移入回收站吗？（30 天内可以在笔记的回收站里恢复）`)) return;
    dispatch({ type: 'DELETE_NOTE', payload: record.id });
    setLocation(LIBRARY);
  }

  if (location.name === 'model') {
    const model = getModel(location.id);
    if (model) {
      return <ModelDetail key={`${model.id}:${location.recordId ?? ''}`} model={model} recordId={location.recordId} onBack={backToLibrary} />;
    }
  }

  if (location.name === 'work') {
    const item = works.find(w => w.id === location.id);
    if (item) {
      return <WorkDetail key={item.id} item={item} onBack={backToLibrary} onOpenNotes={onOpenNotes} />;
    }
  }

  if (location.name === 'record') {
    const record = records.find(r => r.id === location.id);
    if (record) {
      return (
        <RecordView
          key={record.id}
          record={record}
          goalTitle={goals.find(g => g.id === record.data.goalId && !g.deletedAt)?.title ?? record.data.goalTitle}
          canEdit={!!state.currentUser}
          onBack={backToLibrary}
          onContinue={() => continueRecord(record)}
          onDelete={() => deleteRecord(record)}
        />
      );
    }
  }

  // 找不到对应的模型、模板或记录时（例如已被删除），回到模版库
  return (
    <TemplateLibraryHome
      filters={filters}
      onFilters={patchFilters}
      onClearSearch={clearSearch}
      result={result}
      totalWorks={works.length}
      records={records}
      unreadable={unreadable}
      loggedIn={!!state.currentUser}
      goalTitleOf={goalId => goals.find(g => g.id === goalId && !g.deletedAt)?.title ?? ''}
      onOpenModel={id => setLocation({ name: 'model', id, recordId: null })}
      onOpenWork={id => setLocation({ name: 'work', id })}
      onOpenRecord={id => setLocation({ name: 'record', id })}
      onContinueRecord={continueRecord}
      onDeleteRecord={deleteRecord}
    />
  );
}
