import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Option {
  value: string;
  label: string;
  color?: string;
}

interface MultiSelectFilterProps {
  label: string;
  options: Option[];
  selected: Set<string>;
  onToggle: (value: string) => void;
  onClear: () => void;
  className?: string;
}

/**
 * 筛选下拉框，可以同时选多项。
 * 点一个选项切换它的选中状态，点「清除筛选」清空。
 * 选中哪些完全由外部传入的 selected 决定；这里只通过 onToggle、onClear 告诉外部发生了什么。
 */
export function MultiSelectFilter({ label, options, selected, onToggle, onClear, className }: MultiSelectFilterProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // 点击组件外面时收起（与项目里其他下拉菜单的做法相同）
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    if (open) document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  // 按 Esc 键收起
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  const hasSelection = selected.size > 0;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        data-testid={`filter-trigger-${label}`}
        aria-expanded={open}
        className={cn(
          'inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium transition-all whitespace-nowrap cursor-pointer',
          hasSelection
            ? 'bg-primary text-primary-foreground shadow-sm'
            : 'bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground border border-border',
          className
        )}
        onClick={() => setOpen(!open)}
      >
        {hasSelection ? (
          <>
            <span>{label}</span>
            <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-white/25 text-[10px] font-bold leading-none">{selected.size}</span>
            <span
              data-testid={`filter-trigger-clear-${label}`}
              className="ml-0.5 hover:bg-white/25 rounded-full p-0.5"
              onClick={e => { e.stopPropagation(); onClear(); }}
            >
              <X className="w-3 h-3" />
            </span>
          </>
        ) : (
          <>
            <span>{label}</span>
            <ChevronDown className="w-3 h-3" />
          </>
        )}
      </button>
      {open && (
        <div
          className="absolute top-full left-0 mt-1 bg-card border border-border rounded-lg shadow-lg z-30 py-1 min-w-[140px] max-h-[300px] overflow-y-auto"
          data-testid={`filter-menu-${label}`}
        >
          {hasSelection && (
            <button
              type="button"
              data-testid={`filter-clear-${label}`}
              className="w-full text-left px-3 py-1.5 text-xs text-primary hover:bg-primary/5 flex items-center gap-1 cursor-pointer"
              onClick={() => { onClear(); setOpen(false); }}
            >
              <X className="w-3 h-3" /> 清除筛选
            </button>
          )}
          {options.map(opt => {
            const isSelected = selected.has(opt.value);
            return (
              <label
                key={opt.value}
                className={cn('flex items-center gap-2 px-3 py-1.5 cursor-pointer hover:bg-accent text-xs transition-colors', isSelected && 'bg-primary/5 text-primary font-medium')}
              >
                {/* 真正起作用的复选框。点这一行的任何位置都会切换它；方框和对勾画在下面，外观与原来相同 */}
                <input
                  type="checkbox"
                  data-testid={`filter-option-${label}-${opt.value}`}
                  className="sr-only peer"
                  checked={isSelected}
                  onChange={() => onToggle(opt.value)}
                />
                <span
                  aria-hidden="true"
                  className={cn(
                    'w-3.5 h-3.5 rounded border flex items-center justify-center transition-colors peer-focus-visible:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-1',
                    isSelected ? 'bg-primary border-primary' : 'border-border',
                  )}
                >
                  {isSelected && <svg className="w-2.5 h-2.5 text-white" viewBox="0 0 12 12" fill="none"><path d="M2.5 6L5 8.5L9.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                </span>
                <span>{opt.label}</span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
