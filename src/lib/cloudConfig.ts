/**
 * 云端连接的默认配置。
 * 状态仓库连接云端时使用它；供应商打开链接页面时也使用它——那种情况下团队的状态仓库没有挂载，
 * 只需要创建一个云端客户端来调用供应商链接的几个接口，不会触发团队数据的同步。
 * 优先级：构建时设置的环境变量，其次是内置的默认值（公钥本来就是随前端脚本公开的）。
 */
export interface CloudConfig { url: string; anonKey: string }

export function defaultCloudConfig(): CloudConfig {
  return {
    url: (import.meta.env.VITE_SUPABASE_URL as string | undefined) || 'https://atexvoyvnnuaonvrgzhn.supabase.co',
    anonKey: (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || 'sb_publishable_WeMPVE8GNCTOqrE7OZhTIw_WXJaz2Ie',
  };
}
