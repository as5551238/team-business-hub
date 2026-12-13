/**
 * 导出施耐德风汇报：生成独立的网页文件。
 * - 指标、图表、标题都写进文件；文字里的特殊字符会被转义
 * - 图形里夹带的脚本和事件属性不会被带进文件
 * - 没有指标和图表时也能生成一份只有标题的文件
 */
import { describe, it, expect } from 'vitest';
import { buildSe27ReportHtml, se27ReportFilename } from './se27ReportExport';

describe('导出施耐德风汇报', () => {
  it('把指标和图表写进文件，并转义文字里的特殊字符', () => {
    const html = buildSe27ReportHtml({
      title: '团队业务报告 <本周>',
      date: '2026-12-12',
      kpis: [{ label: '目标总数', value: 12, sub: '8 进行中' }, { label: '任务完成率', value: '48%' }],
      charts: [{ title: '周任务趋势', svg: '<svg width="600" height="200" viewBox="0 0 600 200"><rect x="0" y="0" width="10" height="10" fill="#008029" /></svg>' }],
    });
    expect(html).toContain('<title>团队业务报告 &lt;本周&gt;</title>');
    expect(html).toContain('导出日期 2026-12-12');
    expect(html).toContain('<small>目标总数</small><b>12</b><span>8 进行中</span>');
    expect(html).toContain('<b>48%</b>');
    expect(html).toContain('<h2>周任务趋势</h2><svg width="600"');
    expect(html).not.toContain('<本周>');
  });

  it('图形里夹带的脚本和事件属性不会被带进文件；不是矢量图形的内容被忽略', () => {
    const html = buildSe27ReportHtml({
      title: '报告', date: '2026-12-12', kpis: [],
      charts: [
        { title: '图一', svg: '<svg onload="alert(1)"><script>alert(2)</script><circle r="5" onclick="alert(3)" /></svg>' },
        { title: '图二', svg: '<img src=x onerror="alert(4)">' },
      ],
    });
    expect(html).toContain('<h2>图一</h2><svg><circle r="5" /></svg>');
    expect(html).not.toContain('alert(');
    expect(html).not.toContain('<h2>图二</h2><img');
    expect(html).not.toContain('onerror');
  });

  it('属性值没有引号、等号两侧有空格、内嵌网页、行内样式、大写的事件属性等各种写法也都会被清理', () => {
    const html = buildSe27ReportHtml({
      title: '报告', date: '2026-12-12', kpis: [],
      charts: [{ title: '图', svg: '<svg><foreignObject><body onload=alert(1)></body></foreignObject><a xlink:href="javascript:alert(2)"><rect fill="red" onclick = alert(3) /></a><circle style="fill:url(javascript:alert(4))" r="5" ONMOUSEOVER=\'alert(5)\' /><image href=javascript:alert(6) /></svg>' }],
    });
    expect(html).not.toContain('alert(');
    // 导出的网页本身有 <body> 标签是正常的；这里确认图形里没有带入内嵌网页和带事件属性的正文
    expect(html).not.toContain('<foreignObject');
    expect(html).not.toContain('<body onload');
    expect(html.match(/<body/g)).toHaveLength(1);
    expect(html).not.toMatch(/\son[a-z-]+\s*=/i);
    expect(html).not.toContain('style=');
    expect(html).not.toContain('javascript:');
    // 正常的图形元素保留
    expect(html).toContain('<rect fill="red"');
  });

  it('没有任何内容时也能生成只有标题和日期的完整网页', () => {
    const html = buildSe27ReportHtml({ title: '空报告', date: '2026-12-12', kpis: [], charts: [] });
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html.trim().endsWith('</html>')).toBe(true);
    expect(html).toContain('导出日期 2026-12-12');
  });

  it('文件名带有导出日期', () => {
    expect(se27ReportFilename('2026-12-12')).toBe('TBH报告-2026-12-12.html');
  });
});
