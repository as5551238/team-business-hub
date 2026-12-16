/**
 * 团队整组模板的管理列表：搜索、只看我创建的、改名、删除、从模板创建。
 * 管理中心「模板市场」里管理员使用；普通成员从「从模板创建 → 管理模板」进入，看到的是同一份团队模板。
 */
import React, { useMemo, useState } from 'react';
import { useStore } from '@/store/useStore';
import type { Template } from '@/types';
import { bundleData, canManageBundle, renameBundleTemplate, deleteBundleTemplate } from '@/lib/bundleTemplateStore';
import { describeBundle } from '@/lib/bundleTemplate';
import { toast, inputClass, primaryButtonClass, secondaryButtonClass } from './BundleUi';

export default function BundleManager({ templates, onUse, readOnly, emptyText }: {
  templates: Template[];
  /** 点击「从模板创建」时调用；不传则不显示这个按钮 */
  onUse?: (tpl: Template) => void;
  /** 只显示，不提供改名和删除 */
  readOnly?: boolean;
  emptyText?: string;
}) {
  const { state, dispatch } = useStore();
  const [q, setQ] = useState('');
  const [mineOnly, setMineOnly] = useState(false);
  const [editing, setEditing] = useState<Template | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const me = state.currentUser;
  const rows = useMemo(() => templates.filter(t => {
    const data = bundleData(t);
    const text = `${t.title} ${t.description ?? ''}`.toLowerCase();
    if (q.trim() && !text.includes(q.trim().toLowerCase()) && !(data?.items ?? []).some(i => i.title.toLowerCase().includes(q.trim().toLowerCase()))) return false;
    if (mineOnly && t.createdBy !== me?.id) return false;
    return true;
  }), [templates, q, mineOnly, me?.id]);

  if (templates.length === 0) return <p className="text-sm text-muted-foreground" data-testid="bundle-manager-empty">{emptyText ?? '团队里还没有整组模板。在目标、项目或任务的详情里点「存为模板」，就可以把一组事项保存为模板。'}</p>;

  return (
    <div data-testid="bundle-manager">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <input className={`${inputClass} max-w-[260px]`} placeholder="按名称搜索模板" value={q} onChange={e => setQ(e.target.value)} aria-label="搜索模板" data-testid="bundle-search" />
        <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer min-h-[36px]"><input type="checkbox" checked={mineOnly} onChange={e => setMineOnly(e.target.checked)} data-testid="bundle-mine-only" /> 只看我创建的</label>
      </div>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">没有符合条件的模板。</p> : (
        <ul className="divide-y divide-border border border-border rounded-lg">
          {rows.map(t => {
            const data = bundleData(t);
            const creator = state.members.find(m => m.id === t.createdBy)?.name ?? '未知成员';
            const manageable = canManageBundle(t, me);
            return (
              <li key={t.id} className="px-3 py-2.5" data-testid="bundle-row">
                {editing?.id === t.id ? (
                  <div className="space-y-2">
                    <input className={inputClass} value={title} maxLength={100} aria-label="模板名称" onChange={e => setTitle(e.target.value)} data-testid="bundle-rename-title" />
                    <textarea className={inputClass} rows={2} maxLength={500} value={description} aria-label="模板说明" onChange={e => setDescription(e.target.value)} data-testid="bundle-rename-desc" />
                    <div className="flex gap-2">
                      <button type="button" className={primaryButtonClass} disabled={!title.trim()} onClick={() => { renameBundleTemplate(dispatch, t.id, { title: title.trim(), description: description.trim() }, me?.id ?? ''); setEditing(null); toast('已保存'); }} data-testid="bundle-rename-save">保存</button>
                      <button type="button" className={secondaryButtonClass} onClick={() => setEditing(null)}>取消</button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-start gap-2">
                    <div className="flex-1 min-w-[200px]">
                      <div className="text-sm font-medium break-all">{t.title}<span className="text-xs text-muted-foreground ml-2">{data ? describeBundle(data) : ''}</span></div>
                      <div className="text-xs text-muted-foreground">{creator} 保存{t.description ? ` · ${t.description}` : ''}</div>
                    </div>
                    {!readOnly && (
                      <div className="flex flex-wrap gap-1.5">
                        {onUse && <button type="button" className={secondaryButtonClass} onClick={() => onUse(t)} data-testid="bundle-use">从模板创建</button>}
                        {manageable && <button type="button" className={secondaryButtonClass} onClick={() => { setEditing(t); setTitle(t.title); setDescription(t.description ?? ''); }} data-testid="bundle-rename">改名</button>}
                        {manageable && <button type="button" className={`${secondaryButtonClass} text-destructive`} onClick={() => { if (confirm(`确认删除模板「${t.title}」？只会从团队模板里移除，不影响任何目标、项目和任务。`)) { deleteBundleTemplate(dispatch, t.id); toast('已删除模板', 'info'); } }} data-testid="bundle-delete">删除</button>}
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!readOnly && <p className="text-xs text-muted-foreground mt-2">所有成员都可以保存团队模板；改名和删除只有创建人本人和管理员可以。删除模板不会影响任何目标、项目和任务。</p>}
    </div>
  );
}

