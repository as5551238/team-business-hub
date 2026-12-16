/* eslint-disable react-refresh/only-export-components */
/**
 * 事项模板的入口组件（体积很小，随页面一起加载）；真正的窗口按需加载。
 * 受「事项模板」开关控制：开关关闭（或总开关关闭）时，这些入口都不显示。
 */
import React, { Suspense, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAssistantFeatures, isFeatureOn } from '@/lib/assistant/core';
import type { Template } from '@/types';
import { bundleTopKinds, type BundleRef, type BundleKind } from '@/lib/bundleTemplate';
import { bundleTemplates, bundleData } from '@/lib/bundleTemplateStore';
import type { BundleCreated } from './CreateFromBundleDialog';
import { DialogShell } from './BundleUi';

const SaveAsTemplateDialog = React.lazy(() => import('./SaveAsTemplateDialog'));
const CreateFromBundleDialog = React.lazy(() => import('./CreateFromBundleDialog'));
const BundleManager = React.lazy(() => import('./BundleManager'));

function Susp({ children }: { children: ReactNode }) { return <Suspense fallback={null}>{children}</Suspense>; }

const linkButtonClass = 'flex items-center gap-1.5 px-2.5 py-1 rounded text-xs hover:bg-accent transition-colors cursor-pointer min-h-[36px]';

/** 「存为模板」按钮：点击后打开保存窗口 */
export function SaveAsTemplateButton({ roots, className, label = '存为模板', testId = 'save-as-template' }: { roots: BundleRef[]; className?: string; label?: string; testId?: string }) {
  useAssistantFeatures();
  const [open, setOpen] = useState(false);
  if (!isFeatureOn('itemTpl') || roots.length === 0) return null;
  return (
    <>
      <button type="button" className={`${className ?? linkButtonClass} min-h-[36px]`} onClick={() => setOpen(true)} data-testid={testId}>{label}</button>
      {open && <Susp><SaveAsTemplateDialog roots={roots} onClose={() => setOpen(false)} /></Susp>}
    </>
  );
}

/** 「从模板创建」按钮：点击后打开选择整组模板的窗口 */
export function CreateFromBundleButton({ templates, className, label = '从模板创建', onCreated, testId = 'create-from-bundle' }: { templates: Template[]; className?: string; label?: string; onCreated?: (c: BundleCreated) => void; testId?: string }) {
  useAssistantFeatures();
  const [open, setOpen] = useState(false);
  if (!isFeatureOn('itemTpl') || templates.length === 0) return null;
  return (
    <>
      <button type="button" className={className ?? linkButtonClass} onClick={() => setOpen(true)} data-testid={testId}>{label}</button>
      {open && <Susp><CreateFromBundleDialog templates={templates} onClose={() => setOpen(false)} onCreated={onCreated} /></Susp>}
    </>
  );
}

/** 直接打开某个整组模板的确认窗口（例如知识库模版页、管理列表里的「从模板创建」） */
export function CreateFromBundleModal({ templates, tpl, onClose, onCreated }: { templates: Template[]; tpl: Template | null; onClose: () => void; onCreated?: (c: BundleCreated) => void }) {
  if (!isFeatureOn('itemTpl')) return null;
  return <Susp><CreateFromBundleDialog templates={templates} initial={tpl} onClose={onClose} onCreated={onCreated} /></Susp>;
}

/** 直接打开「存为模板」窗口（例如批量工具栏） */
export function SaveAsTemplateModal({ roots, onClose }: { roots: BundleRef[]; onClose: () => void }) {
  if (!isFeatureOn('itemTpl')) return null;
  return <Susp><SaveAsTemplateDialog roots={roots} onClose={onClose} /></Susp>;
}

/** 团队整组模板的管理列表（按需加载） */
export function LazyBundleManager(props: React.ComponentProps<typeof BundleManager>) {
  return <Susp><BundleManager {...props} /></Susp>;
}

/** 在这些新建窗口里出现的整组模板：目标窗口和项目窗口列出含有目标或项目的模板；任务窗口列出全部模板 */
export const BUNDLE_KINDS_FOR = { goal: ['goal'], project: ['project'], task: ['goal', 'project', 'task'] } as const satisfies Record<'goal' | 'project' | 'task', readonly BundleKind[]>;

/**
 * 新建窗口里「从模板创建」需要的整组模板列表与确认窗口（三个新建窗口共用）。
 * 创建完成并关闭窗口后调用 onDone（例如关闭新建窗口，让用户看到刚创建的事项）。
 */
export function useBundleCreate(window: 'goal' | 'project' | 'task', templates: Template[], onDone?: () => void) {
  const kinds = BUNDLE_KINDS_FOR[window];
  // 「管理模板」里列出团队里的全部整组模板，不只是当前窗口能用的
  const all = useMemo(() => bundleTemplates(templates), [templates]);
  const bundles = useMemo(() => bundleTemplates(templates).filter(t => { const d = bundleData(t); return !!d && bundleTopKinds(d).some(k => (kinds as readonly BundleKind[]).includes(k)); }), [templates, kinds]);
  const [picked, setPicked] = useState<Template | null>(null);
  const created = useRef(false);
  const modal = picked ? (
    <CreateFromBundleModal templates={bundles} tpl={picked} onCreated={() => { created.current = true; }} onClose={() => { setPicked(null); if (created.current) onDone?.(); }} />
  ) : null;
  return { bundles, all, pick: setPicked, modal };
}

/** 「管理模板」窗口：列出团队整组模板，可以从这里直接从模板创建 */
export function BundleManagerModal({ templates, onClose, onCreated }: { templates: Template[]; onClose: () => void; onCreated?: () => void }) {
  const [picked, setPicked] = useState<Template | null>(null);
  const created = useRef(false);
  if (!isFeatureOn('itemTpl')) return null;
  if (picked) return <CreateFromBundleModal templates={templates} tpl={picked} onCreated={() => { created.current = true; }} onClose={() => { setPicked(null); if (created.current) { onCreated?.(); onClose(); } }} />;
  return (
    <Susp>
      <DialogShell testId="bundle-manager-modal" title="管理团队模板" onClose={onClose}>
        <BundleManager templates={templates} onUse={setPicked} />
      </DialogShell>
    </Susp>
  );
}
