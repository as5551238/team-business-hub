/**
 * MobileMoreSheet — 移动端"更多"半屏抽屉
 * 对标钉钉/飞书/Asana 移动端底部导航范式：高频 Tab + "更多"承载次级入口
 * 承载：项目中心 / 数据洞察 / 管理中心 / 隐私设置 + 主题切换 / 密度切换 / 安装到桌面
 */
import { useEffect, useState } from 'react';
import {
  FolderKanban, BarChart3, Settings as SettingsIcon, ShieldCheck,
  X, Moon, Sun, Monitor, Minus, Maximize2, Download, Check, Smartphone,
} from 'lucide-react';
import { promptInstall, getInstallGuide, isStandaloneMode, detectInstallPlatform, trackInstallFunnel, type InstallPlatform } from '@/lib/pwaInstall';
import { themeDisplayName, type Theme } from '@/hooks/useTheme';

export interface MobileMoreSheetProps {
  open: boolean;
  onClose: () => void;
  currentPage: string;
  onNavigate: (page: string) => void;
  theme: Theme;
  onToggleTheme: () => void;
  density: 'comfortable' | 'compact';
  onToggleDensity: () => void;
  /** 不显示的页面入口（例如只对管理员开放的页面） */
  hiddenPages?: readonly string[];
}

export function MobileMoreSheet({ open, onClose, currentPage, onNavigate, theme, onToggleTheme, density, onToggleDensity, hiddenPages = [] }: MobileMoreSheetProps) {
  const [installed, setInstalled] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [platform, setPlatform] = useState<InstallPlatform>('other');

  useEffect(() => {
    setInstalled(isStandaloneMode());
    setPlatform(detectInstallPlatform());
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const navItems = [
    { page: 'projects', label: '项目中心', desc: '项目看板与进度', icon: <FolderKanban size={18} /> },
    { page: 'insight', label: '数据洞察', desc: '报告与风险雷达', icon: <BarChart3 size={18} /> },
    { page: 'admin', label: '管理中心', desc: '团队·设置·自动化', icon: <SettingsIcon size={18} /> },
    { page: 'privacy', label: '隐私设置', desc: '数据与授权管理', icon: <ShieldCheck size={18} /> },
  ].filter(item => !hiddenPages.includes(item.page));

  const guide = getInstallGuide(platform);

  const handleInstall = async () => {
    setInstalling(true);
    trackInstallFunnel('more_sheet_click', { platform });
    const outcome = await promptInstall();
    setInstalling(false);
    if (outcome === 'accepted' || outcome === 'standalone') setInstalled(true);
    // unsupported（iOS/微信）→ 浏览器无原生弹窗，仅提示文字已在按钮下方说明
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/50 flex items-end animate-fade-in md:hidden" onClick={onClose} role="dialog" aria-modal="true" aria-label="更多功能">
      <div
        className="bg-card border-t border-border rounded-t-2xl w-full max-h-[78dvh] overflow-y-auto pb-[calc(env(safe-area-inset-bottom,0px)+1rem)]"
        onClick={e => e.stopPropagation()}
      >
        {/* 拖动指示条 */}
        <div className="flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-muted-foreground/25" />
        </div>
        <div className="flex items-center justify-between px-5 py-2">
          <span className="text-sm font-semibold">更多功能</span>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-muted" aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        {/* 页面导航 */}
        <div className="px-4 pt-1 pb-3 space-y-1">
          {navItems.map(item => (
            <button
              key={item.page}
              onClick={() => { onNavigate(item.page); onClose(); }}
              className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl text-left transition-colors ${currentPage === item.page ? 'bg-primary/10 text-primary' : 'hover:bg-muted'}`}
            >
              <div className={`p-2 rounded-lg ${currentPage === item.page ? 'bg-primary/15' : 'bg-muted/60'}`}>{item.icon}</div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium">{item.label}</div>
                <div className="text-xs text-muted-foreground">{item.desc}</div>
              </div>
            </button>
          ))}
        </div>

        {/* 快捷开关 */}
        <div className="px-4 pb-3 space-y-1">
          <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider px-3 pb-1.5">快捷开关</div>
          <button
            onClick={onToggleTheme}
            className="w-full flex items-center gap-3 px-3 py-3 rounded-xl hover:bg-muted text-left transition-colors"
          >
            <div className="p-2 rounded-lg bg-muted/60">
              {theme === 'dark' ? <Moon size={18} className="text-primary" /> : theme === 'light' ? <Sun size={18} /> : <Monitor size={18} />}
            </div>
            <div className="flex-1">
              <div className="text-sm font-medium">外观</div>
              <div className="text-xs text-muted-foreground">{themeDisplayName(theme, true)} · 点击切换</div>
            </div>
            <span className="text-xs text-muted-foreground">{theme === 'dark' ? '🌙→☀️' : '→ 🌙'}</span>
          </button>
          <button
            onClick={onToggleDensity}
            className="w-full flex items-center gap-3 px-3 py-3 rounded-xl hover:bg-muted text-left transition-colors"
          >
            <div className="p-2 rounded-lg bg-muted/60">
              {density === 'comfortable' ? <Maximize2 size={18} /> : <Minus size={18} className="text-primary" />}
            </div>
            <div className="flex-1">
              <div className="text-sm font-medium">信息密度</div>
              <div className="text-xs text-muted-foreground">{density === 'comfortable' ? '舒适模式 · 点击切紧凑' : '紧凑模式 · 点击切舒适'}</div>
            </div>
          </button>
        </div>

        {/* 安装到桌面 — 永久主动入口（不受横幅冷却限制） */}
        <div className="px-4 pb-2">
          <div className="p-4 rounded-xl border border-primary/20 bg-primary/5">
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 rounded-lg bg-primary/10">
                <Smartphone size={18} className="text-primary" />
              </div>
              <div className="flex-1">
                <div className="text-sm font-medium">添加到桌面</div>
                <div className="text-xs text-muted-foreground">{installed ? '已安装，桌面直达' : '像 App 一样全屏使用·支持离线'}</div>
              </div>
              {installed && <Check size={16} className="text-green-500" />}
            </div>
            {!installed && (
              <>
                <button
                  onClick={handleInstall}
                  disabled={installing}
                  className="w-full mt-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-60"
                >
                  <Download size={14} /> {installing ? '正在唤起安装...' : platform === 'android' ? '立即安装到桌面' : '查看安装步骤'}
                </button>
                <p className="text-[11px] text-muted-foreground mt-2 leading-relaxed">
                  {platform === 'wechat' ? '微信内无法直接安装：请先点右上角"···"→ 在浏览器打开，再添加到桌面' : guide.steps.join(' · ')}
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
