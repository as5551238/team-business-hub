import path from "path";
import react from "@vitejs/plugin-react";
import { execSync } from "node:child_process";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// 构建版本号：git 短 SHA + 构建时间戳，确保每次部署唯一。
// 注入到 __APP_VERSION__，供 src/lib/swUpdate.ts 检测旧缓存并自愈。
const resolveAppVersion = (): string => {
  let sha = 'dev';
  try {
    sha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch { /* 非 git 环境或无提交 */ }
  return `${sha}-${Date.now().toString(36)}`;
};
const APP_VERSION = resolveAppVersion();

// CDN加速：静态资源从jsDelivr加载（国内有节点），HTML从GitHub Pages加载
// jsDelivr格式：https://cdn.jsdelivr.net/gh/{user}/{repo}@{branch}/{path}
const CDN_BASE = process.env.CDN === '1'
  ? 'https://cdn.jsdelivr.net/gh/as5551238/team-business-hub@main/'
  : './';

export default defineConfig({
  base: CDN_BASE,
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      srcDir: 'public',
      filename: 'sw-hooks.js',
      includeAssets: ['favicon.svg', 'icons.svg', 'sw-notifications.js'],
      manifest: {
        name: '团队业务中台',
        short_name: 'TBH',
        description: '中小团队AI目标中台',
        lang: 'zh-CN',
        theme_color: '#1E40AF',
        background_color: '#ffffff',
        display: 'standalone',
        display_override: ['window-controls-overlay', 'standalone'],
        scope: './',
        start_url: './',
        categories: ['business', 'productivity'],
        icons: [
          { src: './icons.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: './icon-120.png', sizes: '120x120', type: 'image/png' },
          { src: './icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: './icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: './icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: '快速创建任务', short_name: '新建任务', url: './#/tasks?action=create', icons: [{ src: './icon-120.png', sizes: '120x120' }] },
          { name: '今日待办', short_name: '今日待办', url: './#/dashboard', icons: [{ src: './icon-120.png', sizes: '120x120' }] },
          { name: '目标管理', short_name: '目标', url: './#/goals', icons: [{ src: './icon-120.png', sizes: '120x120' }] },
        ],
        share_target: {
          // P2-9 GET 方案：GitHub Pages 不支持 POST share target，改 GET 查询参数
          // App.tsx 启动时解析 ?title=&text= 并自动存为笔记草稿
          action: './',
          method: 'GET',
          // 显式声明 enctype：Chrome 对 GET share_target 缺省 enctype 仍会抛
          // "Enctype should be set to..." 建议级警告（跨部署持续复现），声明后静默
          enctype: 'application/x-www-form-urlencoded',
          params: { title: 'title', text: 'text', url: 'url' },
        },
      },
      workbox: {
        importScripts: ['./sw-notifications.js'],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/api\//],
        skipWaiting: true,
        clientsClaim: true,
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/cdn\.jsdelivr\.net\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'cdn-cache', expiration: { maxEntries: 50, maxAgeSeconds: 60 * 60 * 24 } },
          },
          {
            urlPattern: /^https:\/\/[a-z]+\.supabase\.co\/rest\/.*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'supabase-api',
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 },
              cacheableResponse: { statuses: [0, 200] },
              networkTimeoutSeconds: 5,
            },
          },
        ],
      },
      devOptions: { enabled: true },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    modulePreload: false,
    target: 'es2020',
    minify: 'esbuild',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            // 注意：不得将 recharts 单独拆包。recharts 顶层即调用 React.forwardRef，
            // 若独立成 charts chunk 会与 vendor(React) 形成循环依赖，导致初始化时
            // React 为 undefined 而白屏崩溃（见 Circular chunk: charts -> vendor -> charts）。
            // 因此 recharts 随其消费方（Dashboard 等）自然分包，由 Rollup 默认处理。
            if (id.includes('@supabase/supabase-js') || id.includes('@supabase/postgrest-js') || id.includes('@supabase/realtime-js') || id.includes('@supabase/storage-js') || id.includes('@supabase/functions-js')) return 'supabase';
            if (id.includes('xlsx')) return 'xlsx';
            if (id.includes('@sentry')) return 'sentry';
            if (id.includes('react/') || id.includes('react-dom/') || id.includes('scheduler')) return 'vendor';
            if (id.includes('@radix-ui')) return 'radix';
            if (id.includes('dompurify')) return 'vendor';
            if (id.includes('@dnd-kit') || id.includes('date-fns')) return 'vendor';
            if (id.includes('framer-motion')) return 'motion';
          }
        },
      },
    },
  },
  esbuild: {
    drop: process.env.NODE_ENV === 'production' ? ['console', 'debugger'] : [],
  },
});
