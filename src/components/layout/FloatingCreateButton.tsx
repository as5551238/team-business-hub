/**
 * 电脑端右上角悬浮的「新建」按钮
 *
 * 点开后是三个选项：新建目标、新建项目、新建任务。点击后由外层布局打开现有的快速新建窗口，
 * 并预设对应的类型（这里只告诉外层选了哪一种，不另写一套新建界面）。
 * 点击按钮以外的位置或按 Esc 键时收起菜单。
 * 是否显示由外层决定：只在电脑端显示，并受「工作台合并」开关控制。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CheckSquare, FolderKanban, Plus, Target } from 'lucide-react';

export type FloatingCreateKind = 'goal' | 'project' | 'task';

const OPTIONS: { kind: FloatingCreateKind; label: string; icon: ReactNode }[] = [
  { kind: 'goal', label: '新建目标', icon: <Target size={16} /> },
  { kind: 'project', label: '新建项目', icon: <FolderKanban size={16} /> },
  { kind: 'task', label: '新建任务', icon: <CheckSquare size={16} /> },
];

interface FloatingCreateButtonProps {
  /** 是否显示。关闭时什么都不渲染 */
  visible: boolean;
  /** 选择了哪一种新建 */
  onCreate: (kind: FloatingCreateKind) => void;
}

export function FloatingCreateButton({ visible, onCreate }: FloatingCreateButtonProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const firstItemRef = useRef<HTMLButtonElement>(null);

  // 打开菜单后把焦点移到第一个选项，可以直接用方向键和回车选择
  useEffect(() => {
    if (open) firstItemRef.current?.focus();
  }, [open]);

  // 点击按钮和菜单以外的位置时收起菜单；按 Esc 键收起菜单并把焦点放回按钮
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  // 隐藏时菜单一起收起：下次显示时是收起状态
  useEffect(() => {
    if (!visible) setOpen(false);
  }, [visible]);

  if (!visible) return null;

  function choose(kind: FloatingCreateKind) {
    setOpen(false);
    onCreate(kind);
  }

  return (
    // 固定在窗口右上角：上下居中于 56 像素高的顶栏（上边距 6 + 按钮 44 + 下边距 6）。
    // 层级故意低于页面里抽屉和弹层的遮罩（40）与抽屉本身（50）：详情抽屉打开时，按钮在遮罩下面，不会挡住抽屉右上角的关闭按钮
    <div ref={rootRef} className="fixed top-1.5 right-4 z-30 hidden md:block" data-testid="floating-create-root">
      <button
        ref={buttonRef}
        type="button"
        title="新建"
        aria-label="新建"
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="floating-create"
        data-se27-el="fab"
        onClick={() => setOpen(v => !v)}
        className="flex items-center justify-center w-11 h-11 rounded-full bg-primary text-primary-foreground shadow-lg hover:bg-primary/90 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <Plus size={22} />
      </button>
      {open && (
        <div role="menu" aria-label="新建" data-testid="floating-create-menu" className="absolute right-0 top-full mt-2 w-40 bg-card border border-border rounded-lg shadow-lg py-1 animate-slide-up">
          {OPTIONS.map((option, index) => (
            <button
              key={option.kind}
              ref={index === 0 ? firstItemRef : undefined}
              type="button"
              role="menuitem"
              data-testid={`floating-create-${option.kind}`}
              onClick={() => choose(option.kind)}
              className="w-full flex items-center gap-2 px-3 py-2 text-sm text-left hover:bg-muted transition-colors"
            >
              {option.icon}
              <span>{option.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
