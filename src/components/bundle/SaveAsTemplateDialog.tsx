/**
 * 「存为模板」窗口：选择要带上的事项、填写模板名称，保存为团队模板。
 * 从详情面板、列表行的菜单、批量工具栏打开；按需加载，不增加首页脚本体积。
 */
import React, { useMemo, useState } from 'react';
import { useStore } from '@/store/useStore';
import { collectBundleCandidates, toggleBundleCandidate, checkWithChildren, makeBundle, BUNDLE_MAX_ITEMS, type BundleRef, type BundleKind } from '@/lib/bundleTemplate';
import { bundleTemplates, canManageBundle, saveBundleTemplate, bundleRecordType } from '@/lib/bundleTemplateStore';
import { DialogShell, toast, KIND_LABEL, inputClass, primaryButtonClass } from './BundleUi';

function defaultTitle(state: ReturnType<typeof useStore>['state'], roots: BundleRef[]): string {
  const first = roots[0];
  const item = first?.kind === 'goal' ? state.goals.find(g => g.id === first.id)
    : first?.kind === 'project' ? state.projects.find(p => p.id === first.id)
      : first ? state.tasks.find(t => t.id === first.id) : undefined;
  const name = item?.title ?? '';
  return roots.length > 1 ? `${name} 等 ${roots.length} 项` : name;
}

function countByKind(ids: ReadonlySet<string>, candidates: ReturnType<typeof collectBundleCandidates>['candidates']): Record<BundleKind, number> {
  const n: Record<BundleKind, number> = { goal: 0, project: 0, task: 0 };
  for (const c of candidates) if (ids.has(c.id)) n[c.kind]++;
  return n;
}

export default function SaveAsTemplateDialog({ roots, onClose }: { roots: BundleRef[]; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const scope = useMemo(() => collectBundleCandidates(state, roots), [state, roots]);
  const [checked, setChecked] = useState<ReadonlySet<string>>(() => new Set(scope.candidates.filter(c => c.defaultChecked).map(c => c.id)));
  const [title, setTitle] = useState(() => defaultTitle(state, roots));
  const [description, setDescription] = useState('');
  // 名称与已有模板相同时的选择：new 另存为新模板，overwrite 覆盖更新（只有本人或管理员创建的模板可以覆盖）
  const [sameNameChoice, setSameNameChoice] = useState<'new' | 'overwrite'>('new');
  const me = state.currentUser;
  const result = useMemo(() => makeBundle(state, scope, checked), [state, scope, checked]);
  const n = countByKind(checked, scope.candidates);
  const total = n.goal + n.project + n.task;
  const sameName = bundleTemplates(state.templates).filter(t => t.title.trim() === title.trim());
  const mine = sameName.find(t => canManageBundle(t, me));

  const toggle = (id: string, next: boolean) => setChecked(prev => (next ? checkWithChildren(scope, prev, id) : toggleBundleCandidate(scope, prev, id, false)));

  const submit = () => {
    if (!result.data) { toast(result.error ?? '无法保存', 'error'); return; }
    const overwriteId = mine && sameNameChoice === 'overwrite' ? mine.id : null;
    // 名称与别人创建的模板相同时只能另存：名称自动加序号
    let finalTitle = title.trim();
    if (!overwriteId && sameName.length) {
      const taken = new Set(bundleTemplates(state.templates).map(t => t.title.trim()));
      let i = 2;
      while (taken.has(`${title.trim()} (${i})`)) i++;
      finalTitle = `${title.trim()} (${i})`;
    }
    const mode = saveBundleTemplate(dispatch, { title: finalTitle, description: description.trim(), data: result.data, type: bundleRecordType(roots), userId: me?.id ?? '', overwriteId });
    toast(mode === 'updated' ? `已更新团队模板「${finalTitle}」` : `已保存为团队模板「${finalTitle}」`);
    onClose();
  };

  return (
    <DialogShell testId="save-template" title="存为模板" onClose={onClose}
      footer={(
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground" data-testid="save-template-count">将保存 {n.goal > 0 && `${n.goal} 个目标、`}{n.project > 0 && `${n.project} 个项目、`}{n.task} 项任务</span>
          <button type="button" className={primaryButtonClass} onClick={submit} disabled={!result.data || !title.trim() || !me} data-testid="save-template-submit">存为模板</button>
        </div>
      )}>
      <label className="block text-xs font-medium mb-1" htmlFor="save-template-title">模板名称</label>
      <input id="save-template-title" className={inputClass} value={title} maxLength={100} onChange={e => setTitle(e.target.value)} data-testid="save-template-title" />
      {sameName.length > 0 && (
        <div className="mt-2 text-xs space-y-1" data-testid="save-template-same-name">
          {mine ? (
            <div className="flex flex-wrap items-center gap-3">
              <span>已经有一个同名模板。</span>
              <label className="inline-flex items-center gap-1 cursor-pointer min-h-[36px]"><input type="radio" name="same-name" checked={sameNameChoice === 'new'} onChange={() => setSameNameChoice('new')} /> 另存为新模板</label>
              <label className="inline-flex items-center gap-1 cursor-pointer min-h-[36px]"><input type="radio" name="same-name" checked={sameNameChoice === 'overwrite'} onChange={() => setSameNameChoice('overwrite')} /> 覆盖更新</label>
            </div>
          ) : (
            <span>已经有一个同名的模板（{sameName[0].title}）。保存时会自动加上序号，另存为新模板。</span>
          )}
        </div>
      )}
      <label className="block text-xs font-medium mt-3 mb-1" htmlFor="save-template-desc">说明（可以不填）</label>
      <textarea id="save-template-desc" className={inputClass} rows={2} maxLength={500} value={description} onChange={e => setDescription(e.target.value)} data-testid="save-template-desc" />
      <div className="text-xs font-medium mt-3 mb-1">要带上的事项（点整行勾选或取消）</div>
      <ul className="border border-border rounded-lg divide-y divide-border max-h-[40vh] overflow-y-auto" data-testid="save-template-list">
        {scope.candidates.map(c => (
          <li key={c.id}>
            <label className="flex items-start gap-2 px-3 py-2 cursor-pointer hover:bg-accent/50" style={{ paddingLeft: 12 + c.depth * 18 }} data-testid="save-template-row" data-checked={checked.has(c.id) ? '1' : '0'}>
              <input type="checkbox" className="mt-1 min-h-[24px] min-w-[24px]" checked={checked.has(c.id)} onChange={e => toggle(c.id, e.target.checked)} />
              <span className="text-sm break-all flex-1"><span className="text-xs text-muted-foreground mr-1">{KIND_LABEL[c.kind]}</span>{c.title || '（未命名）'}</span>
            </label>
          </li>
        ))}
      </ul>
      {scope.hiddenCount > 0 && <p className="text-xs text-muted-foreground mt-2" data-testid="save-template-hidden">另有 {scope.hiddenCount} 项无权限查看，没有带入。</p>}
      {(result.droppedBlockedBy ?? 0) > 0 && result.data && <p className="text-xs text-muted-foreground mt-1">有 {result.droppedBlockedBy} 条前置关系不在保存范围内，不会保存。</p>}
      {total > BUNDLE_MAX_ITEMS && <p className="text-xs text-destructive mt-2">一次最多保存 {BUNDLE_MAX_ITEMS} 项事项，请先精简（当前 {total} 项）。</p>}
      <p className="text-xs text-muted-foreground mt-2">保存的是现在这一刻的副本：名称、说明、层级和关联会保存；负责人、进度、完成记录、评论和附件不会保存，日期按先后间隔保存。模板对全团队可见。</p>
    </DialogShell>
  );
}
