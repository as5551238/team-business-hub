/**
 * 工作台合并后的页签规则
 * - 开关打开：页签列表里没有「后续计划」「其他」；请求打开这两个页签时改为显示「我的今日」
 * - 开关关闭：与原来一致
 */
import { describe, it, expect } from 'vitest';
import { MERGED_DASHBOARD_TABS, mergeDashboardTab, withoutMergedTabs } from './mergedTabs';

type Tab = 'conversational' | 'myToday' | 'business' | 'riskAI' | 'plans' | 'gantt' | 'other' | 'team';
const ALL: Tab[] = ['conversational', 'myToday', 'business', 'riskAI', 'plans', 'gantt', 'other', 'team'];

describe('页签列表', () => {
  it('开关打开：去掉「后续计划」和「其他」，其余页签的顺序不变', () => {
    expect(withoutMergedTabs(ALL, true)).toEqual(['conversational', 'myToday', 'business', 'riskAI', 'gantt', 'team']);
  });

  it('开关关闭：与传入的列表完全相同', () => {
    expect(withoutMergedTabs(ALL, false)).toEqual(ALL);
    expect(withoutMergedTabs(['riskAI', 'plans', 'gantt', 'other'], false)).toEqual(['riskAI', 'plans', 'gantt', 'other']);
  });

  it('列表里没有这两个页签时不受影响；空列表返回空列表', () => {
    expect(withoutMergedTabs<Tab>(['gantt', 'team'], true)).toEqual(['gantt', 'team']);
    expect(withoutMergedTabs<Tab>([], true)).toEqual([]);
  });

  it('标签栏用的「名称 + 图标」列表同样去掉这两个页签，其余的不变', () => {
    const items = [
      { key: 'conversational', label: 'AI对话' }, { key: 'plans', label: '后续计划' }, { key: 'gantt', label: '甘特图' }, { key: 'other', label: '其他' },
    ];
    expect(withoutMergedTabs(items, true)).toEqual([{ key: 'conversational', label: 'AI对话' }, { key: 'gantt', label: '甘特图' }]);
    expect(withoutMergedTabs(items, false)).toBe(items);
  });

  it('不改动传入的列表', () => {
    const source: Tab[] = ['plans', 'gantt'];
    withoutMergedTabs(source, true);
    expect(source).toEqual(['plans', 'gantt']);
  });
});

describe('请求显示的页签', () => {
  it('开关打开：请求打开「后续计划」或「其他」时，改为显示「我的今日」', () => {
    for (const tab of MERGED_DASHBOARD_TABS) {
      expect(mergeDashboardTab(tab as Tab, true)).toBe('myToday');
    }
  });

  it('开关打开：其余页签保持不变', () => {
    const kept: Tab[] = ['conversational', 'myToday', 'business', 'riskAI', 'gantt', 'team'];
    for (const tab of kept) expect(mergeDashboardTab(tab, true)).toBe(tab);
  });

  it('开关关闭：所有页签都保持不变', () => {
    for (const tab of ALL) expect(mergeDashboardTab(tab, false)).toBe(tab);
  });
});
