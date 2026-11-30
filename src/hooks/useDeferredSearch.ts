import { useState, useDeferredValue, useMemo } from 'react';

/**
 * useDeferredSearch — 延迟搜索 hook
 *
 * 输入即时响应，搜索结果延迟渲染。
 * 适用于大数据量列表的搜索/筛选场景。
 *
 * @param items 待筛选的数据列表
 * @param query 当前搜索关键词
 * @param filterFn 筛选函数，返回 true 表示保留该条目
 * @returns filteredItems 延迟筛选后的结果; isStale 当前 query 是否与 deferred query 不同
 */
export function useDeferredSearch<T>(
  items: T[],
  query: string,
  filterFn: (item: T, query: string) => boolean,
): { filteredItems: T[]; isStale: boolean } {
  const deferredQuery = useDeferredValue(query);
  const filteredItems = useMemo(
    () => items.filter(item => filterFn(item, deferredQuery)),
    [items, deferredQuery, filterFn],
  );
  const isStale = query !== deferredQuery;
  return { filteredItems, isStale };
}
