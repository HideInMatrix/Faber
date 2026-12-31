# Faber 本地后台

桌面端启动一个后台服务。控制接口与本地对话随服务可用，用户启动 Runtime 后才会开启对外 MCP 服务与隧道。

## 代码位置

| 目录 | 职责 |
| --- | --- |
| `src/chat/` | 本地对话、模型调用、附件、历史记录、对话工具 |
| `src/computer-use/` | 电脑控制、浏览器扩展、权限与实时画面 |
| `src/plugins/` | 插件能力检索、外部 MCP 目录与连接管理 |
| `src/project/` | 工作区的 `.faber` 目录与项目记忆 |
| `src/runtime/` | 协调服务启停、插件加载、对外 MCP 服务与 OAuth |
| `src/tunnel/` | 隧道程序的检测、更新与网络提供方选择 |

`src/main.ts` 负责启动和关闭服务，`src/launch.ts` 解析子进程入口。配置读写在 `src/config.ts`，包的公开导出在 `src/index.ts`。发布流程根据 Git 标签生成 `src/version.ts`。

具体的 MCP、Skills、Shell 和工作区插件位于仓库根目录的 `plugins/`。跨应用共用的控制接口、审批策略与网络实现位于 `packages/`。
