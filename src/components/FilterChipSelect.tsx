import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Option {
  value: string;
  label: string;
}

interface FilterChipSelectProps {
  label: string;
  options: Option[];
  selected: string | Set<string>;
  onSelect: (value: string | string[]) => void;
  onClear: () => void;
  multiple?: boolean;
  className?: string;
}

/**
 * 筛选按钮：点开后选一个（单选）或选多个（多选）。目标页的「时间」是单选，「人员」是多选。
 * 点一行选项就切换它，并告诉外部；选中哪些完全由外部传入的 selected 决定。
 * 点击组件外面或按 Esc 键收起。
 */
export function FilterChipSelect({ label, options, selected, onSelect, onClear, multiple = false, className }: FilterChipSelectProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // 点击组件外面时收起（与项目里其他下拉菜单的做法相同）
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && e.target instanceof Node && !ref.current.contains(e.target)) setOpen(false);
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

  // 多选时 selected 是已选值的集合；单选时是选中的那一个值（'' 和 'all' 都表示没有筛选）
  const selectedValues: Set<string> = multiple && selected instanceof Set ? selected : new Set<string>();
  const selectedValue = !multiple && typeof selected === 'string' ? selected : '';
  const hasSelection = multiple ? selectedValues.size > 0 : selectedValue !== '' && selectedValue !== 'all';
  const selectedLabel = !multiple && hasSelection
    ? options.find(o => o.value === selectedValue)?.label || label
    : null;

  function handleSelect(opt: Option) {
    if (multiple) {
      const next = new Set(selectedValues);
      if (next.has(opt.value)) next.delete(opt.value); else next.add(opt.value);
      onSelect(Array.from(next));
    } else {
      onSelect(opt.value);
      setOpen(false);
    }
  }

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
            <span>{selectedLabel || label}</span>
            {multiple && (
              <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-white/25 text-[10px] font-bold leading-none">{selectedValues.size}</span>
            )}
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
              className="w-full text-left px-3 py-1.5 text-xs text-primary hover:bg-primary/5 flex items-center gap-1"
              onClick={() => { onClear(); if (!multiple) setOpen(false); }}
            >
              <X className="w-3 h-3" /> 清除筛选
            </button>
          )}
          {options.map(opt => {
            const isSelected = multiple
              ? selectedValues.has(opt.value)
              : selectedValue === opt.value;
            return (
              <label
                key={opt.value}
                className={cn('flex items-center gap-2 px-3 py-1.5 cursor-pointer hover:bg-accent text-xs transition-colors', isSelected && 'bg-primary/5 text-primary font-medium')}
                // 单选：点哪一行都收起。点已经选中的那一行时单选框不会触发变化事件，所以收起写在这里
                onClick={() => { if (!multiple) setOpen(false); }}
              >
                {/* 真正起作用的选框：多选是复选框，单选是单选框。点这一行的任何位置都会切换它；
                    方框、圆点和对勾画在下面，外观与原来相同 */}
                <input
                  type={multiple ? 'checkbox' : 'radio'}
                  name={multiple ? undefined : `filter-chip-${label}`}
                  data-testid={`filter-option-${label}-${opt.value}`}
                  className="sr-only peer"
                  checked={isSelected}
                  onChange={() => handleSelect(opt)}
                />
                {multiple ? (
                  <span
                    aria-hidden="true"
                    className={cn(
                      'w-3.5 h-3.5 rounded border flex items-center justify-center transition-colors peer-focus-visible:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-1',
                      isSelected ? 'bg-primary border-primary' : 'border-border',
                    )}
                  >
                    {isSelected && <svg className="w-2.5 h-2.5 text-white" viewBox="0 0 12 12" fill="none"><path d="M2.5 6L5 8.5L9.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                  </span>
                ) : (
                  <span
                    aria-hidden="true"
                    className={cn(
                      'w-3.5 h-3.5 rounded-full border flex items-center justify-center transition-colors peer-focus-visible:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-1',
                      isSelected ? 'bg-primary border-primary' : 'border-border',
                    )}
                  >
                    {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-card" />}
                  </span>
                )}
                <span>{opt.label}</span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
