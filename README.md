# Faber

[English](README.en.md) · 简体中文

**在本机与 AI 对话，也可以把本地工具接入网页 AI。**

Faber（取自拉丁文“工匠”）可以连接本机 Ollama 进行多轮对话，也可以通过 MCP 让网页 AI 使用本机工具。

[使用教程](docs/user-guide.zh-CN.md) · [ngrok 教程](docs/ngrok-guide.zh-CN.md) · [下载最新版本](https://github.com/HideInMatrix/Faber/releases/latest) · [构建与发行](docs/packaging.md)

---

## 核心特性

- **本地文件与命令**：读写工作目录内的文件，按权限策略执行 Shell 命令。
- **Computer Use 电脑控制**：内置桌面与浏览器操作能力，支持通过 Chrome / Edge 扩展复用当前登录态后台操作，或使用独立托管窗口。
- **灵活扩展能力**：统一管理第三方 MCP 服务、本地 Skills 与 Pi 插件；AI 可通过 `capabilities_search` 按自然语言发现并按需连接能力。
- **多种公网连接**：内置 Cloudflare Tunnel，同时支持 ngrok、FRP 与 Tailscale Funnel，通过 OAuth 授权连接兼容的网页 MCP 客户端。
- **安全与权限可控**：支持逐次审批、自动批准文件修改与完全访问三种模式；打开软件仅加载配置，点击「启动」才运行服务与隧道。
- **开箱即用**：提供 macOS、Windows 与 Linux 安装包，内置运行依赖，支持中英文切换与自动检查更新。

## 安装

前往 [GitHub Releases](https://github.com/HideInMatrix/Faber/releases/latest) 下载对应平台的安装包：

| 平台 | 安装方式 |
| --- | --- |
| macOS · Apple Silicon（M 系列） | 下载 `aarch64.dmg`，拖入「应用程序」 |
| macOS · Intel | 下载 `x64.dmg`，拖入「应用程序」 |
| Windows · x64 | 下载 `*-setup.exe` 或 `.msi`，运行安装程序 |
| Ubuntu / Debian · amd64 | 下载 `.deb`，运行 `sudo apt install ./文件名.deb` |

> **安装说明**
> - 无需另装 Node.js、Rust 或 Python；Cloudflare Tunnel 已内置，ngrok 与 frpc 可在应用「关于」页一键安装和更新，Tailscale 直接复用系统官方客户端。
> - macOS 安装包使用自签名证书（未公证），Windows 安装包未签名；首次启动若被系统拦截，请确认来源后按提示允许运行。
> - Linux 仅提供 Ubuntu / Debian amd64 安装包；Computer Use 需要本机 X11 桌面会话，暂不支持 Wayland。

## 本机对话

如需使用 Ollama，可启动服务并下载本地模型，例如运行 `ollama pull qwen3:1.7b`，然后在「设置 → 模型服务商」手动添加 Ollama 配置。在侧栏顶部选择「对话」并选择模型。对话和 Runtime 分别记住工作目录与权限模式。选择「帮我批准」后，当前对话模型会逐次审核需要授权的调用。审核失败、无法判断或外部客户端无法提供当前模型时，Faber 会请你审批。输入框可选择思考程度（需模型支持）。支持工具调用的模型可以直接使用已启用的插件，无需启动 Runtime 或公网隧道。点击输入框的「＋」可上传文件或选择插件。[对话使用说明](docs/user-guide.zh-CN.md#本机对话)

## 连接网页 AI

1. **配置并启动**：打开 Faber，设置工作目录、OAuth 密码与网络方案，保存后点击「启动」。
2. **连接网页 AI**：复制显示的 MCP 地址，添加到支持 OAuth（CIMD / DCR）的网页客户端（如 ChatGPT、Claude 等）并完成授权。
3. **按需启用扩展**：运行中可在「插件」页面增删、编辑或启停第三方 **MCP 服务** 和 **Skills**。开启内置 **Computer Use** 前需先停止 Runtime。

详细配置步骤（含 ChatGPT / Claude 接入、浏览器扩展安装与常见排查）请阅读 [Faber 使用教程](docs/user-guide.zh-CN.md)；使用 ngrok 公网连接请参考 [ngrok 使用教程](docs/ngrok-guide.zh-CN.md)。

## 功能概览

### 工作区与项目记忆

点击「启动」后，Faber 会在所选工作目录下创建或复用 `.faber/`（包含 `.faber/pi/` 与项目记忆 `.faber/memory.jsonl`）。「自动项目记忆」默认开启，按当前项目隔离，可在停止 Runtime 后于设置中开关（关闭会保留已有记忆）。

### Computer Use

在「插件」页面启用 **Computer Use** 并授予系统权限（macOS 需辅助功能与屏幕录制；Windows 需可交互桌面会话；Linux 需 X11 与 AT-SPI）。浏览器操作推荐选择「使用当前浏览器」并加载 Chrome / Edge 扩展，无需移动系统鼠标或抢占窗口，可随时在扩展栏停止或断开；亦可在需要时限制允许访问的网站名单。

### Skills 与第三方 MCP

- **Skills**：在「插件 → Skills」扫描本地目录或 `SKILL.md` 批量导入，仅保存文件引用，支持单独启停。
- **第三方 MCP**：支持 Streamable HTTP、HTTP + SSE 与本地 stdio，支持无认证、Bearer Token、API Key 及 OAuth；默认按需启动、断线自动重连，并保留源服务原始工具名。
- **能力检索**：AI 可调用 `capabilities_search` 搜索当前可用的 MCP 服务与 Skill，通过 `mcp_connect` 获取指定服务的工具定义，再用 `mcp_call` 调用。Skill 通过 `skills_read` 读取。

### 网络与排障

Faber 不提供应用内 HTTP 代理设置，隧道与公网探活均走系统路由或代理软件分流规则。若启动失败，可根据界面提示的失败阶段（认证、DNS、TLS、连通性或公网验证）结合运行日志排查；在「关于」页面可查看和独立更新内置的 `cloudflared`、ngrok 与 frpc 组件。

## 开发与构建

主要目录结构：

- `apps/`、`packages/`、`plugins/`：应用主程序、共享模块与插件工作区。
- `scripts/`：构建、打包、发布及发行校验脚本。
- `diagnostics/`：手动排障采样脚本（如 Windows 无响应采样脚本 `diagnose-windows-freeze.ps1`）。
- `docs/`：用户教程、发布记录与构建说明。

常用校验命令：

```bash
npm run check       # 类型检查、前端构建、源码边界与分发校验
npm run test:local  # 构建服务并运行本地测试（需本地 tests/ 目录）
```

构建入口、CI 流程及版本依赖要求详见 [构建与发行校验](docs/packaging.md)。

## 开源鸣谢

- [Pi Agent](https://github.com/earendil-works/pi)
