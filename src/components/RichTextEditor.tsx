import { useEditor, EditorContent, type Editor, Mark, mergeAttributes } from '@tiptap/react';
import { StarterKit } from '@tiptap/starter-kit';
import { Color } from '@tiptap/extension-color';
import { TextStyle } from '@tiptap/extension-text-style';
import { Highlight } from '@tiptap/extension-highlight';
import { Link } from '@tiptap/extension-link';
import { Placeholder } from '@tiptap/extension-placeholder';
import UnderlineExt from '@tiptap/extension-underline';
import ImageExt from '@tiptap/extension-image';
import TaskListExt from '@tiptap/extension-task-list';
import TaskItemExt from '@tiptap/extension-task-item';
import MentionExt from '@tiptap/extension-mention';
import { ReactRenderer } from '@tiptap/react';
import MentionList from '@/components/MentionList';
import type { Member } from '@/types';
import { compressImageToDataUrl } from '@/lib/imageCompress';
import {
  Bold, Italic, Strikethrough, Heading1, Heading2, Heading3,
  List, ListOrdered, Code, Link2, Undo, Redo, Highlighter,
  Palette, RemoveFormatting, Underline, Image as ImageIcon, ListTodo, Sparkles
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * TipTap Rich Text Editor — 非受控模式
 *
 * 关键设计：TipTap是ProseMirror内核，不能用React受控模式(content prop驱动setContent)，
 * 否则会形成 onUpdate→onChange→setState→prop变化→setContent 循环，导致光标重置/无法编辑。
 *
 * 正确模式：非受控 + key重建
 * - 编辑器内部own状态，onUpdate仅通知父组件保存
 * - 切换笔记时通过key={noteId}销毁旧实例、创建新实例
 * - 绝不用useEffect同步content prop → editor.setContent()
 *
 * 进化新增（对标 OneNote）：
 * - P0-4 选区浮动工具条：选中文字就地浮出高频格式按钮，无需回滚顶部
 * - P1-5 笔记标记 Mark：重要/问题/待办（span[data-note-mark]，同步到 note.tags）
 * - P2-7 图片粘贴/拖入：压缩后 base64 内嵌（无 Storage bucket 架构）
 */

/** P1-5 标记扩展：span[data-note-mark="重要|问题|待办"] */
const NoteMark = Mark.create<{ markType: string }>({
  name: 'noteMark',
  addAttributes() {
    return {
      markType: {
        default: '重要',
        parseHTML: el => el.getAttribute('data-note-mark') || '重要',
        renderHTML: attrs => ({ 'data-note-mark': attrs.markType }),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-note-mark]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes), 0];
  },
});

const MARK_STYLE: Record<string, { bg: string; bar: string }> = {
  重要: { bg: '#fee2e2', bar: '#ef4444' },
  问题: { bg: '#ffedd5', bar: '#f97316' },
  待办: { bg: '#d1fae5', bar: '#22c55e' },
};

interface RichTextEditorProps {
  initialContent: string;
  onChange: (html: string) => void;
  placeholder?: string;
  className?: string;
  onFocus?: () => void;
  members?: Member[];
  onMentionsChange?: (memberIds: string[]) => void;
  /** 不显示格式工具栏（手机上默认收起，由外面决定什么时候展开）；选中文字时浮出的工具条不受影响 */
  hideToolbar?: boolean;
  /** 手机上的样式：工具栏和选区浮动工具条里的按钮不小于 44×44 像素，颜色面板显示在工具栏下方（不会被横向滚动的工具栏裁掉） */
  touch?: boolean;
}

const FONT_COLORS = [
  '#000000', '#ef4444', '#f97316', '#eab308', '#22c55e',
  '#3b82f6', '#8b5cf6', '#ec4899', '#6b7280', '#ffffff'
];

const BG_COLORS = [
  '#fef3c7', '#dbeafe', '#dcfce7', '#fce7f3',
  '#f3e8ff', '#ffedd5', '#e2e8f0', '#fecaca', '#ccfbf1'
];

/** Toolbar button — defined at module level to avoid remount on every render */
function ToolbarButton({ onClick, isActive, title, children }: { onClick: () => void; isActive?: boolean; title: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`rte-btn p-1.5 rounded-lg transition-colors ${isActive ? 'bg-primary/10 text-primary' : 'hover:bg-muted text-muted-foreground'}`}
    >
      {children}
    </button>
  );
}

export default function RichTextEditor({ initialContent, onChange, placeholder, className, onFocus, members, onMentionsChange, hideToolbar = false, touch = false }: RichTextEditorProps) {
  // Debounce ref: avoid calling onChange on every keystroke
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestHtml = useRef<string>(initialContent);
  const membersRef = useRef<Member[]>(members || []);
  membersRef.current = members || [];
  const [showFontColor, setShowFontColor] = useState(false);
  const [showBgColor, setShowBgColor] = useState(false);
  const fontColorRef = useRef<HTMLDivElement>(null);
  const bgColorRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  // P0-4 选区浮动工具条位置（null=隐藏）
  const [selMenu, setSelMenu] = useState<{ top: number; left: number } | null>(null);

  // 点击外部关闭颜色面板
  useEffect(() => {
    if (!showFontColor && !showBgColor) return;
    const handler = (e: MouseEvent) => {
      if (showFontColor && fontColorRef.current && !fontColorRef.current.contains(e.target as Node)) setShowFontColor(false);
      if (showBgColor && bgColorRef.current && !bgColorRef.current.contains(e.target as Node)) setShowBgColor(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showFontColor, showBgColor]);

  // Build mention suggestion config (only active when members prop provided)
  const mentionSuggestion = members ? {
    items: ({ query }: { query: string }) => {
      const q = query.toLowerCase();
      return membersRef.current.filter(m => {
        const name = (m.name || m.nickname || '').toLowerCase();
        return name.includes(q);
      }).slice(0, 10);
    },
    render: () => {
      let reactRenderer: InstanceType<typeof ReactRenderer> | null = null;
      let popup: HTMLDivElement | null = null;
      const updatePos = (clientRect: (() => DOMRect | null) | undefined) => {
        const rect = clientRect?.();
        if (rect && popup) { popup.style.top = `${rect.bottom + 4}px`; popup.style.left = `${rect.left}px`; }
      };
      return {
        onStart: (props: any) => {
          reactRenderer = new ReactRenderer(MentionList, { props, editor: props.editor as Editor });
          popup = document.createElement('div');
          popup.style.position = 'fixed';
          popup.style.zIndex = '9999';
          popup.appendChild(reactRenderer.element);
          document.body.appendChild(popup);
          updatePos(props.clientRect);
        },
        onUpdate: (props: any) => { reactRenderer?.updateProps(props); updatePos(props.clientRect); },
        onKeyDown: (props: any) => (reactRenderer?.ref as any)?.onKeyDown(props) ?? false,
        onExit: () => { popup?.remove(); popup = null; reactRenderer = null; },
      };
    },
  } : undefined;

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
      }),
      TextStyle,
      Color,
      Highlight.configure({ multicolor: true }),
      Link.configure({ openOnClick: false, autolink: true, HTMLAttributes: { class: 'text-primary underline', target: '_blank', rel: 'noopener noreferrer' } }),
      UnderlineExt,
      ImageExt.configure({ inline: false, allowBase64: true, HTMLAttributes: { class: 'rounded-lg max-w-full' } }),
      TaskListExt.configure({ itemTypeName: 'taskItem' }),
      TaskItemExt.configure({ nested: true }),
      NoteMark,
      ...(mentionSuggestion ? [MentionExt.configure({
        HTMLAttributes: { class: 'mention' },
        suggestion: mentionSuggestion,
        renderLabel: (opts: any) => `@${opts.node.attrs.label || opts.node.attrs.id}`,
      })] : []),
      Placeholder.configure({ placeholder: placeholder || '开始书写...' }),
    ],
    content: initialContent,
    editorProps: {
      attributes: {
        class: 'prose prose-sm max-w-none focus:outline-none min-h-full p-4 text-sm',
      },
      // P2-7 粘贴图片：压缩后 base64 内嵌（不依赖 Storage）
      handlePaste: (view, event) => {
        const files = event.clipboardData?.files;
        if (!files || files.length === 0) return false;
        const file = Array.from(files).find(f => f.type.startsWith('image/'));
        if (!file) return false;
        compressImageToDataUrl(file).then(dataUrl => {
          if (!dataUrl) return;
          const node = view.state.schema.nodes.image?.create({ src: dataUrl });
          if (node) view.dispatch(view.state.tr.replaceSelectionWith(node));
        });
        return true;
      },
      // P2-7 拖入图片文件同样处理
      handleDrop: (view, event) => {
        const files = event.dataTransfer?.files;
        if (!files || files.length === 0) return false;
        const file = Array.from(files).find(f => f.type.startsWith('image/'));
        if (!file) return false;
        event.preventDefault();
        compressImageToDataUrl(file).then(dataUrl => {
          if (!dataUrl) return;
          const node = view.state.schema.nodes.image?.create({ src: dataUrl });
          if (node) view.dispatch(view.state.tr.replaceSelectionWith(node));
        });
        return true;
      },
    },
    onUpdate: ({ editor: e }) => {
      const html = e.getHTML();
      latestHtml.current = html;
      // Extract mention member IDs for notification dispatch
      if (onMentionsChange) {
        const json = e.getJSON();
        const ids: string[] = [];
        const walk = (node: any) => {
          if (node.type === 'mention' && node.attrs?.id) ids.push(node.attrs.id);
          (node.content || []).forEach(walk);
        };
        walk(json);
        onMentionsChange(ids);
      }
      // Debounce: notify parent after 300ms of inactivity
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      debounceTimer.current = setTimeout(() => {
        onChange(html);
      }, 300);
    },
    onFocus: () => { onFocus?.(); },
  });

  // Cleanup debounce timer on unmount
  useEffect(() => {
    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    };
  }, []);

  // P0-4 选区浮动工具条：非空选区时就地浮出（不再需要回滚顶部工具栏）
  useEffect(() => {
    if (!editor) return;
    const updateSelMenu = () => {
      const { from, to, empty } = editor.state.selection;
      if (empty || from === to) { setSelMenu(null); return; }
      const text = editor.state.doc.textBetween(from, to, ' ', ' ');
      if (!text || !text.trim()) { setSelMenu(null); return; }
      try {
        const coords = editor.view.coordsAtPos(from);
        const box = containerRef.current?.getBoundingClientRect();
        if (!box) { setSelMenu(null); return; }
        const left = Math.min(Math.max(coords.left - box.left - 90, 8), Math.max(box.width - 248, 8));
        // 浮动工具条显示在选中文字的上一行：手机上的按钮更高，留出的距离也更大
        const top = Math.max(coords.top - box.top - (touch ? 58 : 46), 4);
        setSelMenu({ top, left });
      } catch { setSelMenu(null); }
    };
    editor.on('selectionUpdate', updateSelMenu);
    return () => { editor.off('selectionUpdate', updateSelMenu); };
  }, [editor, touch]);

  // Immediately flush pending changes when losing focus
  const handleBlur = useCallback(() => {
    if (debounceTimer.current) {
      clearTimeout(debounceTimer.current);
      onChange(latestHtml.current);
    }
  }, [onChange]);

  const setLink = useCallback(() => {
    if (!editor) return;
    const previousUrl = editor.getAttributes('link').href;
    const url = window.prompt('输入链接URL:', previousUrl || 'https://');
    if (url === null) return;
    if (url === '') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
  }, [editor]);

  const setImage = useCallback(() => {
    if (!editor) return;
    const url = window.prompt('输入图片URL（支持 http/https 外链）:', 'https://');
    if (!url || url === 'https://') return;
    editor.chain().focus().setImage({ src: url }).run();
  }, [editor]);

  if (!editor) return null;

  return (
    <div ref={containerRef} className={`relative flex flex-col min-h-0 flex-1 ${className || ''} ${touch ? 'rte-touch' : ''}`} data-testid="rte-root" data-hide-toolbar={hideToolbar ? 'true' : 'false'} onBlur={handleBlur}>
      {/* P0-4 选区浮动工具条：选中文字就地浮出，无需回滚顶部 */}
      {selMenu && editor && (
        <div
          className="absolute z-40 flex items-center gap-0.5 px-1 py-0.5 bg-card border border-border rounded-lg shadow-lg"
          style={{ top: selMenu.top, left: selMenu.left }}
          onMouseDown={e => e.preventDefault()}
        >
          <ToolbarButton onClick={() => editor.chain().focus().toggleBold().run()} isActive={editor.isActive('bold')} title="加粗"><Bold size={13} /></ToolbarButton>
          <ToolbarButton onClick={() => editor.chain().focus().toggleItalic().run()} isActive={editor.isActive('italic')} title="斜体"><Italic size={13} /></ToolbarButton>
          <ToolbarButton onClick={() => editor.chain().focus().toggleUnderline().run()} isActive={editor.isActive('underline')} title="下划线"><Underline size={13} /></ToolbarButton>
          <ToolbarButton onClick={() => editor.chain().focus().toggleStrike().run()} isActive={editor.isActive('strike')} title="删除线"><Strikethrough size={13} /></ToolbarButton>
          <ToolbarButton onClick={() => editor.chain().focus().toggleHighlight().run()} isActive={editor.isActive('highlight')} title="高亮"><Highlighter size={13} /></ToolbarButton>
          <ToolbarButton onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} isActive={editor.isActive('heading', { level: 2 })} title="二级标题"><Heading2 size={13} /></ToolbarButton>
          <ToolbarButton onClick={() => editor.chain().focus().unsetAllMarks().run()} title="清除格式"><RemoveFormatting size={13} /></ToolbarButton>
        </div>
      )}

      {/* Toolbar — 移动端单行横向滚动（21 个按钮在窄屏换行会占 110px+），桌面端换行。
          手机上默认不显示（hideToolbar），由笔记编辑器顶栏的「格式」按钮展开 */}
      {!hideToolbar && (
      <div className="rte-toolbar flex items-center gap-0.5 px-3 py-2 border-b border-border/50 flex-shrink-0 bg-muted/20 overflow-x-auto flex-nowrap md:flex-wrap md:overflow-visible [&>*]:shrink-0">
        <ToolbarButton onClick={() => editor.chain().focus().toggleBold().run()} isActive={editor.isActive('bold')} title="加粗">
          <Bold size={15} />
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleItalic().run()} isActive={editor.isActive('italic')} title="斜体">
          <Italic size={15} />
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleUnderline().run()} isActive={editor.isActive('underline')} title="下划线">
          <Underline size={15} />
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleStrike().run()} isActive={editor.isActive('strike')} title="删除线">
          <Strikethrough size={15} />
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()} isActive={editor.isActive('heading', { level: 1 })} title="标题1">
          <Heading1 size={15} />
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} isActive={editor.isActive('heading', { level: 2 })} title="标题2">
          <Heading2 size={15} />
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} isActive={editor.isActive('heading', { level: 3 })} title="标题3">
          <Heading3 size={15} />
        </ToolbarButton>

        <span className="w-px h-4 bg-border mx-1" />

        <ToolbarButton onClick={() => editor.chain().focus().toggleBulletList().run()} isActive={editor.isActive('bulletList')} title="无序列表">
          <List size={15} />
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleOrderedList().run()} isActive={editor.isActive('orderedList')} title="有序列表">
          <ListOrdered size={15} />
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleTaskList().run()} isActive={editor.isActive('taskList')} title="任务列表">
          <ListTodo size={15} />
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleCodeBlock().run()} isActive={editor.isActive('codeBlock')} title="代码块">
          <Code size={15} />
        </ToolbarButton>

        <span className="w-px h-4 bg-border mx-1" />

        {/* Font color picker */}
        <div className="relative" ref={fontColorRef}>
          <ToolbarButton onClick={() => setShowFontColor(v => !v)} isActive={showFontColor} title="字体颜色">
            <Palette size={15} />
          </ToolbarButton>
          {/* 电脑上：颜色面板浮在按钮下方。手机上（touch）：面板显示在工具栏下方（见下面），不会被横向滚动的工具栏裁掉 */}
          {!touch && showFontColor && (
            <div className="absolute left-0 top-full mt-1 bg-card border border-border rounded-lg shadow-lg p-2 flex flex-wrap gap-1 z-50 w-[200px]">
              {FONT_COLORS.map(c => (
                <button
                  key={`fc-${c}`}
                  type="button"
                  title={c}
                  className="w-5 h-5 rounded-full border border-gray-300 hover:scale-125 transition-transform"
                  style={{ backgroundColor: c, color: c === '#ffffff' ? '#999' : c }}
                  onClick={() => { editor.chain().focus().setColor(c).run(); setShowFontColor(false); }}
                />
              ))}
              <button
                type="button"
                title="重置字体颜色"
                className="w-5 h-5 rounded-full border border-gray-300 hover:scale-125 transition-transform flex items-center justify-center text-[10px] text-muted-foreground bg-white"
                onClick={() => { editor.chain().focus().unsetColor().run(); setShowFontColor(false); }}
              >
                ×
              </button>
            </div>
          )}
        </div>

        {/* Background highlight color picker */}
        <div className="relative" ref={bgColorRef}>
          <ToolbarButton onClick={() => setShowBgColor(v => !v)} isActive={showBgColor} title="背景高亮">
            <Highlighter size={15} />
          </ToolbarButton>
          {!touch && showBgColor && (
            <div className="absolute left-0 top-full mt-1 bg-card border border-border rounded-lg shadow-lg p-2 flex flex-wrap gap-1 z-50 w-[200px]">
              {BG_COLORS.map(c => (
                <button
                  key={`bg-${c}`}
                  type="button"
                  title={c}
                  className="w-5 h-5 rounded-full border border-gray-300 hover:scale-125 transition-transform"
                  style={{ backgroundColor: c }}
                  onClick={() => { editor.chain().focus().toggleHighlight({ color: c }).run(); setShowBgColor(false); }}
                />
              ))}
              <button
                type="button"
                title="移除背景高亮"
                className="w-5 h-5 rounded-full border border-gray-300 hover:scale-125 transition-transform flex items-center justify-center text-[10px] text-muted-foreground bg-white"
                onClick={() => { editor.chain().focus().unsetHighlight().run(); setShowBgColor(false); }}
              >
                ×
              </button>
            </div>
          )}
        </div>

        <ToolbarButton onClick={setLink} isActive={editor.isActive('link')} title="插入链接">
          <Link2 size={15} />
        </ToolbarButton>
        <ToolbarButton onClick={setImage} title="插入图片（也支持直接粘贴/拖入）">
          <ImageIcon size={15} />
        </ToolbarButton>

        <span className="w-px h-4 bg-border mx-1" />

        {/* P1-5 笔记标记：重要/问题/待办（同步 note.tags） */}
        {(['重要', '问题', '待办'] as const).map(mk => (
          <ToolbarButton
            key={`mark-${mk}`}
            onClick={() => editor.chain().focus().toggleMark('noteMark', { markType: mk }).run()}
            isActive={editor.isActive('noteMark', { markType: mk })}
            title={`标记：${mk}`}
          >
            <span style={{
              fontSize: 12,
              padding: '0 5px',
              borderRadius: 3,
              background: MARK_STYLE[mk]?.bg,
              borderLeft: `3px solid ${MARK_STYLE[mk]?.bar}`,
              color: '#374151',
            }}>{mk}</span>
          </ToolbarButton>
        ))}

        <span className="w-px h-4 bg-border mx-1" />

        <ToolbarButton onClick={() => editor.chain().focus().clearNodes().unsetAllMarks().run()} title="清除格式">
          <RemoveFormatting size={15} />
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().undo().run()} title="撤销">
          <Undo size={15} />
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().redo().run()} title="重做">
          <Redo size={15} />
        </ToolbarButton>
      </div>
      )}

      {/* 手机上的颜色面板：显示在工具栏下方的第二行，每个色块 44×44 像素 */}
      {touch && !hideToolbar && showFontColor && (
        <div ref={fontColorRef} className="flex flex-wrap gap-2 border-b border-border/50 bg-muted/20 px-3 py-2 flex-shrink-0" data-testid="rte-font-colors">
          {FONT_COLORS.map(c => (
            <button
              key={`fc-${c}`}
              type="button"
              title={c}
              className="h-[44px] w-[44px] rounded-full border border-gray-300"
              style={{ backgroundColor: c, color: c === '#ffffff' ? '#999' : c }}
              onClick={() => { editor.chain().focus().setColor(c).run(); setShowFontColor(false); }}
            />
          ))}
          <button
            type="button"
            title="重置字体颜色"
            className="h-[44px] w-[44px] rounded-full border border-gray-300 text-xs text-muted-foreground"
            onClick={() => { editor.chain().focus().unsetColor().run(); setShowFontColor(false); }}
          >
            ×
          </button>
        </div>
      )}
      {touch && !hideToolbar && showBgColor && (
        <div ref={bgColorRef} className="flex flex-wrap gap-2 border-b border-border/50 bg-muted/20 px-3 py-2 flex-shrink-0" data-testid="rte-bg-colors">
          {BG_COLORS.map(c => (
            <button
              key={`bg-${c}`}
              type="button"
              title={c}
              className="h-[44px] w-[44px] rounded-full border border-gray-300"
              style={{ backgroundColor: c }}
              onClick={() => { editor.chain().focus().toggleHighlight({ color: c }).run(); setShowBgColor(false); }}
            />
          ))}
          <button
            type="button"
            title="移除背景高亮"
            className="h-[44px] w-[44px] rounded-full border border-gray-300 text-xs text-muted-foreground"
            onClick={() => { editor.chain().focus().unsetHighlight().run(); setShowBgColor(false); }}
          >
            ×
          </button>
        </div>
      )}

      {/* Editor body */}
      <div className="flex-1 overflow-y-auto min-h-0 tiptap-editor-body">
        <EditorContent editor={editor} className="h-full" />
      </div>

      {/* Tiptap styles */}
      <style>{`
        .tiptap-editor-body .tiptap {
          min-height: 100%;
        }
        .tiptap-editor-body .tiptap p.is-editor-empty:first-child::before {
          color: #adb5bd;
          content: attr(data-placeholder);
          float: left;
          height: 0;
          pointer-events: none;
        }
        .tiptap-editor-body .tiptap h1 { font-size: 1.25rem; font-weight: 700; margin: 0.5rem 0; }
        .tiptap-editor-body .tiptap h2 { font-size: 1.125rem; font-weight: 600; margin: 0.5rem 0; }
        .tiptap-editor-body .tiptap h3 { font-size: 1rem; font-weight: 600; margin: 0.5rem 0; }
        .tiptap-editor-body .tiptap ul { list-style: disc; padding-left: 1.5rem; }
        .tiptap-editor-body .tiptap ol { list-style: decimal; padding-left: 1.5rem; }
        .tiptap-editor-body .tiptap pre { background: #f3f4f6; border: 1px solid #e5e7eb; border-radius: 0.5rem; padding: 0.75rem; margin: 0.5rem 0; font-size: 0.8rem; overflow-x: auto; }
        .tiptap-editor-body .tiptap code { background: #f3f4f6; padding: 0.125rem 0.25rem; border-radius: 0.25rem; font-size: 0.85em; }
        .tiptap-editor-body .tiptap pre code { background: transparent; padding: 0; }
        .tiptap-editor-body .tiptap mark { border-radius: 0.2rem; padding: 0.1em 0.2em; }
        .tiptap-editor-body .tiptap a { color: var(--primary); text-decoration: underline; }
        .tiptap-editor-body .tiptap p { margin: 0.25rem 0; }
        .tiptap-editor-body .tiptap blockquote { border-left: 3px solid var(--primary); padding-left: 0.75rem; color: #6b7280; margin: 0.5rem 0; }
        .tiptap-editor-body .tiptap ul[data-type="taskList"] { list-style: none; padding-left: 0; }
        .tiptap-editor-body .tiptap ul[data-type="taskList"] li { display: flex; align-items: flex-start; gap: 0.5rem; }
        .tiptap-editor-body .tiptap ul[data-type="taskList"] li > label { flex-shrink: 0; margin-top: 0.25rem; }
        .tiptap-editor-body .tiptap ul[data-type="taskList"] li > div { flex: 1; }
        .tiptap-editor-body .tiptap .mention { background: var(--primary); color: var(--primary-foreground); border-radius: 0.25rem; padding: 0.1em 0.3em; font-size: 0.85em; }
        .tiptap-editor-body .tiptap img { border-radius: 0.5rem; max-width: 100%; }
        .tiptap-editor-body .tiptap span[data-note-mark] { border-radius: 3px; padding: 0 4px; margin: 0 1px; }
        .tiptap-editor-body .tiptap span[data-note-mark="重要"] { background: #fee2e2; border-left: 3px solid #ef4444; }
        .tiptap-editor-body .tiptap span[data-note-mark="问题"] { background: #ffedd5; border-left: 3px solid #f97316; }
        .tiptap-editor-body .tiptap span[data-note-mark="待办"] { background: #d1fae5; border-left: 3px solid #22c55e; }
        /* 手机上（rte-touch）：工具栏和选区浮动工具条里的按钮不小于 44×44 像素 */
        .rte-touch .rte-btn { min-width: 44px; min-height: 44px; }
      `}</style>
    </div>
  );
}
