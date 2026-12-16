/**
 * 「从模板创建」窗口：选一个整组模板 → 确认名称后缀、开始日期、负责人 → 一次性创建全部事项并恢复关联。
 * 创建后提供「撤销」：把这一次创建的事项全部移入回收站。按需加载。
 */
import React, { useMemo, useState } from 'react';
import { useStore } from '@/store/useStore';
import { genId } from '@/store/utils';
import { todayISO } from '@/lib/assistant/core';
import type { Template } from '@/types';
import { shiftDay, describeBundle, type BundleTemplateData } from '@/lib/bundleTemplate';
import { bundleData, makeBundlePlan, runBundlePlan, undoBundlePlan, canUndoBundlePlan, type BundlePlan } from '@/lib/bundleTemplateStore';
import { DialogShell, toast, KIND_LABEL, inputClass, primaryButtonClass, secondaryButtonClass } from './BundleUi';

export interface BundleCreated { goal: number; project: number; task: number }

/** 这一项在模板里的层级深度（只用于预览时的缩进） */
function depthOfItem(data: BundleTemplateData, i: BundleTemplateData['items'][number], seen = 0): number {
  const parents = [i.parentGoalKey, i.goalKey, i.projectKey, i.parentTaskKey].filter((k): k is string => !!k);
  if (parents.length === 0 || seen > 20) return 0;
  return 1 + Math.max(...parents.map(k => { const p = data.items.find(x => x.key === k); return p ? depthOfItem(data, p, seen + 1) : 0; }));
}

export default function CreateFromBundleDialog({ templates, initial, onClose, onCreated }: {
  /** 可选的整组模板 */
  templates: Template[];
  /** 已经选定一个模板时直接进入确认窗口 */
  initial?: Template | null;
  onClose: () => void;
  onCreated?: (count: BundleCreated) => void;
}) {
  const { state, dispatch } = useStore();
  const [picked, setPicked] = useState<Template | null | undefined>(initial);
  const [suffix, setSuffix] = useState('');
  const [startDate, setStartDate] = useState(todayISO());
  const me = state.currentUser;
  const [leaderId, setLeaderId] = useState(me?.id ?? '');
  const [done, setDone] = useState<{ plan: BundlePlan; data: BundleTemplateData } | null>(null);
  const members = (state.members ?? []).filter(m => m.status === 'active');

  const data = picked ? bundleData(picked) : null;
  const opts = { suffix: suffix.trim(), startDate, leaderId, teamId: state.currentTeamId || '__default__' };
  // 预览用的计划（编号是临时的），只用来看数量和成环的前置关系
  const preview = useMemo(() => (data ? makeBundlePlan(data, opts, k => `preview-${k}`) : null), [data, suffix, startDate, leaderId, state.currentTeamId]);

  const create = () => {
    if (!picked || !data) return;
    if (!leaderId) { toast('请选择负责人', 'error'); return; }
    if (!startDate) { toast('请选择开始日期', 'error'); return; }
    const prefix = { goal: 'g', project: 'p', task: 't', kr: 'kr', st: 'st' } as const;
    const plan = makeBundlePlan(data, opts, k => genId(prefix[k]));
    runBundlePlan(dispatch, plan);
    setDone({ plan, data });
    onCreated?.({ goal: plan.createdIds.goal.length, project: plan.createdIds.project.length, task: plan.createdIds.task.length });
    const dropped = plan.droppedBlockedBy > 0 ? `；有 ${plan.droppedBlockedBy} 条前置关系会成环，已去掉` : '';
    toast(`已创建 ${describeBundle(data)}${dropped}`);
  };
  const undo = () => {
    if (!done) return;
    undoBundlePlan(dispatch, done.plan);
    toast('已撤销，这次创建的事项都移入了回收站', 'info');
    onClose();
  };

  if (done) {
    return (
      <DialogShell testId="bundle-create-result" title="创建完成" onClose={onClose}
        footer={<div className="flex items-center justify-between gap-3">{canUndoBundlePlan(state, done.plan) ? <button type="button" className={secondaryButtonClass} onClick={undo} data-testid="bundle-create-undo">撤销这次创建</button> : <span className="text-xs text-muted-foreground" data-testid="bundle-create-no-undo">你没有删除权限，无法撤销这次创建</span>}<button type="button" className={primaryButtonClass} onClick={onClose}>完成</button></div>}>
        <p className="text-sm" data-testid="bundle-create-result-text">已创建 {describeBundle(done.data)}。新事项都还没有开始，进度为 0。</p>
        <p className="text-xs text-muted-foreground mt-2">撤销在关闭这个窗口之前有效；撤销后这次创建的事项会移入回收站，需要时可以到回收站恢复。</p>
      </DialogShell>
    );
  }

  if (!data || !picked) {
    return (
      <DialogShell testId="bundle-create" title="从整组模板创建" onClose={onClose}>
        {templates.length === 0 ? (
          <p className="text-sm text-muted-foreground">团队里还没有整组模板。可以在目标、项目或任务的详情里点「存为模板」，把一组事项保存为模板。</p>
        ) : (
          <ul className="divide-y divide-border border border-border rounded-lg">
            {templates.map(t => {
              const d = bundleData(t);
              const creator = state.members.find(m => m.id === t.createdBy)?.name;
              return (
                <li key={t.id}>
                  <button type="button" className="w-full text-left px-3 py-3 hover:bg-accent/50 cursor-pointer" onClick={() => setPicked(t)} data-testid="bundle-create-pick">
                    <div className="text-sm font-medium break-all">{t.title}</div>
                    <div className="text-xs text-muted-foreground">{d ? describeBundle(d) : ''}{creator ? ` · ${creator} 保存` : ''}</div>
                    {t.description && <div className="text-xs text-muted-foreground mt-1 break-all">{t.description}</div>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </DialogShell>
    );
  }

  return (
    <DialogShell testId="bundle-create-confirm" title={`从「${picked.title}」创建`} onClose={onClose}
      footer={<div className="flex items-center justify-between gap-3"><span className="text-xs text-muted-foreground" data-testid="bundle-create-count">将创建 {describeBundle(data)}</span><button type="button" className={primaryButtonClass} onClick={create} disabled={!leaderId || !startDate || !preview} data-testid="bundle-create-submit">创建</button></div>}>
      <label className="block text-xs font-medium mb-1" htmlFor="bundle-suffix">名称后缀（可以不填）</label>
      <input id="bundle-suffix" className={inputClass} value={suffix} maxLength={60} placeholder="例如：2027 一季度" onChange={e => setSuffix(e.target.value)} data-testid="bundle-suffix" />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
        <div>
          <label className="block text-xs font-medium mb-1" htmlFor="bundle-start">开始日期</label>
          <input id="bundle-start" type="date" className={inputClass} value={startDate} onChange={e => setStartDate(e.target.value)} data-testid="bundle-start" />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1" htmlFor="bundle-leader">负责人</label>
          <select id="bundle-leader" className={inputClass} value={leaderId} onChange={e => setLeaderId(e.target.value)} data-testid="bundle-leader">
            <option value="">请选择</option>
            {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </div>
      </div>
      <div className="text-xs font-medium mt-3 mb-1">将创建的事项</div>
      <ul className="border border-border rounded-lg divide-y divide-border max-h-[36vh] overflow-y-auto" data-testid="bundle-preview">
        {data.items.map(i => {
          const depth = depthOfItem(data, i);
          // 目标和项目的日期不能为空：没有保存日期的，按创建时的默认规则显示（开始日期；结束日期为目标 90 天、项目 30 天）
          const start = shiftDay(startDate, i.startOffset) ?? (i.kind === 'task' ? null : startDate);
          const end = shiftDay(startDate, i.endOffset) ?? (i.kind === 'goal' ? shiftDay(startDate, 90) : i.kind === 'project' ? shiftDay(startDate, 30) : null);
          return (
            <li key={i.key} className="px-3 py-1.5 text-sm break-all" style={{ paddingLeft: 12 + depth * 16 }}>
              <span className="text-xs text-muted-foreground mr-1">{KIND_LABEL[i.kind]}</span>{i.title}
              <span className="text-xs text-muted-foreground ml-2">{start || end ? `${start ?? '不限'}${end ? ` 至 ${end}` : ''}` : '不填日期'}</span>
            </li>
          );
        })}
      </ul>
      {preview && preview.droppedBlockedBy > 0 && <p className="text-xs text-muted-foreground mt-2">有 {preview.droppedBlockedBy} 条前置关系不会带上（会成环，或超过了每项任务 20 个前置的上限）。</p>}
      <p className="text-xs text-muted-foreground mt-2">新事项都还没有开始，进度为 0，不带进度、完成记录、评论和附件。日期按模板里保存的先后间隔，从开始日期起顺延。</p>
    </DialogShell>
  );
}
