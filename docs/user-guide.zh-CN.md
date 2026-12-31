# Faber 使用教程

## 本机对话

侧栏顶部可切换「Runtime」和「对话」两种工作模式。Faber 会记住上次选择。切换模式不会启动或停止 Runtime，已开始的对话也会继续生成。

1. 在本机启动 Ollama 并下载模型，例如在终端运行 `ollama pull qwen3:1.7b`。在「设置 → 模型服务商」添加 Ollama 配置，填入本机地址 `http://127.0.0.1:11434`。Faber 不预置任何模型服务商。本机对话无需启动 Runtime、配置 OAuth 或开通隧道。
2. 打开左侧「对话」，在输入框选择模型及思考强度。可选档位为低、中、高、极高，具体以模型支持为准。新建对话或切换模型后，未选档位时由模型服务决定。重新打开历史对话会恢复最后使用的档位。刚下载的模型可以点击刷新按钮重新查找。按 Enter 发送，Shift + Enter 换行。生成期间，输入框只显示一个操作按钮。有新内容时点击箭头或按 Enter 加入待发送列表，输入框为空时点击方块停止生成。编辑草稿时按 Esc 可停止生成并保留草稿。完成后可复制回复或重新生成最后一条。
3. 点击输入框下方的文件夹选择对话的工作目录，在「权限模式」中选择授权方式。对话和 Runtime 分别保存这两项设置。首次升级时，对话沿用原工作目录，方便继续查看历史记录，权限默认为「请求批准」。选择「帮我批准」后，当前对话模型根据你的任务和本次调用参数逐次审核。模型明确拒绝时会停止本轮操作。无法判断、审核失败或外部 MCP 客户端无法提供当前模型时，Faber 会请你审批。匿名或共用静态令牌的外部连接仅支持单次批准，避免授权被其他客户端沿用。
4. 支持工具调用的模型会自动发现已启用的插件。点击「＋」可以指定插件，或输入 `@` 选择插件。Skills 不在这里列出，模型仍可自动发现允许调用的 Skill。
5. 点击「＋」选择「上传文件」。支持 UTF-8 文本和代码、含文字的 PDF（最多 200 页）、DOCX、XLSX、PPTX 和常见图片。文档提取正文，不进行扫描件文字识别。图片按粘贴或选择时的格式、分辨率发送给支持视觉的模型，图片大小和数量由模型服务或网关判断。每条消息最多添加 5 个非图片文件，每个最大 10 MB，提取的正文合计最多 16000 个字符。粘贴或上传的图片显示缩略图，可预览的视频显示首帧。视频和无法解析的文件只向模型提供文件信息。新上传的原文件保存在工作目录的 `.faber/chat/<会话ID>/attachments/`，可从消息复制路径。旧对话仅能恢复当时保存的压缩图片或提取的正文。分享项目时请排除 `.faber/`。
6. 「历史对话」按工作目录显示记录，支持搜索对话内容和文件名。切换模型可继续同一对话，纯文本模型只能收到历史图片的文件信息。确认删除对话时会清理该会话中未被修改的归档附件。每个会话的正文保存在 `.faber/chat/<会话ID>/conversation.jsonl`，搜索索引保存在 `.faber/chat/history.sqlite`。首次打开原工作目录时，Faber 会导入该目录的旧记录，旧版全局数据库保留备份。迁移项目时请一并复制隐藏目录 `.faber/`。对话和附件未加密，请勿提交到公共仓库。模型只接收最近一部分上下文，长对话中较早的细节可能需要重新说明。
7. 点击消息里的图片可以放大。回复里的外部图片、音频和视频会先显示来源域名，点击「加载媒体」才会请求资源。仅支持 HTTPS 且允许跨域读取的外部资源。滚出可见范围较远后，播放器可能会被释放。
8. 可以让模型用 `html` 代码块生成静态页面，点「预览」查看。预览禁止脚本和联网。用 `diff` 代码块对比增删行，用 `chart` 代码块展示折线图、柱状图、饼图或环形图。代码块可以复制和下载，HTML 和脚本按文本保存。
9. 对话持续有输出时可以超过五分钟。每次请求模型时，首次输出或相邻两次输出间隔超过 180 秒会提示超时。工具执行和等待审批不消耗这段时间，仍遵循各自的时限。遇到 HTTP 524 时，请检查中转站是否及时转发模型的流式响应。
10. 展开工具卡片可查看调用参数和工具返回的文本。模型请求失败时，错误提示下方会显示服务端返回的详情。对话记录以明文保存在本机，分享截图或记录前请检查其中的账号、链接和凭证。


### 使用原生模型接口

在「设置 → 模型服务商 → 添加服务商」选择与服务端一致的协议。接口地址填写基础路径，Faber 会补上请求路径。

| 协议 | 接口地址示例 |
| --- | --- |
| OpenAI 兼容 | `https://api.example.com/v1` |
| OpenAI Responses | `https://api.openai.com/v1` |
| Anthropic Messages | `https://api.anthropic.com` |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta` |

使用中转站时，先确认它支持所选协议，再填写中转站地址和对应密钥。如果服务未开放模型列表，关闭自动拉取并手动填写模型 ID。保存后，在对话中选择模型并发送一条消息来验证生成能力。

展开「思考完成」可以查看服务公开提供的摘要。若没有公开摘要，卡片会按实际情况显示下一次工具调用或标明来源的回答摘录。旧记录中的思考 token 数不再显示。

以下步骤用于将当前项目连接到 ChatGPT、Claude 或其他兼容的网页 MCP 客户端。

## 1. 安装并启动 Faber

1. 下载适合自己电脑的安装包。Mac 的 M 系列芯片选文件名以 `aarch64.dmg` 结尾的安装包，Intel 芯片选 `x64.dmg`，打开后把 Faber 拖入「应用程序」。Windows x64 运行文件名以 `-setup.exe` 或 `.msi` 结尾的安装包。Ubuntu / Debian amd64 下载 `.deb` 并使用 apt 安装。Linux 桌面控制仅支持 X11，需以普通账户登录桌面。 [下载 Faber](https://github.com/HideInMatrix/Faber/releases/latest)
2. 打开 Faber，在左侧进入「Runtime」，点击「工作目录」旁的文件夹图标，选中这次要交给 AI 使用的项目文件夹。
3. 「网络方案」选「Cloudflare Tunnel」。首次试用可以把「公网域名」和「Tunnel Token」都留空，Faber 启动后会给出一个临时地址。其余网络选项可以先用默认值。 [Cloudflare 临时地址说明](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)
4. 在「OAuth 密码」设置一个只有自己知道的密码，连接 ChatGPT 或 Claude 时在 Faber 授权页填写。「权限模式」可先选「请求批准」，遇到修改操作时按提示确认。
5. 点击「保存设置」，再点击「启动 Runtime」。等页面显示「运行中」并出现「MCP 连接地址」，点击右侧的「复制地址」，复制包含 `/mcp` 的完整地址。

使用时请保持 Runtime 运行。临时地址在下次启动时可能变化，地址变了就用新地址重新添加插件或连接器。经常使用的话，可以在 Cloudflare 绑定固定域名，将服务指向 Faber 界面显示的「监听地址」和「本地端口」，再把域名和对应的 Tunnel Token 一起填入 Faber。 [Cloudflare 固定域名设置](https://developers.cloudflare.com/tunnel/get-started/)

## 2. 添加到 ChatGPT

1. 打开 ChatGPT 网页版，进入侧边栏「插件」，点击「＋」→「添加自定义 MCP 服务器」。若没有这个选项，请检查当前账号和工作区是否允许添加自定义插件。 [打开 ChatGPT 插件页](https://chatgpt.com/plugins) · [官方添加指引](https://developers.openai.com/api/docs/guides/custom-mcp-server)
2. 名称填 `Faber` 或你容易识别的项目名称。「连接」选「服务器 URL」，粘贴从 Faber 复制的完整地址。
3. 「身份验证」选「OAuth」。如果「高级 OAuth 设置」要求选择客户端配置方式，选「CIMD」，并使用自动发现的设置。 [ChatGPT 官方授权选项](https://developers.openai.com/api/docs/guides/custom-mcp-server)
4. 确认地址来自自己的 Faber，勾选「我已了解，并希望继续」，点击「创建为插件」。创建或安装时出现 Faber 的授权页面，就输入在 Runtime 中设置的 OAuth 密码，点击「授权连接」。
5. 在插件列表中打开刚创建的插件，按提示安装。新建对话，在输入框键入 `@` 选中该插件，先试一句「请列出当前项目文件夹中的文件」。 [ChatGPT 官方使用指引](https://developers.openai.com/api/docs/guides/custom-mcp-server)

## 3. 添加到 Claude

1. 在 Claude 网页版打开「自定义（Customize）」→「连接器（Connectors）」，点击「添加」，再选「自定义 → Web」或「添加自定义连接器（Add custom connector）」。团队工作区需要由有权限的管理员先添加。 [Claude 官方添加指引](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)
2. 填写名称，粘贴从 Faber 复制的完整地址，点击「继续」。
3. 保留自动识别的 OAuth 设置。若询问何时登录，选「立即登录（Sign in now）」。若询问 OAuth 客户端，选「使用 Claude 的公开身份（推荐）」，然后点击「添加」。 [Claude 官方授权选项](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)
4. 如果连接器显示「连接（Connect）」，点击它。在 Faber 的授权页面输入 Runtime 中设置的 OAuth 密码，点击「授权连接」。
5. 新建对话，点击输入框左下角「＋」→「连接器」，启用刚添加的 Faber，再试着让 Claude 列出当前项目里的文件。 [Claude 官方启用指引](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)

## 通过 Gemini 等客户端连接

将 Faber 的完整 MCP 连接地址添加到支持 CIMD 或 DCR 自动注册的客户端，使用自动发现的 OAuth 设置，在 Faber 授权页面输入 Runtime 中设置的 OAuth 密码。Faber 不提供手动预注册凭证。停止 Runtime 后，可在「OAuth 客户端」中删除自动注册的客户端；删除后，该客户端需要重新注册并授权。

## 4. 开启 Computer Use 电脑控制

1. 在 Faber 的「Runtime」页点击「停止 Runtime」。进入「插件」，打开「Computer Use」开关。如果旧配置显示「只读」，需要点击「启用控制动作（保留本机审批）」才能让 AI 操作。
2. 从 Computer Use 行右侧的「⋯」展开设置。macOS 点击「设置权限」，按系统提示允许「辅助功能」和「屏幕录制」，然后回 Faber 点击「重新检测」。Windows 请在已登录且解锁的桌面上使用；Linux 请在已登录且解锁的本机 X11 会话中使用。
3. 只需要桌面控制时，回「Runtime」点击「启动 Runtime」即可。想让 AI 操作当前 Chrome 或 Edge 中的网页，先完成下一节的扩展安装，再启动。
4. 在 ChatGPT 或 Claude 中选中 Faber 后，告诉 AI 要操作哪个应用、要做什么。出现审批时在本机确认。可以先试「请用 Faber 查看我当前打开的应用窗口，告诉我窗口标题」。

## 5. 安装 Chrome 或 Edge 浏览器扩展

1. 在「插件」中点击 Computer Use 行右侧的「⋯」，展开「浏览器连接」，选择「当前浏览器（扩展）」，再选 Google Chrome 或 Microsoft Edge。若 Runtime 正在运行，先停止再修改配置。
2. 点击「从 Chrome 应用商店安装」，在所选浏览器中打开 [Faber 商店页](https://chromewebstore.google.com/detail/faber/ninapmjihifjbcfigcbhnddnlbakgoji?hl=zh-cn) 并确认安装。已经安装的用户可直接点击「连接已安装的扩展」。已连接的用户无需重新安装。
3. 回到 Faber 点击「刷新连接状态」。显示「已连接」后点击「保存」。需要限制访问范围时，先打开「仅允许指定网站」，每行填写一个网站地址。
4. 在 Faber 的「对话」中，可以试一句「请用 Faber 的浏览器功能打开 `https://example.com`，告诉我页面标题」。通过网页客户端使用时，先启动 Runtime。需要中途停止时，点击浏览器工具栏里的 Faber 图标，选择「停止操作」。

## 6. 在 Faber 添加第三方 MCP 服务

1. 停止 Runtime，到「插件」页，点击「MCP 服务」右侧的「添加」。填「名称」，可在「用途说明」写清它能做什么，方便 AI 按任务找到它。
2. 如果服务商给你一个网址，按其说明选择「传输」，常用的是「Streamable HTTP」，然后把网址填到「MCP 地址」。如果服务商提供的是本地程序，选「stdio · 本地子进程」，按服务商说明分别填写程序、启动参数和所需的环境变量。
3. 按服务商说明选择「认证」。公开服务可选「无认证」。收到令牌或密钥时，选「Bearer Token」或「API Key」，填入你自己的凭据。若服务商指定了「密钥 Header 名称」，也按说明填写。要求网页登录时，选「OAuth 浏览器授权」，点击「授权登录」，在浏览器完成授权后回到 Faber。
4. 点击「测试连接」，看到工具列表后点击「保存配置」，确认列表里的服务开关已开启。选择「按需启动」可在 AI 用到时连接，也可以选择「随对话或 Runtime 启动」。
5. 在「对话」里说「请用我在 Faber 添加的设计服务，查看这个设计稿并概括页面内容」。通过网页客户端使用时，先启动 Runtime。

## 7. 在 Faber 添加 Skill

Skill 适合保存反复使用的做事步骤，比如周报格式、设计检查清单或文档整理规则。

**导入已有 Skill**

1. 停止 Runtime，到「插件」页，点击「Skills」右侧的「添加」，选择「导入本地」。
2. 点击「选择目录」选中 Skill 文件夹。如果手头是单独一份 `SKILL.md`，也可以把文件的完整路径填入路径栏。
3. 点击「扫描目录」，勾选想用的条目，再点击「添加」。确认它已启用，即可在 Faber 的「对话」中使用。

**在 Faber 新建 Skill**

1. 在「添加 Skill」里选择「新建 Skill」。
2. 「来源 ID」用小写字母开头，例如 `weekly-report`。「描述」写适用场景，「方法说明」写希望 AI 遵循的步骤。点击「添加」。

在 Faber 的「对话」中，可以说「请按我在 Faber 里添加的周报 Skill，整理这份记录」。通过 ChatGPT 或 Claude 使用时，先启动 Runtime 并选中 Faber。要停用某个 Skill，关闭该条目的开关。

## 连接不顺时先检查什么

| 看到的情况 | 可以先做什么 |
| --- | --- |
| 网页提示找不到授权设置或无法连接 | 在 Faber 确认 Runtime 正在运行，重新复制完整地址。如果使用临时地址，确认填写的是这次启动显示的地址。 |
| 授权页面提示密码不正确 | 输入 Faber「Runtime」里设置的 OAuth 密码。 |
| Faber 的插件设置按钮是灰色 | 先回「Runtime」点击「停止 Runtime」，再回来修改。 |
| 浏览器扩展显示未连接 | 确认装在 Faber 选中的 Chrome 或 Edge 中，打开工具栏的 Faber 图标查看状态，再回 Faber 点击「刷新连接状态」。 |
| 新启用的功能在对话里看不到 | 本机对话请确认已启用插件，且模型支持工具调用。网页客户端请确认 Runtime 正在运行并在当前对话选中 Faber。ChatGPT 可在插件详情刷新工具。 [ChatGPT 官方刷新指引](https://developers.openai.com/api/docs/guides/custom-mcp-server) |
