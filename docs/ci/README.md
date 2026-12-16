# 持续集成配置

`github-workflows-ci.yml` 是给 GitHub Actions 用的配置：每次推送到 main 时依次运行类型检查、全量测试和构建。

它目前没有放在 `.github/workflows/` 里，因为仓库现在使用的访问令牌没有「工作流」权限，包含这个文件的推送会被拒绝。启用方法（任选其一）：

1. 由有权限的人把 `github-workflows-ci.yml` 复制为仓库里的 `.github/workflows/ci.yml`（可以直接在 GitHub 网页上新建这个文件）；
2. 或者给访问令牌加上「工作流」权限后，把这个文件移到 `.github/workflows/ci.yml` 再推送。

首次运行需要留意两点：项目里有一个只在 macOS 上使用的构建依赖（`@rollup/rollup-darwin-x64`），在 Linux 的运行器上能否安装还没有实测；如果安装失败，把它移到 `optionalDependencies` 再试。
