/**
 * 导出施耐德风汇报：生成独立的网页文件。
 * - 指标、图表、标题都写进文件；文字里的特殊字符会被转义
 * - 图形内容按白名单整理：只保留图表用到的元素和属性，脚本、事件属性、样式、链接、内嵌网页等都带不进文件
 * - 没有指标和图表时也能生成一份只有标题的文件
 */
import { describe, it, expect } from 'vitest';
import { buildSe27ReportHtml, se27ReportFilename } from './se27ReportExport';

/** 取出文件中第一张图形的内容（从 <svg 到 </svg>），断言只看这部分 */
function firstSvg(html: string): string {
  const match = /<h2>[^<]*<\/h2>(<svg[\s\S]*?<\/svg>)/.exec(html);
  return match ? match[1] : '';
}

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
    const svg = firstSvg(html);
    expect(svg).toMatch(/^<svg[^>]*width="600"/);
    expect(svg).toContain('viewBox="0 0 600 200"');
    expect(svg).toContain('<rect x="0" y="0" width="10" height="10" fill="#008029"/>');
    expect(html).not.toContain('<本周>');
  });

  it('较宽图表的标记被保留，导出文件据此让图表撑满卡片', () => {
    const html = buildSe27ReportHtml({ title: '报告', date: '2026-12-12', kpis: [], charts: [{ title: '趋势', svg: '<svg width="720" height="260" viewBox="0 0 474 260" data-size="wide"><path d="M0 0" /></svg>' }] });
    expect(firstSvg(html)).toMatch(/^<svg[^>]*data-size="wide"/);
  });

  it('图例（图表旁边的文字说明）显示在图表下方', () => {
    const html = buildSe27ReportHtml({ title: '报告', date: '2026-12-12', kpis: [], charts: [{ title: '目标状态分布', svg: '<svg><circle r="5" /></svg>', notes: ['进行中 87', '已完成 7'] }] });
    expect(html).toContain('<p class="note"><span>进行中 87</span><span>已完成 7</span></p>');
  });

  it('图形里夹带的脚本和事件属性不会被带进文件；不是矢量图形的内容被忽略', () => {
    const html = buildSe27ReportHtml({
      title: '报告', date: '2026-12-12', kpis: [],
      charts: [
        { title: '图一', svg: '<svg onload="alert(1)"><script>alert(2)</script><circle r="5" onclick="alert(3)" /></svg>' },
        { title: '图二', svg: '<img src=x onerror="alert(4)">' },
      ],
    });
    expect(html).toMatch(/<h2>图一<\/h2><svg[^>]*><circle r="5"\/><\/svg>/);
    expect(html).not.toContain('alert(');
    expect(html).not.toContain('<h2>图二</h2>');
  });

  it('内嵌网页、脚本链接、等号两侧有空格的事件属性、行内样式、大写的事件属性、动画和引用等各种写法也都会被清理', () => {
    // 页面上的图形会声明 xlink 命名空间，这里照样写上
    const svg = '<svg xmlns:xlink="http://www.w3.org/1999/xlink"><foreignObject><body onload="alert(1)"></body></foreignObject><a xlink:href="javascript:alert(2)"><rect fill="blue" /></a>'
      + '<rect style="fill:url(javascript:alert(4))" fill="red" onclick = "alert(3)" />'
      + '<circle style="fill:url(javascript:alert(4))" r="5" ONMOUSEOVER=\'alert(5)\' />'
      + '<image href="javascript:alert(6)" /><set attributeName="href" to="javascript:alert(7)" /><animate onbegin="alert(8)" />'
      + '<use href="data:text/html;base64,PHNjcmlwdD5hbGVydCg5KTwvc2NyaXB0Pg==" /><text font-size="12" onmouseover="alert(10)">正常文字</text>'
      + '<linearGradient id="g"><stop offset="5%" stop-color="#008029" stop-opacity="0.3" /></linearGradient><path d="M0 0 L10 10" fill="url(#g)" /></svg>';
    const html = buildSe27ReportHtml({ title: '报告', date: '2026-12-12', kpis: [], charts: [{ title: '图', svg }] });
    const cleaned = firstSvg(html);
    // 导出的网页本身有 <body> 标签是正常的；图形里没有带入内嵌网页和带事件属性的正文
    expect(html.match(/<body/g)).toHaveLength(1);
    expect(cleaned).not.toContain('alert(');
    expect(cleaned).not.toContain('javascript:');
    expect(cleaned).not.toMatch(/<(foreignObject|a|image|set|animate|use|script|body)[\s>]/i);
    expect(cleaned).not.toMatch(/\son[a-z-]+\s*=/i);
    expect(cleaned).not.toContain('style=');
    // 正常的图形、渐变和文字保留，事件属性被去掉
    expect(cleaned).toContain('<rect fill="red"/>');
    expect(cleaned).toContain('<circle r="5"/>');
    expect(cleaned).toContain('<text font-size="12">正常文字</text>');
    expect(cleaned).toContain('<stop offset="5%" stop-color="#008029" stop-opacity="0.3"/>');
    expect(cleaned).toContain('fill="url(#g)"');
  });

  it('属性值没有引号、或属性值里夹带脚本这类不规范的内容：要么整张不导出，要么导出的图形里不带任何可执行内容', () => {
    const html = buildSe27ReportHtml({ title: '报告', date: '2026-12-12', kpis: [], charts: [
      { title: '坏图一', svg: '<svg><use href="data:text/html,<script>alert(9)</script>" /><circle r="5" /></svg>' },
      { title: '坏图二', svg: '<svg><circle r="5" onclick = alert(3) /></svg>' },
    ] });
    expect(html).not.toContain('alert(');
    expect(html).not.toContain('<script');
    expect(html).not.toMatch(/<use|<foreignObject/);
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
