/**
 * useShareTarget — Web Share Target 接收分享内容 → 存为笔记（P2-9）
 *
 * Manifest 配置（vite.config.ts，2026-11 改 GET 方案）:
 * share_target: { action: "./", method: "GET", params: { title: "title", text: "text", url: "url" } }
 * GET 方案原因：GitHub Pages 静态托管不支持 POST share target 表单提交。
 *
 * 行为：其他 App 分享文本/链接到 TBH → 自动创建一条笔记（含来源标题与链接），
 * 并清理 URL 参数避免重复创建。
 */
import { useEffect } from 'react';
import { useStore } from '@/store/useStore';
import { NOTE_COLORS } from '@/pages/admin/constants';

export function useShareTarget() {
  const { state, dispatch } = useStore();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sharedTitle = params.get('title');
    const sharedText = params.get('text');
    const sharedUrl = params.get('url');

    if (!sharedTitle && !sharedText && !sharedUrl) return;

    // 组装笔记正文（纯文本段落；编辑器打开后可直接续写）
    const lines: string[] = [];
    if (sharedText) lines.push(sharedText);
    if (sharedUrl) lines.push(`来源链接：${sharedUrl}`);
    const title = (sharedTitle || sharedText?.slice(0, 40) || '分享的内容').trim();
    const content = lines.map(l => `<p>${l.replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] || c))}</p>`).join('');

    const memberId = state.currentUser?.id || '';
    dispatch({
      type: 'ADD_NOTE',
      payload: {
        title,
        content,
        folder: '工作',
        color: NOTE_COLORS[0],
        isPinned: false,
        category: '分享快捕',
        tags: [],
        linkedItemId: null,
        linkedItemType: null,
        createdBy: memberId,
        updatedBy: memberId,
      },
    });

    // 清理 URL 参数，防止刷新重复创建
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('title');
    cleanUrl.searchParams.delete('text');
    cleanUrl.searchParams.delete('url');
    window.history.replaceState({}, '', cleanUrl.toString());
  }, [dispatch, state.currentUser?.id]);
}
