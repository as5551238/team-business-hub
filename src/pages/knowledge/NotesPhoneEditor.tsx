/**
 * 手机上的笔记编辑器（2026-12-19 减负）
 *
 * 占满整个屏幕（盖住壳层的顶栏和底部导航），只留一条顶栏：返回、标题、格式、更多。
 * 格式工具栏默认收起，点「格式」展开；只读预览、大纲、版本历史、AI 分析、另存为模板、颜色与分类、置顶、分享、
 * 展开到浮动窗口、移入回收站都在「更多」菜单里。这些操作与电脑端相同（都由笔记面板提供），只是换了位置，没有删掉任何一个。
 */
import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Eye, FileText, History, ListTree, Mail, Maximize2, MoreHorizontal, Palette, Pin, PinOff, Share2, Sparkles, Trash2, Type } from 'lucide-react';
import { NOTE_COLORS } from '../admin/constants';
import { cn } from '@/lib/utils';

type Menu = 'main' | 'outline' | 'history' | 'share' | 'meta';

const MENU_ITEM = 'flex w-full min-h-[44px] items-center gap-2.5 rounded-lg px-3 text-left text-sm text-foreground hover:bg-muted cursor-pointer disabled:opacity-50';
const PANEL_TITLE = 'flex items-center gap-1 border-b border-border/60 px-1 pb-1 mb-1';

interface Props {
  title: string;
  onTitleChange: (title: string) => void;
  /** 返回笔记列表 */
  onBack: () => void;
  /** 正文区域（只读预览或编辑器）。参数：是否不显示编辑器自带的格式工具栏 */
  renderBody: (hideToolbar: boolean) => ReactNode;
  showPreview: boolean;
  onTogglePreview: () => void;
  folded: boolean;
  onToggleFolded: () => void;
  outline: { level: number; text: string }[];
  onOutlineJump: (index: number) => void;
  versions: { ts: number; title: string; content: string }[];
  onRestoreVersion: (content: string, title: string) => void;
  aiLoading: boolean;
  onAiRun: () => void;
  /** 把当前笔记另存为模板 */
  onSaveAsTemplate: () => void;
  /** AI 分析的结果面板（与电脑端相同），由笔记面板提供 */
  aiPanel: ReactNode;
  isPinned: boolean;
  onTogglePin: () => void;
  onShareNative: () => void;
  onShareEmail: () => void;
  onShareWechat: () => void;
  onCopyShare: () => void;
  shareStatus: string | null;
  onOpenOverlay: () => void;
  onDelete: () => void;
  color: string;
  onColorChange: (color: string) => void;
  category: string;
  onCategoryChange: (category: string) => void;
}

/** 「更多」菜单里二级面板的标题行：左边是返回「更多操作」的按钮 */
function PanelTitle({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <div className={PANEL_TITLE}>
      <button type="button" onClick={onBack} aria-label="返回更多操作" className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-muted-foreground hover:bg-muted cursor-pointer">
        <ChevronRight size={18} className="rotate-180" />
      </button>
      <span className="text-sm font-semibold">{label}</span>
    </div>
  );
}

export default function NotesPhoneEditor({
  title, onTitleChange, onBack, renderBody, showPreview, onTogglePreview, folded, onToggleFolded,
  outline, onOutlineJump, versions, onRestoreVersion, aiLoading, onAiRun, onSaveAsTemplate, aiPanel,
  isPinned, onTogglePin, onShareNative, onShareEmail, onShareWechat, onCopyShare, shareStatus,
  onOpenOverlay, onDelete, color, onColorChange, category, onCategoryChange,
}: Props) {
  // 格式工具栏默认收起，点一下顶栏的「格式」展开
  const [fmtOpen, setFmtOpen] = useState(false);
  const [menu, setMenu] = useState<Menu | null>(null);

  useEffect(() => {
    if (!menu) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenu(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu]);

  const close = () => setMenu(null);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="编辑笔记"
      data-testid="k-editor-overlay"
      data-k-editor-overlay=""
      className="fixed inset-0 z-[60] flex flex-col bg-card"
      style={{ paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      {/* 顶栏：返回、标题、格式、更多 */}
      <div className="relative flex flex-shrink-0 items-center gap-0.5 border-b border-border px-1" data-k-chrome="编辑器顶栏">
        <button type="button" onClick={onBack} aria-label="返回笔记列表" title="返回笔记列表" data-testid="k-editor-back" className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-primary hover:bg-muted cursor-pointer">
          <ChevronLeft size={20} />
        </button>
        <input
          aria-label="笔记标题"
          className="h-[44px] min-w-0 flex-1 bg-transparent px-1 text-base font-semibold text-foreground outline-none border-none"
          placeholder="笔记标题"
          value={title}
          onChange={e => onTitleChange(e.target.value)}
        />
        {!showPreview && (
          <button
            type="button"
            onClick={() => setFmtOpen(v => !v)}
            aria-label="格式工具栏"
            aria-expanded={fmtOpen}
            title={fmtOpen ? '收起格式工具栏' : '展开格式工具栏'}
            data-testid="k-editor-fmt"
            className={cn('inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg cursor-pointer', fmtOpen ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted')}
          >
            <Type size={18} />
          </button>
        )}
        <button
          type="button"
          onClick={() => setMenu(v => (v ? null : 'main'))}
          aria-label="更多操作"
          aria-haspopup="menu"
          aria-expanded={menu !== null}
          title="更多操作"
          data-testid="k-editor-more"
          className={cn('inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg cursor-pointer', menu ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted')}
        >
          <MoreHorizontal size={20} />
        </button>

        {menu && (
          <>
            {/* 点菜单以外的位置关闭菜单 */}
            <div className="fixed inset-0 z-40" onClick={close} data-testid="k-editor-menu-backdrop" />
            <div
              role={menu === 'main' ? 'menu' : undefined}
              aria-label={menu === 'main' ? '更多操作' : undefined}
              data-testid="k-editor-menu"
              className="absolute right-1 top-full z-50 mt-1 max-h-[75vh] w-[300px] max-w-[calc(100vw-8px)] overflow-y-auto rounded-xl border border-border bg-card p-1.5 shadow-lg"
            >
              {menu === 'main' && (
                <>
                  <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => { onTogglePreview(); close(); }}><Eye size={16} />{showPreview ? '回到编辑' : '只读预览'}</button>
                  <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => setMenu('outline')}><ListTree size={16} />大纲导航</button>
                  <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => { onToggleFolded(); close(); }}><ChevronDown size={16} />{folded ? '展开全文' : '折叠视图'}</button>
                  <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => setMenu('history')}><History size={16} />版本历史</button>
                  <button type="button" role="menuitem" className={MENU_ITEM} disabled={aiLoading} onClick={() => { onAiRun(); close(); }}><Sparkles size={16} className="text-primary" />{aiLoading ? '分析中...' : 'AI 分析'}</button>
                  <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => { onSaveAsTemplate(); close(); }}><FileText size={16} />另存为模板</button>
                  <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => setMenu('meta')}><Palette size={16} />颜色与分类</button>
                  <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => { onTogglePin(); close(); }}>{isPinned ? <PinOff size={16} className="text-primary" /> : <Pin size={16} />}{isPinned ? '取消置顶' : '置顶'}</button>
                  <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => setMenu('share')}><Share2 size={16} />分享</button>
                  <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => { onOpenOverlay(); close(); }}><Maximize2 size={16} />展开到浮动窗口</button>
                  <button type="button" role="menuitem" className={cn(MENU_ITEM, 'text-red-600')} onClick={() => { onDelete(); close(); }}><Trash2 size={16} />移入回收站</button>
                </>
              )}

              {menu === 'outline' && (
                <>
                  <PanelTitle label="大纲导航" onBack={() => setMenu('main')} />
                  {outline.length === 0 ? (
                    <div className="px-3 py-2 text-[12px] text-muted-foreground">无标题结构（用标题1-3组织长文后可跳转）</div>
                  ) : outline.map((h, i) => (
                    <button key={i} type="button" className="flex min-h-[44px] w-full items-baseline gap-2 rounded-lg px-3 text-left text-sm hover:bg-muted cursor-pointer" style={{ paddingLeft: `${12 + (h.level - 1) * 14}px` }} onClick={() => { onOutlineJump(i); close(); }}>
                      <span className="text-[12px] text-muted-foreground">H{h.level}</span>
                      <span className="truncate">{h.text.slice(0, 24)}</span>
                    </button>
                  ))}
                </>
              )}

              {menu === 'history' && (
                <>
                  <PanelTitle label="版本历史" onBack={() => setMenu('main')} />
                  {versions.length === 0 ? (
                    <div className="px-3 py-2 text-[12px] text-muted-foreground">暂无历史快照（编辑5分钟后自动快照）</div>
                  ) : versions.map((v, i) => (
                    <div key={v.ts} className="flex min-h-[44px] items-center gap-2 border-b border-border/30 px-1 py-1 last:border-b-0">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{v.title || '无标题'}</div>
                        <div className="text-[12px] text-muted-foreground">{new Date(v.ts).toLocaleString('zh-CN')} {i === 0 && '· 当前'}</div>
                      </div>
                      {i > 0 && <button type="button" className="min-h-[44px] rounded-lg bg-primary/10 px-3 text-[12px] font-medium text-primary hover:bg-primary/20 cursor-pointer" onClick={() => { onRestoreVersion(v.content, v.title); close(); }}>恢复</button>}
                    </div>
                  ))}
                </>
              )}

              {menu === 'share' && (
                <>
                  <PanelTitle label="分享" onBack={() => setMenu('main')} />
                  <button type="button" className={MENU_ITEM} onClick={() => { onShareNative(); close(); }}><Share2 size={16} />分享到微信好友/系统</button>
                  <button type="button" className={MENU_ITEM} onClick={() => { onShareEmail(); close(); }}><Mail size={16} />通过邮件分享</button>
                  <button type="button" className={MENU_ITEM} onClick={() => { onShareWechat(); close(); }}><Share2 size={16} />分享到企业微信群</button>
                  <button type="button" className={MENU_ITEM} onClick={() => { onCopyShare(); close(); }}><Share2 size={16} />复制内容（发微信兜底）</button>
                </>
              )}

              {menu === 'meta' && (
                <>
                  <PanelTitle label="颜色与分类" onBack={() => setMenu('main')} />
                  <div className="flex flex-wrap items-center gap-2 px-1 py-1">
                    {NOTE_COLORS.map(c => (
                      <button
                        key={c}
                        type="button"
                        aria-label={`笔记颜色 ${c}`}
                        title="笔记颜色"
                        data-testid={`k-editor-color-${c.replace('#', '')}`}
                        className={cn('h-[44px] w-[44px] rounded-full border-2 transition-transform cursor-pointer', color === c ? 'border-primary ring-2 ring-primary/30 scale-110' : 'border-gray-300')}
                        style={{ backgroundColor: c }}
                        onClick={() => onColorChange(c)}
                      />
                    ))}
                  </div>
                  <label className="block px-1 pb-1">
                    <span className="mb-1 block text-[12px] text-muted-foreground">分类</span>
                    <input
                      className="min-h-[44px] w-full rounded-lg border border-border bg-card px-3 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                      placeholder="分类"
                      value={category}
                      onChange={e => onCategoryChange(e.target.value)}
                    />
                  </label>
                </>
              )}
            </div>
          </>
        )}
      </div>

      {/* AI 分析结果（与电脑端相同的面板） */}
      {aiPanel}

      {/* 正文：占满其余空间 */}
      <div className="flex min-h-0 flex-1 flex-col">{renderBody(!fmtOpen)}</div>

      {shareStatus && (
        <div role="status" className="pointer-events-none absolute bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-foreground px-3 py-1.5 text-[12px] text-background shadow-lg">
          {shareStatus}
        </div>
      )}
    </div>
  );
}
