import { useState, useEffect, useRef, useMemo } from 'react';
import { useStore } from '@/store/useStore';
import { useNotes } from '@/store/hooks';
import { genId } from '@/store/utils';
import {
  Plus, Trash2, Tag, Search, Pin, PinOff, Palette, StickyNote, Share2, Eye, Maximize2,
  Sparkles, History, ListTree, RotateCcw, FileText, ChevronRight, ChevronDown, CornerDownRight, X, Mail
} from 'lucide-react';
import { NOTE_COLORS, FOLDERS } from '../admin/constants';
import { cn } from '@/lib/utils';
import RichTextEditor from '@/components/RichTextEditor';
import NoteOverlay from '@/components/NoteOverlay';
import DOMPurify from 'dompurify';
import { sendWeChatMessage } from '@/supabase/wechat';
import {
  isNoteDeleted, isTrashExpired, noteParentId, withParentTag, withoutParentTag,
  markTagsOf, hasAnyMark, withMarkTags, isAncestorOf, NOTE_MARK_NAMES,
} from '@/store/noteMeta';
import { htmlToText, matchSnippet, extractOutline, extractMarkNames } from '@/lib/noteSearch';
import { listNoteTemplates, saveCustomTemplate, resolveNewNoteFolder, type NoteTemplate } from '@/lib/noteTemplates';
import { saveNoteSnapshot, listNoteVersions } from '@/lib/noteVersioning';
import { aiNoteAnalysis, isNoteAiThrottled, type NoteAiResult } from '@/lib/noteAi';
import { buildShareText, buildMailtoUrl, buildSharePayload, canUseWebShare } from '@/lib/noteShare';
import type { Note } from '@/types';
import { canSeeAllNotes } from '@/lib/assistant/scope';
import { useAssistantFeatures } from '@/lib/assistant/core';
import { ordinaryNotes } from '@/lib/noteList';
import NotesPhoneEditor from './NotesPhoneEditor';
import { KnowledgeFab, PhoneTools } from './mobileSlimUi';
import { PHONE_BUTTON, PHONE_SELECT, pickFolder, useFocusSearchOnRequest, useKnowledgePhone } from './mobileSlim';

/**
 * 统一笔记面板（Phase1-P1 合并 NotesView/NotesTab，消除~95%重复代码）
 *
 * 2026-11 对标 OneNote 十二项进化（W1-W3 全量）：
 * - P0-1 回收站：软删除(tags标记) + 恢复/彻底删除 + 30天自动清理
 * - P0-2 模板体系：3个质量场景预置模板 + 自定义模板(localStorage)
 * - P0-3 AI三件套：摘要/要点/行动项 → 一键转任务
 * - P0-4 选区浮动工具条（在 RichTextEditor 内实现）
 * - P1-4 两级组织：左栏分区树 + 子笔记(缩进/展开/拖拽成父)
 * - P1-5 标记系统：重要/问题/待办 → tags 激活 + 标记筛选/摘要
 * - P1-6 搜索升级：纯文本匹配+命中高亮（不再误命中HTML标签）
 * - P2-8 版本历史：5分钟节流快照 + 一键恢复
 * - P2-11 大纲导航：标题结构跳转（编辑器内分节折叠的轻量对应物）
 *
 * 2026-12-19 手机端减负：手机宽度下（见 mobileSlim.ts）搜索、筛选和次要操作放进默认收起的工具栏块，
 * 新建笔记在右下角的悬浮按钮上，笔记编辑器占满整个屏幕（NotesPhoneEditor）；电脑宽度下与原来相同。
 */
export function NotesPane({ isAdmin = false, folderFilter: phoneFolderFilter, onFolderFilterChange }: {
  isAdmin?: boolean;
  /** 手机上：文件夹筛选显示在知识库页面顶部的下拉里，由页面传入（见 Knowledge.tsx） */
  folderFilter?: string;
  onFolderFilterChange?: (folder: string) => void;
} = {}) {
  const { state, dispatch } = useStore();
  const currentUser = state.currentUser;
  const members = state.members;
  // 可见范围（规则在 lib/assistant/scope.ts）：「工作」文件夹全员可见，其他文件夹只有创建者本人可见，列表、搜索、按文件夹筛选都经过它。
  // 管理员的全量视图只在「个人聚焦与可见范围」开关关闭时保留；开关打开后管理员也不能查看他人的私人笔记
  const rawNotes = useNotes(undefined, { all: isAdmin && canSeeAllNotes(currentUser) });
  const { addNote, updateNote, deleteNote, restoreNote, purgeNote } = rawNotes;
  // 质量问题库的记录也是一条笔记。质量问题库开关打开时，它们只在那个页签里显示，
  // 这里按普通笔记处理时全部去掉：列表、搜索、按文件夹筛选、分类、回收站和数量统计都不再出现；开关关闭时与原来完全一样
  // （判断方式与知识库页面的「质量问题库」页签一致：总开关和质量问题库开关都打开才排除）
  const features = useAssistantFeatures();
  const qualityCaseOn = features.master && features.on.qcase;
  const notes = ordinaryNotes(rawNotes.notes, qualityCaseOn);
  const visibleNotes = ordinaryNotes(rawNotes.visibleNotes, qualityCaseOn);
  const trashNotes = ordinaryNotes(rawNotes.trashNotes, qualityCaseOn);
  // 手机上文件夹筛选由知识库页面持有（显示在页面顶部的下拉里）；电脑上由本面板自己持有
  const [ownFolderFilter, setOwnFolderFilter] = useState('全部');
  const folderFilter = phoneFolderFilter ?? ownFolderFilter;
  const setFolderFilter = onFolderFilterChange ?? setOwnFolderFilter;
  const isPhone = useKnowledgePhone();
  const [noteSearch, setNoteSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('全部分类');
  const [markOnly, setMarkOnly] = useState(false);
  const [viewMode, setViewMode] = useState<'notes' | 'trash'>('notes');
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [editingContent, setEditingContent] = useState('');
  const [editingColor, setEditingColor] = useState(NOTE_COLORS[0]);
  const [editingCategory, setEditingCategory] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [expandedParents, setExpandedParents] = useState<Set<string>>(new Set());
  const [showTplMenu, setShowTplMenu] = useState(false);
  const [aiResult, setAiResult] = useState<NoteAiResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [showOutline, setShowOutline] = useState(false);
  const [foldedView, setFoldedView] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [editorRemountTick, setEditorRemountTick] = useState(0);
  const [tplStatus, setTplStatus] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const purgeRanRef = useRef(false);
  // P1-RECOVERY: latest editor HTML + whether the user actually edited the editor body.
  // Prevents the historical race where the editor mounted with stale/empty content and
  // subsequent title/category saves overwrote the real note content with empty text.
  const latestContentRef = useRef('');
  const editorEditRef = useRef(false);
  // Track mention IDs per note to avoid duplicate notifications
  const mentionHistoryRef = useRef<Record<string, Set<string>>>({});
  const currentMentionsRef = useRef<string[]>([]);

  const noteCategories = useMemo(() => { const cats = new Set<string>(); notes.forEach(n => { if (n.category) cats.add(n.category); }); return Array.from(cats); }, [notes]);

  // P1-6 纯文本索引（HTML 剥离后再匹配，避免误命中标签/属性）
  const textIndex = useMemo(() => {
    const map = new Map<string, string>();
    visibleNotes.forEach(n => map.set(n.id, htmlToText(n.content)));
    return map;
  }, [visibleNotes]);

  const filteredNotes = useMemo(() => {
    let result = notes;
    if (folderFilter !== '全部') result = result.filter(n => n.folder === folderFilter);
    if (categoryFilter !== '全部分类') result = result.filter(n => n.category === categoryFilter);
    if (markOnly) result = result.filter(n => hasAnyMark(n.tags));
    const q = noteSearch.trim().toLowerCase();
    if (q) result = result.filter(n => noteMatches(n));
    return result;
    function noteMatches(n: Note): boolean {
      const plain = textIndex.get(n.id) || '';
      return `${n.title}\n${plain}`.toLowerCase().includes(q);
    }
  }, [notes, noteSearch, categoryFilter, folderFilter, markOnly, textIndex]);

  const sortedNotes = useMemo(() => [...filteredNotes].sort((a, b) => { if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1; return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(); }), [filteredNotes]);
  const selectedNote = selectedNoteId ? visibleNotes.find(n => n.id === selectedNoteId && !isNoteDeleted(n.tags)) : null;

  // P0-1 进入面板时一次性清理超期回收站（>30天彻底删除）
  useEffect(() => {
    if (purgeRanRef.current) return;
    purgeRanRef.current = true;
    // 已删除的质量问题记录不显示在笔记回收站里，但和普通笔记一样只保留 30 天，到期后在这里一并清理
    const expired = rawNotes.visibleNotes.filter(n => isTrashExpired(n.tags));
    if (expired.length > 0) expired.forEach(n => purgeNote(n.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 手机上点悬浮按钮新建笔记后直接进入编辑器：新建的笔记排在最后一条，显示出来以后选中它
  const openNewestRef = useRef(false);
  useEffect(() => {
    if (!openNewestRef.current) return;
    openNewestRef.current = false;
    const created = visibleNotes[visibleNotes.length - 1];
    if (created) setSelectedNoteId(created.id);
  }, [visibleNotes]);

  // 壳层顶栏菜单里的「搜索」：正在编辑笔记时先回到列表，再把焦点放进搜索框
  useFocusSearchOnRequest(isPhone, () => { if (selectedNoteId) setSelectedNoteId(null); });

  useEffect(() => { if (selectedNote) { setEditingTitle(selectedNote.title); setEditingContent(selectedNote.content); latestContentRef.current = selectedNote.content; editorEditRef.current = false; setEditingColor(selectedNote.color); setEditingCategory(selectedNote.category || ''); currentMentionsRef.current = []; mentionHistoryRef.current[selectedNote.id] = new Set(); setAiResult(null); setShowOutline(false); setShowHistory(false); } }, [selectedNote?.id]);
  function handleMentionsChange(ids: string[]) { currentMentionsRef.current = ids; }
  function dispatchMentionNotifications(noteId: string, noteTitle: string) {
    const newIds = currentMentionsRef.current;
    const history = mentionHistoryRef.current[noteId] || new Set();
    const freshIds = newIds.filter(id => !history.has(id) && id !== currentUser?.id);
    if (freshIds.length === 0) return;
    for (const mid of freshIds) {
      dispatch({ type: 'ADD_NOTIFICATION', payload: { id: genId('n'), type: 'mentioned', title: '有人@了你', message: `${currentUser?.name || '团队成员'} 在笔记「${noteTitle}」中提及了你`, relatedId: noteId, relatedType: 'note', memberId: mid, read: false, createdAt: new Date().toISOString() } });
      history.add(mid);
    }
    mentionHistoryRef.current[noteId] = history;
  }
  function handleNoteSave() {
    if (!selectedNoteId || !selectedNote) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const id = selectedNoteId;
    let content = latestContentRef.current;
    if (!editorEditRef.current && !content && selectedNote.content) content = selectedNote.content;
    const title = editingTitle.trim() || '无标题';
    const color = editingColor;
    const category = editingCategory;
    const noteTitle = title;
    debounceRef.current = setTimeout(() => {
      // P1-5 标记同步：内容中的 data-note-mark → note.tags（保留元数据标记，不覆盖回收站/父子标记）
      const marks = extractMarkNames(content);
      const baseTags = (selectedNote.tags || []).filter(t => !t.startsWith('mark:'));
      const nextTags = withMarkTags(baseTags, marks);
      updateNote(id, { title, content, color, category, tags: nextTags });
      // P2-8 版本快照（5分钟节流）
      saveNoteSnapshot(id, title, content);
      dispatchMentionNotifications(id, noteTitle);
    }, 500);
  }
  useEffect(() => { return () => { if (debounceRef.current) clearTimeout(debounceRef.current); }; }, []);

  function handleNewNote(template?: NoteTemplate, openAfter = false) {
    // 保存到哪个文件夹：选中了具体文件夹就进这个文件夹；选中「全部」时，从模板新建的用模板自带的文件夹，普通新建的放进「工作」
    const folder = resolveNewNoteFolder(folderFilter, template);
    const memberId = currentUser?.id || '';
    addNote({
      title: template ? template.title : '新建笔记',
      content: template ? template.contentHtml : '',
      folder, color: NOTE_COLORS[0], isPinned: false,
      category: template ? template.category : '',
      tags: [], linkedItemId: null, linkedItemType: null,
      createdBy: memberId, updatedBy: memberId,
    });
    // 手机上：新建后直接打开这篇笔记
    openNewestRef.current = openAfter;
    setShowTplMenu(false);
    if (viewMode === 'trash') setViewMode('notes');
  }

  function handleDeleteNote(id: string, title: string) {
    if (!confirm(`确定将笔记「${title}」移入回收站吗？（30天内可恢复）`)) return;
    deleteNote(id);
    if (selectedNoteId === id) setSelectedNoteId(null);
  }
  function handleRestoreNote(id: string) { restoreNote(id); }
  function handlePurgeNote(id: string, title: string) {
    if (!confirm(`彻底删除「${title}」？此操作不可恢复。`)) return;
    purgeNote(id);
    if (selectedNoteId === id) setSelectedNoteId(null);
  }
  function togglePin(id: string, current: boolean) { updateNote(id, { isPinned: !current }); }
  /** 文件夹下拉：「+ 新建文件夹」时先弹出输入框；切换后不再选中笔记 */
  function handleFolderSelect(val: string) {
    const next = pickFolder(val);
    if (!next) return;
    setFolderFilter(next);
    setSelectedNoteId(null);
  }

  // P0-3 AI 三件套
  async function handleAiRun(mode: 'full' | 'actions') {
    if (!selectedNote) return;
    if (isNoteAiThrottled(selectedNote.id)) { setAiResult((prev: NoteAiResult | null) => prev); }
    setAiLoading(true); setAiResult(null);
    try {
      const result = await aiNoteAnalysis(selectedNote.id, selectedNote.title, latestContentRef.current || selectedNote.content);
      setAiResult(mode === 'actions' ? { ...result, summary: '' } : result);
    } finally { setAiLoading(false); }
  }
  function handleActionToTask(text: string) {
    const now = new Date().toISOString();
    dispatch({ type: 'ADD_TASK', payload: { title: text.slice(0, 120), description: `来源：笔记「${selectedNote?.title || ''}」`, projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium', leaderId: currentUser?.id || '', supporterIds: [], tags: [], category: '笔记行动项', startDate: null, dueDate: null, reminderDate: null, completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', summary: '', appType: 'personal' as const, discussionThreadId: null, teamId: '__default__', blockedBy: [], sprintId: null } });
    setTplStatus(`已转任务：${text.slice(0, 24)}`);
    setTimeout(() => setTplStatus(null), 2500);
    void now;
  }

  // P1-4 拖拽：笔记 → 分区（移动）；笔记 → 笔记（设为子笔记）
  function handleNoteDragStart(e: React.DragEvent, noteId: string) { e.dataTransfer.setData('text/tbh-note', noteId); e.dataTransfer.effectAllowed = 'move'; }
  function handleDropOnFolder(e: React.DragEvent, folder: string) {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/tbh-note');
    if (!id) return;
    const note = visibleNotes.find(n => n.id === id);
    if (!note || note.folder === folder) return;
    updateNote(id, { folder, tags: withoutParentTag(note.tags) }); // 换分区解除父子
  }
  function handleDropOnNote(e: React.DragEvent, targetId: string) {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/tbh-note');
    if (!id || id === targetId) return;
    const target = visibleNotes.find(n => n.id === targetId);
    const source = visibleNotes.find(n => n.id === id);
    if (!target || !source) return;
    const tagsOf = (nid: string) => visibleNotes.find(n => n.id === nid)?.tags || null;
    if (isAncestorOf(id, targetId, tagsOf)) { alert('不能把父笔记拖入它自己的子笔记（会成环）'); return; }
    updateNote(id, { folder: target.folder, tags: withParentTag(source.tags, targetId) });
    setExpandedParents(prev => new Set(prev).add(targetId));
  }

  // P0-2 模板
  const templates = useMemo(() => listNoteTemplates(), [showTplMenu]);
  function handleSaveAsTemplate() {
    if (!selectedNote) return;
    const ok = saveCustomTemplate({ id: `tpl-${Date.now()}`, title: selectedNote.title || '无标题', description: `由「${selectedNote.title || '无标题'}」另存`, folder: selectedNote.folder || '工作', category: selectedNote.category || '', contentHtml: latestContentRef.current || selectedNote.content });
    setTplStatus(ok ? '已保存为模板（本设备）' : '已存在同名模板');
    setTimeout(() => setTplStatus(null), 2500);
  }

  // P2-8 版本恢复
  const versions = useMemo(() => selectedNoteId ? listNoteVersions(selectedNoteId) : [], [selectedNoteId, showHistory]);
  function handleRestoreVersion(content: string, title: string) {
    if (!selectedNoteId) return;
    updateNote(selectedNoteId, { content, title });
    setEditingContent(content); setEditingTitle(title);
    latestContentRef.current = content; editorEditRef.current = false;
    setEditorRemountTick(t => t + 1); // 非受控编辑器需重建以载入历史内容
    setShowHistory(false);
    saveNoteSnapshot(selectedNoteId, title, content);
  }

  // P2-11 大纲
  const outline = useMemo(() => extractOutline(editingContent), [editingContent]);
  function handleOutlineJump(idx: number) {
    const heads = document.querySelectorAll('.tiptap-editor-body .tiptap h1, .tiptap-editor-body .tiptap h2, .tiptap-editor-body .tiptap h3');
    const el = heads[idx];
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setShowOutline(false);
  }

  function formatTime(iso: string) { const d = new Date(iso); const now = new Date(); const diff = now.getTime() - d.getTime(); if (diff < 60000) return '刚刚'; if (diff < 3600000) return `${Math.floor(diff / 60000)}分钟前`; if (diff < 86400000) return `${Math.floor(diff / 3600000)}小时前`; return `${d.getMonth() + 1}/${d.getDate()}`; }

  // WeChat share（企业微信群：本机 IM 推送通道，与发好友通道互补）
  async function handleShareWechat() {
    if (!selectedNote) return;
    setShareStatus('发送中...');
    try {
      const message = buildShareText(selectedNote);
      const ok = await sendWeChatMessage(message);
      setShareStatus(ok ? '✓ 发送成功' : '✗ 发送失败');
    } catch {
      setShareStatus('✗ 发送失败');
    }
    setTimeout(() => setShareStatus(null), 3000);
  }

  // 分享到微信好友/系统分享（P0 修复：原 weixin:// scheme 无效——桌面无协议 handler 被静默拦截，
  // 且微信无公开的网页直接发好友接口；navigator.share 唤起系统分享面板，移动端含微信→选好友发送）
  async function handleShareNative() {
    if (!selectedNote) return;
    if (canUseWebShare()) {
      try {
        await navigator.share(buildSharePayload(selectedNote));
        setShareStatus('✓ 已唤起分享面板');
      } catch (e) {
        const name = (e as DOMException)?.name;
        if (name === 'AbortError') { setShareStatus(null); return; } // 用户取消不算失败
        setShareStatus('✗ 分享失败，已复制内容可手动粘贴');
        copyShareFallback();
      }
    } else {
      // 环境不支持 Web Share（如桌面 Firefox）：降级邮件
      setShareStatus('当前环境不支持系统分享，已打开邮件...');
      handleShareEmail();
    }
  }

  // 邮件分享（mailto 全平台标准通道）
  function handleShareEmail() {
    if (!selectedNote) return;
    window.location.href = buildMailtoUrl(selectedNote);
    setTimeout(() => setShareStatus(null), 2000);
  }

  // 复制完整内容（桌面端发微信好友的兜底路径：复制→粘贴到微信）
  function copyShareFallback() {
    if (!selectedNote) return;
    const text = buildShareText(selectedNote, 5000);
    navigator.clipboard.writeText(text).then(() => { setShareStatus('✓ 已复制，可粘贴到微信'); setTimeout(() => setShareStatus(null), 2500); }).catch(() => {});
  }

  // ===== 左栏：分区树（P1-4 两级组织 + 子笔记缩进） =====
  const sectionFolders = useMemo(() => {
    const preset = FOLDERS.filter(f => f !== '全部');
    const extra = new Set(notes.map(n => n.folder).filter(f => !preset.includes(f)));
    const all = [...preset, ...Array.from(extra)];
    return folderFilter === '全部' ? all : all.filter(f => f === folderFilter);
  }, [notes, folderFilter]);

  function toggleFolder(f: string) {
    setExpandedFolders(prev => { const next = new Set(prev); if (next.has(f)) next.delete(f); else next.add(f); return next; });
  }
  function toggleParent(id: string) {
    setExpandedParents(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }

  function NoteRow({ note, depth = 0 }: { note: Note; depth?: number }) {
    const children = sortedNotes.filter(n => noteParentId(n.tags) === note.id);
    const hasChildren = children.length > 0;
    const expanded = expandedParents.has(note.id);
    const marks = markTagsOf(note.tags);
    const snippet = noteSearch.trim() ? matchSnippet(textIndex.get(note.id) || '', noteSearch) : null;
    return (
      <div>
        <div
          draggable={!noteSearch.trim()}
          onDragStart={e => handleNoteDragStart(e, note.id)}
          onDragOver={e => e.preventDefault()}
          onDrop={e => handleDropOnNote(e, note.id)}
          className={`px-3 py-2.5 cursor-pointer border-b border-border/50 hover:bg-muted/30 transition-colors ${selectedNoteId === note.id ? 'bg-primary/5 border-l-[3px] border-l-primary' : note.color !== '#ffffff' ? 'border-l-[3px]' : ''}`}
          onClick={() => setSelectedNoteId(note.id)}
          style={{ paddingLeft: depth > 0 ? `${12 + depth * 18}px` : undefined, borderLeftColor: selectedNoteId === note.id ? undefined : (note.color !== '#ffffff' ? note.color : undefined) }}
        >
          <div className="flex items-center gap-1.5 mb-0.5">
            {hasChildren ? (
              // 手机上可点区域不小于 44×44 像素：按钮向外扩大，占位与原来相同
              <button className={cn('text-muted-foreground flex-shrink-0', isPhone ? '-my-3 -ml-2 flex min-h-[44px] min-w-[44px] items-center justify-center' : 'p-0.5')} onClick={e => { e.stopPropagation(); toggleParent(note.id); }} title={expanded ? '折叠子笔记' : '展开子笔记'}>
                {expanded ? <ChevronDown size={isPhone ? 14 : 11} /> : <ChevronRight size={isPhone ? 14 : 11} />}
              </button>
            ) : depth > 0 ? <CornerDownRight size={11} className="text-muted-foreground flex-shrink-0" /> : null}
            <div className="w-3 h-3 rounded flex-shrink-0 border border-gray-200" style={{ backgroundColor: note.color === '#ffffff' ? '#fff' : note.color }} />
            <span className={`text-sm truncate flex-1 ${note.isPinned ? 'font-bold' : 'font-medium'}`}>{note.isPinned && <Pin size={10} className="inline mr-1 text-primary" />}{note.title || '无标题'}</span>
            {marks.length > 0 && <span className="flex-shrink-0 flex gap-0.5">{marks.map(m => <span key={m} className="w-1.5 h-1.5 rounded-full" style={{ background: m === '重要' ? '#ef4444' : m === '问题' ? '#f97316' : '#22c55e' }} title={m} />)}</span>}
          </div>
          <div className="text-xs text-muted-foreground truncate">
            {snippet ? <>{snippet.before}<mark className="bg-yellow-200 rounded px-0.5">{snippet.hit}</mark>{snippet.after}</> : (htmlToText(note.content).slice(0, 30) || '空内容')}
          </div>
          <div className={cn('flex items-center gap-2 mt-1 text-muted-foreground', isPhone ? 'text-[12px]' : 'text-[10px]')}>
            {note.category && <span className="px-1 py-0.5 bg-primary/10 text-primary rounded">{note.category}</span>}
            <span className="px-1 py-0.5 bg-muted rounded">{note.folder}</span>
            <span>{formatTime(note.updatedAt)}</span>
          </div>
        </div>
        {hasChildren && expanded && children.map(child => <NoteRow key={child.id} note={child} depth={depth + 1} />)}
      </div>
    );
  }

  function renderLeftPanel() {
    if (viewMode === 'trash') {
      return (
        <div className="w-full sm:w-[240px] border-r border-border overflow-y-auto flex-shrink-0">
          <div className={cn('px-3 text-xs font-semibold text-muted-foreground border-b border-border bg-muted/20 sticky top-0 flex items-center gap-2', isPhone ? 'min-h-[44px]' : 'py-2')}>
            <span className="flex-1">回收站（{trashNotes.length}）· 30天后自动清理</span>
            {/* 「批量操作入口改进」打开时，可以一键恢复回收站里的全部笔记 */}
            {features.master && features.on.batchEntry && trashNotes.length > 0 && (
              <button
                type="button"
                data-testid="notes-restore-all"
                onClick={() => trashNotes.forEach(note => restoreNote(note.id))}
                className="inline-flex items-center gap-1 rounded-lg border border-primary/40 bg-primary/10 text-primary px-2.5 py-1 min-h-[44px] text-xs font-semibold hover:bg-primary/20 cursor-pointer"
              >
                <RotateCcw size={12} /> 全部恢复
              </button>
            )}
          </div>
          {trashNotes.length === 0 && <div className="p-4 text-sm text-muted-foreground text-center">回收站为空</div>}
          {trashNotes.map(note => (
            <div key={note.id} className="px-3 py-2.5 border-b border-border/50 hover:bg-muted/30">
              <div className="text-sm truncate font-medium opacity-70">{note.title || '无标题'}</div>
              <div className="text-xs text-muted-foreground truncate">{htmlToText(note.content).slice(0, 26) || '空内容'}</div>
              <div className="flex items-center gap-1 mt-1.5">
                <button className={cn('flex items-center gap-1 rounded bg-primary/10 text-primary hover:bg-primary/20', isPhone ? 'min-h-[44px] px-3 text-[12px]' : 'px-2 py-1 text-[11px]')} onClick={() => handleRestoreNote(note.id)}><RotateCcw size={11} />恢复</button>
                <button className={cn('flex items-center gap-1 rounded bg-red-50 text-red-600 hover:bg-red-100', isPhone ? 'min-h-[44px] px-3 text-[12px]' : 'px-2 py-1 text-[11px]')} onClick={() => handlePurgeNote(note.id, note.title)}><Trash2 size={11} />彻底删除</button>
              </div>
            </div>
          ))}
        </div>
      );
    }
    // 正常分区树
    const topLevel = sortedNotes.filter(n => { const p = noteParentId(n.tags); return !p || !sortedNotes.some(x => x.id === p); });
    return (
      <div className="w-full sm:w-[240px] border-r border-border overflow-y-auto flex-shrink-0">
        {sectionFolders.length === 0 && topLevel.length === 0 && <div className="p-4 text-sm text-muted-foreground text-center">暂无笔记</div>}
        {sectionFolders.map(folder => {
          const folderNotes = topLevel.filter(n => n.folder === folder);
          const expanded = expandedFolders.has(folder) || folderFilter === folder;
          return (
            <div key={folder}
              onDragOver={e => e.preventDefault()}
              onDrop={e => handleDropOnFolder(e, folder)}
            >
              <div className={cn('flex items-center gap-1 px-3 text-xs font-semibold text-muted-foreground bg-muted/20 border-b border-border cursor-pointer select-none hover:bg-muted/40', isPhone && 'min-h-[44px]')} onClick={() => toggleFolder(folder)}>
                {expanded ? <ChevronDown size={isPhone ? 14 : 12} /> : <ChevronRight size={isPhone ? 14 : 12} />}
                <span className="flex-1 truncate">{folder}</span>
                <span className={cn('px-1.5 py-0.5 rounded-full bg-primary/10 text-primary', isPhone ? 'text-[12px]' : 'text-[10px]')}>{folderNotes.length}</span>
              </div>
              {expanded && (folderNotes.length === 0
                ? <div className={cn('px-3 py-1.5 text-muted-foreground/60 border-b border-border/30', isPhone ? 'min-h-[44px] text-[12px]' : 'text-[11px]')}>（空，可拖拽笔记到此分区）</div>
                : folderNotes.map(note => <NoteRow key={note.id} note={note} />))}
            </div>
          );
        })}
        {topLevel.filter(n => !sectionFolders.includes(n.folder)).length > 0 && (
          <>
            <div className={cn('px-3 text-xs font-semibold text-muted-foreground bg-muted/20 border-b border-border', isPhone ? 'min-h-[44px] flex items-center' : 'py-2')}>未分区</div>
            {topLevel.filter(n => !sectionFolders.includes(n.folder)).map(note => <NoteRow key={note.id} note={note} />)}
          </>
        )}
      </div>
    );
  }

  /** 从模板新建的菜单：电脑端在工具行里，手机端在默认收起的工具栏块里 */
  const tplMenuItems = showTplMenu && (
    <>
      <div className="fixed inset-0 z-40" onClick={() => setShowTplMenu(false)} />
      <div className="absolute right-0 top-full mt-1 bg-card border border-border rounded-lg shadow-lg py-1 z-50 min-w-[240px]">
        <div className={cn('px-3 py-1.5 text-muted-foreground border-b border-border/50', isPhone ? 'text-[12px]' : 'text-[10px]')}>质量场景模板（预置）</div>
        {templates.map(t => (
          <button type="button" key={t.id} className={cn('w-full text-left px-3 py-2 text-sm hover:bg-muted flex flex-col', isPhone && 'min-h-[44px]')} onClick={() => handleNewNote(t, isPhone)}>
            <span className="font-medium">{t.title}</span>
            <span className={cn('text-muted-foreground', isPhone ? 'text-[12px]' : 'text-[11px]')}>{t.description}</span>
          </button>
        ))}
        {selectedNote && <button type="button" className={cn('w-full text-left px-3 py-2 text-sm hover:bg-muted border-t border-border/50 text-primary', isPhone && 'min-h-[44px]')} onClick={() => { handleSaveAsTemplate(); setShowTplMenu(false); }}><Sparkles size={12} className="inline mr-1" />把当前笔记另存为模板</button>}
      </div>
    </>
  );

  /** AI 分析结果面板：电脑端显示在笔记头部下方，手机端显示在编辑器顶栏下方 */
  const aiPanel = aiResult && (
    <div data-k-chrome="AI 分析结果" className={cn('border-b border-border/40 bg-primary/5 px-4 py-3 flex-shrink-0 relative', isPhone && 'max-h-[40vh] overflow-y-auto')}>
      <button type="button" aria-label="关闭 AI 分析结果" className={cn('absolute rounded hover:bg-muted text-muted-foreground', isPhone ? 'right-1 top-1 min-h-[44px] min-w-[44px] p-2.5' : 'right-2 top-2 p-1')} onClick={() => setAiResult(null)}><X size={13} /></button>
      <div className="flex items-center gap-2 mb-2 text-xs font-semibold text-primary"><Sparkles size={13} />AI 分析结果（{aiResult.source === 'ai' ? 'AI' : '本地抽取'}）</div>
      {aiResult.summary && <p className="text-sm mb-2 leading-relaxed">{aiResult.summary}</p>}
      {aiResult.keyPoints.length > 0 && (
        <ul className="text-xs text-muted-foreground list-disc pl-5 mb-2 space-y-0.5">
          {aiResult.keyPoints.map((k, i) => <li key={i}>{k}</li>)}
        </ul>
      )}
      {aiResult.actionItems.length > 0 && (
        <div>
          <div className={cn('font-semibold text-orange-600 mb-1', isPhone ? 'text-[12px]' : 'text-[11px]')}>行动项（可一键转任务）：</div>
          <div className="flex flex-col gap-1">
            {aiResult.actionItems.map((a, i) => (
              <div key={i} className="flex items-center gap-2 text-xs bg-card border border-border/60 rounded px-2 py-1.5">
                <span className="flex-1">{a}</span>
                <button type="button" className={cn('rounded bg-primary text-primary-foreground hover:bg-primary/90 whitespace-nowrap', isPhone ? 'min-h-[44px] px-3 text-[12px]' : 'px-2 py-0.5 text-[11px]')} onClick={() => handleActionToTask(a)}>转任务</button>
              </div>
            ))}
          </div>
        </div>
      )}
      {aiResult.actionItems.length === 0 && aiResult.keyPoints.length === 0 && !aiResult.summary && <div className="text-xs text-muted-foreground">未发现行动项</div>}
    </div>
  );

  /** 笔记正文：只读预览或编辑器。hideToolbar 为 true 时不显示编辑器自带的格式工具栏（手机上默认收起，由编辑器顶栏的「格式」展开） */
  const renderEditorBody = (hideToolbar: boolean) => (showPreview ? (
    <div className="flex-1 w-full p-4 text-sm overflow-y-auto prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(editingContent) }} />
  ) : (
    <div className={`flex flex-1 flex-col min-h-0 ${foldedView ? 'note-folded-view' : ''}`}>
      <RichTextEditor
        key={`${selectedNoteId}-${editorRemountTick}`}
        initialContent={selectedNote?.content ?? ''}
        onChange={(html) => { latestContentRef.current = html; if (html !== selectedNote?.content) editorEditRef.current = true; setEditingContent(html); handleNoteSave(); }}
        onMentionsChange={handleMentionsChange}
        members={members}
        placeholder="开始书写..."
        hideToolbar={hideToolbar}
        touch={isPhone}
      />
    </div>
  ));

  return (
    <div className="flex flex-1 flex-col min-h-0">
      {/* P2-11 折叠视图样式：开启后只看标题骨架与任务清单（OneNote 容器折叠的轻量对应物） */}
      <style>{`
        .note-folded-view .tiptap p, .note-folded-view .tiptap ul:not([data-type="taskList"]), .note-folded-view .tiptap ol:not([data-type="taskList"]),
        .note-folded-view .tiptap blockquote, .note-folded-view .tiptap pre, .note-folded-view .tiptap table, .note-folded-view .tiptap img,
        .note-folded-view .tiptap hr { display: none; }
        .note-folded-view .tiptap h1, .note-folded-view .tiptap h2, .note-folded-view .tiptap h3 { margin: 0.35rem 0; }
      `}</style>
      {isPhone ? (
        <>
          {/* ===== 手机上：搜索、分类、标记、回收站、从模板新建都在默认收起的工具栏块里（页面右上角的「筛选和工具」或壳层菜单里展开）。
              文件夹切换在知识库页面顶部的下拉里（页面传入 folderFilter）；没有传入时显示在这里 ===== */}
          <PhoneTools testId="notes-tools">
            <div className="space-y-2">
              <div className="relative">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  data-search-input={isPhone || undefined}
                  className="h-[44px] w-full rounded-lg border border-border bg-card pl-9 pr-3 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                  placeholder="搜索笔记（标题+正文）..."
                  title="已优化中文分词与HTML误命中过滤"
                  value={noteSearch}
                  onChange={e => setNoteSearch(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                {!onFolderFilterChange && (
                  <select data-testid="note-folder-filter" aria-label="按文件夹筛选" className={PHONE_SELECT} value={folderFilter} onChange={e => handleFolderSelect(e.target.value)}>
                    {FOLDERS.map(f => <option key={f} value={f}>{f}</option>)}<option value="__new__">+ 新建文件夹</option>
                  </select>
                )}
                <select aria-label="按分类筛选" className={PHONE_SELECT} value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}>
                  <option value="全部分类">全部分类</option>{noteCategories.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <button type="button" aria-pressed={markOnly} className={cn(PHONE_BUTTON, markOnly && 'border-primary bg-primary/10 text-primary')} onClick={() => setMarkOnly(v => !v)} title="只看有标记（重要/问题/待办）的笔记">标记</button>
                <button type="button" aria-pressed={viewMode === 'trash'} className={cn(PHONE_BUTTON, viewMode === 'trash' && 'border-primary bg-primary/10 text-primary')} onClick={() => { setViewMode(v => v === 'trash' ? 'notes' : 'trash'); setSelectedNoteId(null); }} title="回收站（软删除，30天可恢复）">
                  <Trash2 size={14} />回收站{trashNotes.length > 0 && <span className="rounded-full bg-red-100 px-1.5 text-xs text-red-600">{trashNotes.length}</span>}
                </button>
                {viewMode === 'notes' && (
                  <div className="relative">
                    <button type="button" data-testid="new-note-from-template" className={cn(PHONE_BUTTON, 'w-full')} onClick={() => setShowTplMenu(v => !v)} title="从模板新建"><FileText size={14} /> 从模板新建</button>
                    {tplMenuItems}
                  </div>
                )}
              </div>
              {tplStatus && <span className="block text-xs text-primary">{tplStatus}</span>}
            </div>
          </PhoneTools>
          {/* 列表占满宽度（原来左边文件夹一栏占 40%） */}
          <div className="flex flex-1 min-h-0">{renderLeftPanel()}</div>
          {/* 手机上唯一的主动作：新建笔记（右下角的悬浮按钮，不滚动就能点到）。新建后直接进入编辑器 */}
          {viewMode === 'notes' && !selectedNote && (
            <KnowledgeFab label="新建笔记" icon={<StickyNote size={18} />} testId="new-note" onClick={() => handleNewNote(undefined, true)} />
          )}
        </>
      ) : (
      <>
      {/* ===== 顶部工具行（列表搜索/筛选）——电脑端一直显示 ===== */}
      <div className={`${selectedNoteId ? 'hidden sm:flex' : 'flex'} flex-wrap items-center gap-2 px-4 py-3 border-b border-border flex-shrink-0`}>
        <div className="relative flex-1 min-w-[150px] max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input className="w-full pl-8 pr-3 py-1.5 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20" placeholder="搜索笔记（标题+正文）..." title="已优化中文分词与HTML误命中过滤" value={noteSearch} onChange={e => setNoteSearch(e.target.value)} />
        </div>
        <select data-testid="note-folder-filter" aria-label="按文件夹筛选" className="border border-border rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" value={folderFilter} onChange={e => handleFolderSelect(e.target.value)}>{FOLDERS.map(f => <option key={f} value={f}>{f}</option>)}<option value="__new__">+ 新建文件夹</option></select>
        <select className="border border-border rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}><option value="全部分类">全部分类</option>{noteCategories.map(c => <option key={c} value={c}>{c}</option>)}</select>
        <button className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border ${markOnly ? 'bg-primary/10 text-primary border-primary/30' : 'text-muted-foreground border-border hover:bg-muted'}`} onClick={() => setMarkOnly(v => !v)} title="只看有标记（重要/问题/待办）的笔记">标记</button>
        <button className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border ${viewMode === 'trash' ? 'bg-primary/10 text-primary border-primary/30' : 'text-muted-foreground border-border hover:bg-muted'}`} onClick={() => { setViewMode(v => v === 'trash' ? 'notes' : 'trash'); setSelectedNoteId(null); }} title="回收站（软删除，30天可恢复）">
          <Trash2 size={13} />回收站{trashNotes.length > 0 && <span className="ml-0.5 px-1.5 rounded-full bg-red-100 text-red-600 text-[10px]">{trashNotes.length}</span>}
        </button>
        {viewMode === 'notes' && (
          <div className="relative">
            <div className="flex items-center gap-1">
              <button onClick={() => handleNewNote()} data-testid="new-note" className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90"><Plus size={14} /> 新建笔记</button>
              <button onClick={() => setShowTplMenu(v => !v)} data-testid="new-note-from-template" className="inline-flex items-center px-2 py-1.5 rounded-lg text-sm border border-border text-muted-foreground hover:bg-muted" title="从模板新建"><FileText size={14} /></button>
            </div>
            {tplMenuItems}
          </div>
        )}
        {tplStatus && <span className="text-xs text-primary">{tplStatus}</span>}
      </div>

      <div className="flex flex-1 min-h-0">
        {/* 移动端：未选笔记时显示列表全宽；选中笔记后隐藏列表由编辑器接管 */}
        <div className={selectedNoteId ? 'hidden sm:block' : 'block'}>{renderLeftPanel()}</div>

        <div className={`flex-1 flex flex-col min-w-0 ${!selectedNoteId ? 'hidden sm:flex' : 'flex'}`}>
          {viewMode === 'trash' ? (
            <div className="flex-1 flex items-center justify-center text-muted-foreground"><div className="text-center"><Trash2 size={48} className="mx-auto mb-2 opacity-30" /><p className="text-sm">回收站视图：在左侧恢复或彻底删除笔记</p><p className="text-xs mt-1 opacity-70">删除的笔记保留 30 天，超期自动清理</p></div></div>
          ) : selectedNote ? (
            <>
              {/* ===== 笔记头部：原有操作 + AI/大纲/版本 ===== */}
              <div className="flex items-center gap-2 p-3 border-b border-border flex-shrink-0 overflow-x-auto flex-nowrap md:flex-wrap md:overflow-visible [&>*]:shrink-0">
                {/* 移动端返回按钮：点击清空选中，返回笔记列表 */}
                <button className="sm:hidden p-1.5 rounded-lg hover:bg-muted text-muted-foreground flex-shrink-0" onClick={() => setSelectedNoteId(null)} title="返回笔记列表">
                  <ChevronRight size={16} className="rotate-180" />
                </button>
                <input className="flex-1 min-w-[120px] text-base font-semibold border-none outline-none bg-transparent" placeholder="笔记标题" value={editingTitle} onChange={e => { setEditingTitle(e.target.value); handleNoteSave(); }} onBlur={handleNoteSave} />
                <button className={`p-1.5 rounded-lg hover:bg-muted ${showPreview ? 'text-primary bg-primary/10' : 'text-muted-foreground'}`} onClick={() => setShowPreview(!showPreview)} title={showPreview ? '编辑模式' : '只读预览'}><Eye size={16} /></button>
                {/* P2-11 大纲导航 */}
                <div className="relative">
                  <button className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground" onClick={() => setShowOutline(v => !v)} title="大纲导航（跳转到标题）"><ListTree size={16} /></button>
                  {showOutline && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setShowOutline(false)} />
                      <div className="absolute right-0 top-full mt-1 bg-card border border-border rounded-lg shadow-lg py-1 z-50 min-w-[220px] max-h-[300px] overflow-y-auto">
                        {outline.length === 0 ? <div className="px-3 py-2 text-xs text-muted-foreground">无标题结构（用标题1-3组织长文后可跳转）</div> : outline.map((h, i) => (
                          <button key={i} className="w-full text-left px-3 py-1.5 text-xs hover:bg-muted" style={{ paddingLeft: `${12 + (h.level - 1) * 14}px` }} onClick={() => handleOutlineJump(i)}>
                            <span className="text-muted-foreground mr-1">H{h.level}</span>{h.text.slice(0, 24)}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                 </div>
                <button className={`p-1.5 rounded-lg hover:bg-muted ${foldedView ? 'text-primary bg-primary/10' : 'text-muted-foreground'}`} onClick={() => setFoldedView(v => !v)} title={foldedView ? '展开全文' : '折叠视图（仅看标题骨架+待办清单）'}><ChevronDown size={16} /></button>
                {/* P2-8 版本历史 */}
                <div className="relative">
                  <button className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground" onClick={() => setShowHistory(v => !v)} title="版本历史（本设备快照）"><History size={16} /></button>
                  {showHistory && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setShowHistory(false)} />
                      <div className="absolute right-0 top-full mt-1 bg-card border border-border rounded-lg shadow-lg py-1 z-50 min-w-[260px] max-h-[300px] overflow-y-auto">
                        {versions.length === 0 ? <div className="px-3 py-2 text-xs text-muted-foreground">暂无历史快照（编辑5分钟后自动快照）</div> : versions.map((v, i) => (
                          <div key={v.ts} className="flex items-center gap-2 px-3 py-2 border-b border-border/30 last:border-0">
                            <div className="flex-1 min-w-0">
                              <div className="text-xs font-medium truncate">{v.title || '无标题'}</div>
                              <div className="text-[10px] text-muted-foreground">{new Date(v.ts).toLocaleString('zh-CN')} {i === 0 && '· 当前'}</div>
                            </div>
                            {i > 0 && <button className="px-2 py-1 text-[11px] rounded bg-primary/10 text-primary hover:bg-primary/20" onClick={() => handleRestoreVersion(v.content, v.title)}>恢复</button>}
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
                {/* P0-3 AI 三件套 */}
                <button className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium bg-primary/10 text-primary hover:bg-primary/20" onClick={() => handleAiRun('full')} disabled={aiLoading} title="AI 摘要 / 要点 / 行动项">{aiLoading ? '分析中...' : <><Sparkles size={13} />AI 分析</>}</button>
                <button className="p-1.5 rounded-lg hover:bg-muted" onClick={() => setOverlayOpen(true)} title="展开到浮动窗口"><Maximize2 size={16} /></button>
                <button className="p-1.5 rounded-lg hover:bg-muted" onClick={() => togglePin(selectedNote.id, selectedNote.isPinned)}>{selectedNote.isPinned ? <PinOff size={16} className="text-primary" /> : <Pin size={16} className="text-muted-foreground" />}</button>
                <div className="relative group">
                  <button className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground" title="分享"><Share2 size={16} /></button>
                  <div className="absolute right-0 top-full mt-1 bg-card border border-border rounded-lg shadow-lg py-1 z-50 hidden group-hover:block min-w-[190px]">
                    <button type="button" className="w-full text-left px-3 py-2 text-sm hover:bg-muted flex items-center gap-2" onClick={handleShareNative}><Share2 size={13} /> 分享到微信好友/系统</button>
                    <button type="button" className="w-full text-left px-3 py-2 text-sm hover:bg-muted flex items-center gap-2" onClick={handleShareEmail}><Mail size={13} /> 通过邮件分享</button>
                    <button type="button" className="w-full text-left px-3 py-2 text-sm hover:bg-muted flex items-center gap-2" onClick={handleShareWechat}><Share2 size={13} /> 分享到企业微信群</button>
                    <button type="button" className="w-full text-left px-3 py-2 text-sm hover:bg-muted flex items-center gap-2" onClick={copyShareFallback}><Tag size={13} /> 复制内容（发微信兜底）</button>
                  </div>
                </div>
                {shareStatus && <span className="text-xs text-muted-foreground">{shareStatus}</span>}
                <button className="p-1.5 rounded-lg hover:bg-red-50 text-red-400 hover:text-red-600" onClick={() => handleDeleteNote(selectedNote.id, selectedNote.title)} title="移入回收站"><Trash2 size={16} /></button>
              </div>

              {/* P1-5 标记摘要条（有标记时显示） */}
              {(() => {
                const marks = markTagsOf(selectedNote.tags);
                if (marks.length === 0) return null;
                return (
                  <div className="hidden md:flex items-center gap-2 px-3 py-1.5 border-b border-border/40 bg-muted/20 text-[11px] text-muted-foreground flex-shrink-0">
                    <span>本笔记标记：</span>
                    {marks.map(m => <span key={m} className="px-1.5 py-0.5 rounded" style={{ background: m === '重要' ? '#fee2e2' : m === '问题' ? '#ffedd5' : '#d1fae5' }}>{m}</span>)}
                    <span className="ml-auto opacity-70">用工具栏「重要/问题/待办」标记，自动同步筛选</span>
                  </div>
                );
              })()}

              {/* P0-3 AI 结果面板：电脑端和手机端共用 */}
              {aiPanel}

              <div className="flex items-center gap-1.5 px-3 py-2 border-b border-border/50 flex-shrink-0 overflow-x-auto flex-nowrap md:flex-wrap md:overflow-visible [&>*]:shrink-0">
                <Palette size={13} className="text-muted-foreground" />{NOTE_COLORS.map(c => <button key={c} aria-label={`笔记颜色 ${c}`} className={cn('w-5 h-5 shrink-0 rounded-full border-2 transition-transform hover:scale-110', editingColor === c ? 'border-primary ring-2 ring-primary/30 scale-110' : 'border-gray-300')} style={{ backgroundColor: c }} onClick={() => { setEditingColor(c); updateNote(selectedNote.id, { color: c }); }} />)}<span className="mx-1 text-border">|</span>
                <Tag size={12} className="text-muted-foreground flex-shrink-0" /><input className="text-xs border border-border rounded px-1.5 py-0.5 w-20 focus:outline-none focus:ring-1 focus:ring-primary/20" placeholder="分类" value={editingCategory} onChange={e => { setEditingCategory(e.target.value); handleNoteSave(); }} onBlur={handleNoteSave} />
              </div>
              {/* 正文：只读预览或编辑器 */}
              {renderEditorBody(false)}
            </>
          ) : (
            /* 移动端空状态：当列表为空时在右侧区域提示；列表有内容但未选中时在桌面端显示空状态 */
            <div className="flex-1 flex items-center justify-center text-muted-foreground">
              <div className="text-center">
                <StickyNote size={48} className="mx-auto mb-2 opacity-30" />
                <p className="text-sm">选择或新建一条笔记</p>
              </div>
            </div>
          )}
        </div>
      </div>
      </>
      )}

      {/* ===== 手机上的笔记编辑器：占满整个屏幕，只留一条顶栏（返回、标题、格式、更多）。
          从「更多」里打开浮动窗口时，全屏编辑器先让位（浮动窗口盖在列表上，与电脑端相同），关闭浮动窗口后回来 ===== */}
      {isPhone && selectedNote && !overlayOpen && (
        <NotesPhoneEditor
          title={editingTitle}
          onTitleChange={t => { setEditingTitle(t); handleNoteSave(); }}
          onBack={() => setSelectedNoteId(null)}
          renderBody={renderEditorBody}
          showPreview={showPreview}
          onTogglePreview={() => setShowPreview(v => !v)}
          folded={foldedView}
          onToggleFolded={() => setFoldedView(v => !v)}
          outline={outline}
          onOutlineJump={handleOutlineJump}
          versions={versions}
          onRestoreVersion={handleRestoreVersion}
          aiLoading={aiLoading}
          onAiRun={() => handleAiRun('full')}
          aiPanel={aiPanel}
          isPinned={!!selectedNote.isPinned}
          onTogglePin={() => togglePin(selectedNote.id, selectedNote.isPinned)}
          onSaveAsTemplate={handleSaveAsTemplate}
          onShareNative={handleShareNative}
          onShareEmail={handleShareEmail}
          onShareWechat={handleShareWechat}
          onCopyShare={copyShareFallback}
          shareStatus={shareStatus}
          onOpenOverlay={() => setOverlayOpen(true)}
          onDelete={() => handleDeleteNote(selectedNote.id, selectedNote.title)}
          color={editingColor}
          onColorChange={c => { setEditingColor(c); updateNote(selectedNote.id, { color: c }); }}
          category={editingCategory}
          onCategoryChange={c => { setEditingCategory(c); handleNoteSave(); }}
        />
      )}

      {/* 浮动/全屏笔记覆盖层 */}
      {selectedNote && (
        <NoteOverlay
          open={overlayOpen}
          onClose={() => setOverlayOpen(false)}
          title={editingTitle}
          onTitleChange={(t) => { setEditingTitle(t); handleNoteSave(); }}
          accentColor={editingColor !== '#ffffff' ? editingColor : undefined}
          toolbarExtras={
            <>
              <button className={cn('inline-flex items-center justify-center rounded hover:bg-muted', showPreview ? 'text-primary bg-primary/10' : 'text-muted-foreground', isPhone ? 'min-h-[44px] min-w-[44px]' : 'p-1')} onClick={() => setShowPreview(!showPreview)} title={showPreview ? '编辑模式' : '只读预览'}><Eye size={14} /></button>
              <button className={cn('inline-flex items-center justify-center rounded-lg hover:bg-muted', isPhone && 'min-h-[44px] min-w-[44px]', !isPhone && 'p-1')} onClick={() => togglePin(selectedNote.id, selectedNote.isPinned)}>{selectedNote.isPinned ? <PinOff size={14} className="text-primary" /> : <Pin size={14} className="text-muted-foreground" />}</button>
            </>
          }
        >
          <div className="flex flex-col h-full">
            <div className={cn('flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-border/50 flex-shrink-0', isPhone && 'min-h-[44px]')}>
              <Palette size={13} className="text-muted-foreground" />{NOTE_COLORS.map(c => <button key={c} aria-label={`笔记颜色 ${c}`} className={cn(isPhone ? 'w-9 h-9' : 'w-5 h-5', 'rounded-full border-2 transition-transform hover:scale-110', editingColor === c ? 'border-primary ring-2 ring-primary/30 scale-110' : 'border-gray-300')} style={{ backgroundColor: c }} onClick={() => { setEditingColor(c); updateNote(selectedNote.id, { color: c }); }} />)}<span className="mx-1 text-border">|</span>
              <Tag size={12} className="text-muted-foreground flex-shrink-0" /><input className={cn('text-xs border border-border rounded px-1.5 py-0.5 w-20 focus:outline-none focus:ring-1 focus:ring-primary/20', isPhone && 'min-h-[44px] w-28')} placeholder="分类" value={editingCategory} onChange={e => { setEditingCategory(e.target.value); handleNoteSave(); }} onBlur={handleNoteSave} />
            </div>
            {showPreview ? (
              <div className="flex-1 w-full p-4 text-sm overflow-y-auto prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(editingContent) }} />
            ) : (
              <RichTextEditor
                key={`overlay-${selectedNoteId}-${editorRemountTick}`}
                initialContent={selectedNote?.content ?? ''}
                onChange={(html) => { latestContentRef.current = html; if (html !== selectedNote?.content) editorEditRef.current = true; setEditingContent(html); handleNoteSave(); }}
                onMentionsChange={handleMentionsChange}
                members={members}
                placeholder="开始书写..."
              />
            )}
          </div>
        </NoteOverlay>
      )}
    </div>
  );
}
