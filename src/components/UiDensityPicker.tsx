/**
 * 「外观」里的文字大小选择：紧凑（默认）或舒适。电脑端的「外观」弹窗、手机「我的 › 外观」、管理中心 › 设置 共用这一份。
 * 选择由 lib/uiDensity 保存，这个组件自己不保存。
 */
import { uiDensityLabel, setUiDensity, useUiDensity, type UiDensity } from '@/lib/uiDensity';

const OPTIONS: UiDensity[] = ['compact', 'comfortable'];

export function UiDensityPicker() {
  const density = useUiDensity();
  return (
    <div data-testid="ui-density-picker">
      <p className="text-sm mb-1.5">文字大小</p>
      <div role="radiogroup" aria-label="文字大小" className="grid grid-cols-2 gap-2">
        {OPTIONS.map(value => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={density === value}
            data-testid={`ui-density-${value}`}
            onClick={() => setUiDensity(value)}
            className={`text-left text-sm px-3 py-2 min-h-[36px] rounded-lg border ${density === value ? 'border-primary text-primary bg-primary/5 font-medium' : 'border-border hover:bg-muted'}`}
          >
            {uiDensityLabel(value)}
          </button>
        ))}
      </div>
    </div>
  );
}
