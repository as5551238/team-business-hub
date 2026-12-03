import { describe, it, expect } from 'vitest';
import { isH5Mode, stripHtml } from './h5Mode';

// 真实 UA 样本
const UA_WECHAT = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.40(0x18002830) NetType/WIFI Language/zh_CN';
const UA_FEISHU = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Lark/7.10.0 LarkLocale/zh_CN';
const UA_HARMONY_HUAWEI_BROWSER = 'Mozilla/5.0 (Linux; Android 10; HarmonyOS; ELS-AN00; HMSCore 6.11.0.302) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/99.0.4844.88 HuaweiBrowser/13.0.5.310 Mobile Safari/537.36';
const UA_HARMONY_WEBVIEW = 'Mozilla/5.0 (Linux; Android 10; HarmonyOS; NOH-AN00; HMSCore 6.12.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/99.0.4844.88 HuaweiBrowser/13.0.5.310 Mobile Safari/537.36 ArkWeb/4.1.6.1';
const UA_IOS_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const UA_ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
const UA_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

describe('isH5Mode', () => {
  it('微信内嵌 → H5', () => {
    expect(isH5Mode(UA_WECHAT, '')).toBe(true);
  });

  it('飞书内嵌 → H5', () => {
    expect(isH5Mode(UA_FEISHU, '')).toBe(true);
  });

  it('显式 ?h5=1 → H5', () => {
    expect(isH5Mode(UA_IOS_SAFARI, '?h5=1')).toBe(true);
  });

  it('h5=0 或其他参数 → 非 H5', () => {
    expect(isH5Mode(UA_IOS_SAFARI, '?h5=0')).toBe(false);
    expect(isH5Mode(UA_IOS_SAFARI, '?foo=1')).toBe(false);
  });

  it('华为浏览器（HarmonyOS 独立浏览器）→ 主布局，不再误判为 H5', () => {
    expect(isH5Mode(UA_HARMONY_HUAWEI_BROWSER, '')).toBe(false);
  });

  it('HarmonyOS WebView（含 ArkWeb 标识）→ 主布局', () => {
    // 独立浏览器与 WebView 无法仅凭 UA 可靠区分，统一走主布局；
    // 需要简化布局时可通过 ?h5=1 显式指定
    expect(isH5Mode(UA_HARMONY_WEBVIEW, '')).toBe(false);
  });

  it('iOS Safari → 主布局', () => {
    expect(isH5Mode(UA_IOS_SAFARI, '')).toBe(false);
  });

  it('Android Chrome → 主布局', () => {
    expect(isH5Mode(UA_ANDROID_CHROME, '')).toBe(false);
  });

  it('桌面浏览器 → 主布局', () => {
    expect(isH5Mode(UA_DESKTOP, '')).toBe(false);
  });

  it('UA 大小写不敏感', () => {
    expect(isH5Mode('...MicroMessenger/8.0...', '')).toBe(true);
    expect(isH5Mode('...MICROMESSENGER...', '')).toBe(true);
  });

  it('非法 search 字符串不抛错', () => {
    expect(() => isH5Mode(UA_IOS_SAFARI, '?%zz=1')).not.toThrow();
  });
});

describe('stripHtml', () => {
  it('去除段落标签并保留文字', () => {
    expect(stripHtml('<p>中国区WP解读</p><p>更早感知</p>')).toBe('中国区WP解读 更早感知');
  });

  it('去除行内标签（span/strong/mark）', () => {
    expect(stripHtml('<p><span data-note-mark="重要">CI 项目总结</span></p>')).toBe('CI 项目总结');
  });

  it('块级标签之间插入空格，避免文字粘连', () => {
    expect(stripHtml('<h1>标题</h1><h3>小节</h3>')).toBe('标题 小节');
  });

  it('<br> 转为空格', () => {
    expect(stripHtml('第一行<br>第二行<br/>第三行')).toBe('第一行 第二行 第三行');
  });

  it('解码常见 HTML 实体', () => {
    // &nbsp; 解码为空格后与其他空白一并压缩为单空格
    expect(stripHtml('A &amp; B &lt; C &gt; D &quot;E&quot; &nbsp;F')).toBe('A & B < C > D "E" F');
  });

  it('解码数字实体', () => {
    expect(stripHtml('&#20013;&#25991;')).toBe('中文');
  });

  it('压缩多余空白', () => {
    expect(stripHtml('  a   b  \n  c  ')).toBe('a b c');
  });

  it('超长文本按 maxLen 截断并加省略号', () => {
    const long = 'x'.repeat(200);
    const out = stripHtml(long, 80);
    expect(out.length).toBe(81);
    expect(out.endsWith('…')).toBe(true);
  });

  it('空输入返回空串', () => {
    expect(stripHtml('')).toBe('');
  });

  it('纯文本原样返回', () => {
    expect(stripHtml('没有标签的文本')).toBe('没有标签的文本');
  });

  it('真实笔记内容：输出不含任何尖括号标签', () => {
    const real = '<p><span data-note-mark="重要">CI 项目总结</span></p><p>哪些项目完成？预计完成？转出到明年？ - 状态需要更新</p>';
    const out = stripHtml(real);
    expect(out).not.toMatch(/<[^>]+>/);
    expect(out).toContain('CI 项目总结');
  });
});
