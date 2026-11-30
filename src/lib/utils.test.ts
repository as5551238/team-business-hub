import { describe, it, expect } from 'vitest';
import { cn } from './utils';

describe('cn', () => {
  it('合并多个字符串类名', () => {
    expect(cn('foo', 'bar')).toBe('foo bar');
  });

  it('过滤掉假值', () => {
    expect(cn('foo', false, null, undefined, 0, '', 'bar')).toBe('foo bar');
  });

  it('条件类名（对象语法）', () => {
    expect(cn('base', { active: true, hidden: false })).toBe('base active');
  });

  it('条件类名（数组语法）', () => {
    expect(cn('base', ['a', { b: true, c: false }])).toBe('base a b');
  });

  it('无参数返回空字符串', () => {
    expect(cn()).toBe('');
  });

  it('仅假值返回空字符串', () => {
    expect(cn(false, null, undefined, '')).toBe('');
  });

  it('合并 tailwind 冲突类名（后者胜出）', () => {
    // tailwind-merge 会去重冲突的 utility
    expect(cn('px-2 py-1', 'px-4')).toBe('py-1 px-4');
  });

  it('保留非冲突的 tailwind 类名', () => {
    expect(cn('text-red-500', 'bg-blue-500')).toBe('text-red-500 bg-blue-500');
  });

  it('组合对象、数组与字符串', () => {
    expect(cn('btn', ['btn-primary'], { disabled: true }, 'lg')).toBe(
      'btn btn-primary disabled lg'
    );
  });
});
