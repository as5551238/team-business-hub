# 浏览器验证脚本

这里存放发布前在真实浏览器里做的检查。它们不连接线上数据库：脚本启动浏览器时把数据库域名解析到空端口，使用虚构的演示数据。

## verify-impl.cjs

检查施耐德2027 各项实现在电脑和手机两种宽度下的显示（文字可见、对比度达标、开关关闭后恢复原样等）。

```bash
# 1. 先启动一个本地服务（默认检查 http://127.0.0.1:5217，可以用环境变量 BASE 改）
pnpm dev --port 5217
# 2. 另开一个终端运行检查
node scripts/verify/verify-impl.cjs
```

- 需要 Playwright：脚本会依次尝试环境变量 `PLAYWRIGHT_CORE` 指定的路径、项目里的 `playwright-core`。Playwright 还没有加为项目的开发依赖，首次使用时请先确认本机上有可用的版本。
- 截图输出到 `.temp/verify-shots`（可以用环境变量 `VERIFY_OUT` 修改）。
- 持续集成（`.github/workflows/ci.yml`）目前只运行类型检查、全量测试和构建；浏览器检查需要在有浏览器环境的机器上手动运行。
