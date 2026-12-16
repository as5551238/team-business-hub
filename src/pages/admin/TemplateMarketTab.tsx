/**
 * 模板市场 — 项目模板一键部署、模板创作、模板浏览
 * Phase 3-5: Templates (免费模板市场，不含付费)
 */
import { useState, useMemo, useCallback } from 'react';
import { useStore } from '@/store/useStore';
import {
  LayoutTemplate,
  Search,
  Download,
  Plus,
  ChevronDown,
  ChevronRight,
  Sparkles,
  Briefcase,
  GraduationCap,
  Heart,
  Lightbulb,
  Rocket,
  CheckCircle2,
  Star,
  FileText,
  Share2,
  Check,
} from 'lucide-react';
import { useAssistantFeatures, isFeatureOn } from '@/lib/assistant/core';
import { bundleTemplates } from '@/lib/bundleTemplateStore';
import { LazyBundleManager, CreateFromBundleModal } from '@/components/bundle/BundleEntry';
import type { Template } from '@/types';
import { TEMPLATE_CATALOG, deployProjectTemplate, type BuiltinProjectTemplate } from '@/lib/templateDeploy';

// ===== 类型定义 =====

type TemplateCategory = 'business' | 'education' | 'personal' | 'startup' | 'all';

/** 内置项目模板的目录在 lib/templateDeploy.ts，与知识库的「模版」子模块共用同一份 */
type ProjectTemplate = BuiltinProjectTemplate;

const CATEGORY_CONFIG: Record<TemplateCategory, { label: string; icon: typeof Briefcase; color: string }> = {
  business: { label: '企业管理', icon: Briefcase, color: 'text-blue-600 bg-blue-100' },
  education: { label: '教育学习', icon: GraduationCap, color: 'text-purple-600 bg-purple-100' },
  personal: { label: '个人生活', icon: Heart, color: 'text-pink-600 bg-pink-100' },
  startup: { label: '创业创新', icon: Rocket, color: 'text-orange-600 bg-orange-100' },
  all: { label: '全部', icon: LayoutTemplate, color: 'text-gray-600 bg-gray-100' },
};

// ===== 子组件 =====

function TemplateCard({
  template,
  isExpanded,
  onToggle,
  onDeploy,
}: {
  template: ProjectTemplate;
  isExpanded: boolean;
  onToggle: () => void;
  onDeploy: (id: string) => void;
}) {
  const [shareCopied, setShareCopied] = useState(false);

  const handleShare = () => {
    const shareData = JSON.stringify({
      id: template.id,
      name: template.name,
      goals: template.goals,
      projects: template.projects,
    });
    const encoded = btoa(encodeURIComponent(shareData));
    const url = `${window.location.origin}${window.location.pathname}#template=${encoded}`;
    navigator.clipboard.writeText(url).then(() => {
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2000);
    });
  };

  const catConfig = CATEGORY_CONFIG[template.category];
  const CatIcon = catConfig.icon;
  return (
    <div className={`border rounded-lg overflow-hidden transition-all ${isExpanded ? 'ring-1 ring-primary/30' : ''}`}>
      <button
        type="button"
        className="w-full flex items-center gap-2 px-3 py-2.5 text-left hover:bg-muted/30 transition-colors"
        onClick={onToggle}
      >
        {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${catConfig.color}`}>
          <CatIcon size={14} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-semibold truncate">{template.name}</span>
            {template.industry && (
              <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-50 text-emerald-600 dark:bg-emerald-900/20 shrink-0">{template.industry}</span>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground truncate">{template.description}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[10px] text-muted-foreground flex items-center gap-0.5"><Download size={10} />{template.useCount}</span>
          <span className="text-[10px] text-amber-500 flex items-center gap-0.5"><Star size={10} className="fill-amber-400" />{template.rating}</span>
        </div>
      </button>

      {isExpanded && (
        <div className="px-3 pb-3 space-y-3 bg-muted/5">
          <p className="text-xs text-muted-foreground leading-relaxed">{template.preview}</p>

          {/* 目标和KR */}
          <div className="space-y-2">
            {template.goals.map((goal, gi) => (
              <div key={gi} className="border rounded-lg p-2.5 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Sparkles size={12} className="text-primary" />
                  {goal.title}
                </div>
                {goal.keyResults.map((kr, ki) => (
                  <div key={ki} className="flex items-center gap-1.5 text-[11px] text-muted-foreground pl-4">
                    <div className="w-1.5 h-1.5 rounded-full bg-primary/50" />
                    {kr}
                  </div>
                ))}
              </div>
            ))}
          </div>

          {/* 项目概览 */}
          <div className="space-y-1">
            <div className="text-[10px] font-semibold text-muted-foreground">包含项目</div>
            <div className="flex flex-wrap gap-2">
              {template.projects.map((p, pi) => (
                <div key={pi} className="flex items-center gap-1 px-2 py-1 rounded bg-card border text-[11px]">
                  <FileText size={10} className="text-muted-foreground" />
                  <span className="font-medium">{p.title}</span>
                  <span className="text-muted-foreground">({p.taskCount}个任务)</span>
                </div>
              ))}
            </div>
          </div>

          {/* 标签 */}
          <div className="flex flex-wrap gap-1">
            {template.tags.map(tag => (
              <span key={tag} className="px-1.5 py-0.5 rounded text-[10px] bg-primary/10 text-primary">#{tag}</span>
            ))}
          </div>

          {/* 操作 */}
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onDeploy(template.id)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-primary text-white hover:bg-primary/90 transition-colors"
            >
              <Download size={12} />一键部署
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-muted text-foreground hover:bg-muted/80 transition-colors"
            >
              {shareCopied ? <Check size={12} className="text-emerald-500" /> : <Share2 size={12} />}
              {shareCopied ? '已复制' : '分享'}
            </button>
            <span className="text-[10px] text-muted-foreground">作者: {template.author}</span>
          </div>
        </div>
      )}
    </div>
  );
}

// ===== 主组件 =====

export function TemplateMarketTab() {
  const { state, dispatch } = useStore();
  // 「事项模板」开关打开时，这里显示团队模板；关闭时恢复为原来的「导出 / 导入模板文件」
  useAssistantFeatures();
  const bundleOn = isFeatureOn('itemTpl');
  const bundles = bundleTemplates(state.templates);
  const [useBundle, setUseBundle] = useState<Template | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<TemplateCategory>('all');
  const [deployedIds, setDeployedIds] = useState<Set<string>>(new Set());

  const filteredTemplates = useMemo(() => {
    let list = TEMPLATE_CATALOG;
    if (categoryFilter !== 'all') {
      list = list.filter(t => t.category === categoryFilter);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(t =>
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.tags.some(tag => tag.toLowerCase().includes(q))
      );
    }
    return list;
  }, [categoryFilter, searchQuery]);

  const handleDeploy = useCallback((templateId: string) => {
    const template = TEMPLATE_CATALOG.find(t => t.id === templateId);
    if (!template) return;
    // 与知识库「模版」子模块的一键部署是同一个函数；没有指定负责人的目标和项目，负责人是执行部署的这位管理员
    deployProjectTemplate(template, dispatch, state.currentUser?.id ?? '');
    setDeployedIds(prev => new Set([...prev, templateId]));
  }, [dispatch, state.currentUser?.id]);

  return (
    <div className="space-y-4">
      {/* 概览 */}
      <div className="grid grid-cols-4 gap-3">
        <div className="bg-card rounded-xl p-3 border">
          <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1"><LayoutTemplate size={12} />模板总数</div>
          <div className="text-xl font-bold">{TEMPLATE_CATALOG.length}</div>
        </div>
        <div className="bg-card rounded-xl p-3 border">
          <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1"><Download size={12} />总部署次数</div>
          <div className="text-xl font-bold text-green-600">{TEMPLATE_CATALOG.reduce((s, t) => s + t.useCount, 0)}</div>
        </div>
        <div className="bg-card rounded-xl p-3 border">
          <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1"><Lightbulb size={12} />分类数</div>
          <div className="text-xl font-bold">{Object.keys(CATEGORY_CONFIG).length - 1}</div>
        </div>
        <div className="bg-card rounded-xl p-3 border">
          <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1"><CheckCircle2 size={12} />已部署</div>
          <div className="text-xl font-bold text-blue-600">{deployedIds.size}</div>
        </div>
      </div>

      {/* 搜索 + 筛选 */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2">
        <div className="relative flex-1 w-full">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="搜索模板名称、描述、标签..."
            className="w-full pl-8 pr-3 py-1.5 text-xs border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary/30"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-1">
          {(Object.entries(CATEGORY_CONFIG) as [TemplateCategory, typeof CATEGORY_CONFIG.business][]).map(([key, config]) => {
            const Icon = config.icon;
            return (
              <button
                key={key}
                onClick={() => setCategoryFilter(key)}
                className={`flex items-center gap-1 px-2 py-1.5 rounded text-[11px] font-medium transition-colors ${categoryFilter === key ? 'bg-primary text-white' : 'bg-muted text-muted-foreground hover:bg-muted/80'}`}
              >
                <Icon size={10} />{config.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 模板列表 */}
      <div className="space-y-2">
        {filteredTemplates.length === 0 ? (
          <div className="text-center py-8 text-sm text-muted-foreground">
            {searchQuery ? `未找到匹配 "${searchQuery}" 的模板` : '暂无模板'}
          </div>
        ) : (
          filteredTemplates.map(template => (
            <TemplateCard
              key={template.id}
              template={template}
              isExpanded={expandedId === template.id}
              onToggle={() => setExpandedId(expandedId === template.id ? null : template.id)}
              onDeploy={handleDeploy}
            />
          ))
        )}
      </div>

      {/* 自定义模板提示 */}
      {!bundleOn && (<div className="bg-blue-50 border border-blue-200 rounded-lg p-4 space-y-2">
        <h4 className="font-semibold text-sm flex items-center gap-2"><Plus size={14} />创建自定义模板</h4>
        <p className="text-xs text-blue-700">
          选择现有的目标和项目，将其打包为可复用的模板。自定义模板可导出分享给团队。
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 transition-colors"
            onClick={() => {
              const state = (window as any).__TBH_STORE__;
              if (!state) { alert('暂无数据可导出'); return; }
              const goals = Object.values(state.goals || {}).map((g: any) => ({ title: g.title, keyResults: (g.keyResults || []).map((kr: any) => kr.title) }));
              const projects = Object.values(state.projects || {}).map((p: any) => ({ title: p.title, taskCount: Object.values(state.tasks || {}).filter((t: any) => t.projectId === p.id).length }));
              if (goals.length === 0 && projects.length === 0) { alert('请先创建目标或项目再导出模板'); return; }
              const tplData = JSON.stringify({ name: '我的自定义模板', goals, projects }, null, 2);
              const blob = new Blob([tplData], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `tbh-template-${Date.now()}.json`;
              a.click();
              URL.revokeObjectURL(url);
            }}
          >
            <Download size={12} />导出当前数据为模板
          </button>
          <button
            type="button"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white text-blue-600 border border-blue-300 hover:bg-blue-50 transition-colors"
            onClick={() => {
              const input = document.createElement('input');
              input.type = 'file';
              input.accept = '.json';
              input.onchange = (e) => {
                const file = (e.target as HTMLInputElement).files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = (ev) => {
                  try {
                    const tpl = JSON.parse(ev.target?.result as string);
                    alert(`模板"${tpl.name}"导入成功！包含${tpl.goals?.length || 0}个目标和${tpl.projects?.length || 0}个项目。`);
                  } catch { alert('模板文件格式错误'); }
                };
                reader.readAsText(file);
              };
              input.click();
            }}
          >
            <Share2 size={12} />导入模板文件
          </button>
        </div>
      </div>)}
      {bundleOn && (
        <div className="border border-border rounded-lg p-4 space-y-2" data-testid="team-bundles">
          <h4 className="font-semibold text-sm flex items-center gap-2"><Plus size={14} />团队模板</h4>
          <p className="text-xs text-muted-foreground">成员把一组目标、项目、任务保存为模板后，会出现在这里。可以查看、改名、删除，或从模板整组创建。</p>
          <LazyBundleManager templates={bundles} onUse={setUseBundle} />
        </div>
      )}
      {useBundle && <CreateFromBundleModal templates={bundles} tpl={useBundle} onClose={() => setUseBundle(null)} />}
    </div>
  );
}
