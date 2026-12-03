import { describe, it, expect } from 'vitest';
import { htmlToShareText, buildShareText, buildMailtoUrl, canUseWebShare, buildSharePayload } from './noteShare';
import type { Note } from '@/types';

const mkNote = (title: string, content: string): Pick<Note, 'title' | 'content'> => ({ title, content } as Pick<Note, 'title' | 'content'>);

describe('htmlToShareText', () => {
  it('剥离HTML标签并保留换行与实体', () => {
    expect(htmlToShareText('<h1>标题</h1><p>第一段<br/>换行</p><p>第二段</p>')).toBe('标题\n第一段\n换行\n第二段');
  });
  it('解码常见HTML实体', () => {
    expect(htmlToShareText('a&nbsp;&amp;&nbsp;b')).toBe('a & b');
    expect(htmlToShareText('&lt;x&gt;&quot;y&quot;')).toBe('<x>"y"');
  });
  it('压缩3连以上换行为2，且trim首尾', () => {
    expect(htmlToShareText('<p>a</p><p></p><p></p><p>b</p>')).toBe('a\n\nb');
  });
  it('空内容返回空串（不抛错）', () => {
    expect(htmlToShareText('')).toBe('');
    expect(htmlToShareText(undefined as unknown as string)).toBe('');
  });
});

describe('buildShareText', () => {
  it('组装标题+正文+署名', () => {
    const text = buildShareText(mkNote('会议纪要', '<p>内容A</p>'));
    expect(text).toContain('📝 会议纪要');
    expect(text).toContain('内容A');
    expect(text).toContain('——来自团队业务中台·笔记');
  });
  it('超长正文截断到500字并加省略号', () => {
    const long = 'x'.repeat(600);
    const text = buildShareText(mkNote('t', `<p>${long}</p>`));
    expect(text).toContain('x'.repeat(500));
    expect(text).toContain('...');
    expect(text.length).toBeLessThan(600);
  });
});

describe('buildMailtoUrl', () => {
  it('生成合法mailto URL，主题与正文均已编码', () => {
    const url = buildMailtoUrl(mkNote('质量会议 12/02', '<p>内容 & 细节</p>'));
    expect(url.startsWith('mailto:?subject=')).toBe(true);
    expect(url).toContain('&body=');
    // 解码可还原中文与特殊字符
    const params = new URLSearchParams(url.split('?')[1]);
    expect(decodeURIComponent(params.get('subject') || '')).toBe('📝 质量会议 12/02 — 团队业务中台·笔记');
    expect(decodeURIComponent(params.get('body') || '')).toContain('内容 & 细节');
  });
  it('mailto正文上限2000字（比分享面板500更宽）', () => {
    const long = 'y'.repeat(3000);
    const url = buildMailtoUrl(mkNote('t', `<p>${long}</p>`));
    const body = decodeURIComponent(url.split('body=')[1]);
    expect(body).toContain('y'.repeat(2000));
    expect(body).not.toContain('y'.repeat(2001));
  });
});

describe('canUseWebShare / buildSharePayload', () => {
  it('jsdom环境无navigator.share时返回false（降级链判定依据）', () => {
    expect(canUseWebShare()).toBe(false);
  });
  it('payload含标题与500字内文本', () => {
    const p = buildSharePayload(mkNote('标题A', `<p>${'z'.repeat(700)}</p>`));
    expect(p.title).toBe('📝 标题A');
    expect(p.text).toContain('——来自团队业务中台·笔记');
    expect(p.text.length).toBeLessThan(560);
  });
});
