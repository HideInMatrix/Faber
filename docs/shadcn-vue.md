# 对话页的 AI Elements 来源

[shadcn/ui AI Elements](https://ui.shadcn.com/docs/ai-elements) 和 [shadcn-vue AI Elements](https://www.shadcn-vue.com/docs/ai-elements) 的用法是先安装基础组件，再复制对应示例并绑定应用数据。Faber 使用 Vue 3 和 Reka UI，选用 unovue 维护的 Vue 版。对话页没有引入 React、AI SDK 或额外的模型传输层。

## 上游版本与许可

固定使用 [unovue/shadcn-vue 的 834601f3](https://github.com/unovue/shadcn-vue/tree/834601f3d2dc8ac892d6a6966e00f1711051c706/apps/v4)。[MIT 授权文本](../apps/web/public/shadcn-vue-LICENSE.txt) 随 Web 资源分发。注册表来自 [new-york-v4](https://github.com/unovue/shadcn-vue/tree/834601f3d2dc8ac892d6a6966e00f1711051c706/apps/v4/public/r/styles/new-york-v4)，源文件可在[上游 ui 目录](https://github.com/unovue/shadcn-vue/tree/834601f3d2dc8ac892d6a6966e00f1711051c706/apps/v4/registry/new-york-v4/ui) 查看。

下表中的示例主要来自[同一版本文档](https://github.com/unovue/shadcn-vue/tree/834601f3d2dc8ac892d6a6966e00f1711051c706/apps/v4/content/docs/ai-elements)的 Usage 部分。基础组件在 `apps/web/src/components/ui/`，示例与应用的连接代码在 `apps/web/src/components/ai-elements/`。

| 上游示例 | 复制的注册表组件 | Faber 中的使用方式 |
| --- | --- | --- |
| chat.md | message-scroller | Conversation.vue 和 chat/ChatView.vue 使用 Provider、Viewport、Content、Item、Button 和滚动逻辑。按对话切换，按轮次注册锚点。 |
| message.md | message、bubble | Message.vue 保留附件、Markdown、复制和重新生成。 |
| reasoning.md、tool.md、task.md | trace | Trace.vue 复用可折叠结构。Reasoning.vue 显示思考状态、耗时和可用的用量信息。Tool.vue 和 Task.vue 绑定单次调用和相邻的同类调用。没有计划事件时不生成计划。 |
| terminal.md、tool.md | code-block | Terminal.vue 和 Tool.vue 展示经过筛选、有长度限制的纯文本。未启用 HTML 高亮。 |
| confirmation.md | item、code-block | Confirmation.vue 将 Item 和 ItemActions 放在 Reka 对话框中。保留焦点管理、请求 ID、授权范围、失败重试和会话授权条件。历史记录使用只读 Item。 |
| prompt-input.md | input-group | PromptInput.vue 使用 InputGroup、Addon 和 Button，保留支持插件提及、附件和粘贴的现有编辑器。组件目录命名为 chat-input-group，避免覆盖其他页面的 input-group。 |
| model-selector.md | dropdown-menu、input-group | ModelSelector.vue 复制演示文件的两段菜单。模型按服务商分组，思考选项由当前模型决定。 |

## Model Selector

[Vue 文档](https://www.shadcn-vue.com/docs/ai-elements/model-selector)给出的安装命令是 `npx shadcn-vue@latest add dropdown-menu input-group`。这里选用了固定版本的注册表文件，避免覆盖 Faber 其他页面的表单组件。

[ModelSelectorDemo.vue](https://github.com/unovue/shadcn-vue/blob/834601f3d2dc8ac892d6a6966e00f1711051c706/apps/v4/components/demo/ModelSelectorDemo.vue) 中从第一个 DropdownMenu 到第二个 DropdownMenu 结束的模板复制到 [ModelSelector.vue](../apps/web/src/components/ai-elements/ModelSelector.vue)。保留模型在前、思考程度在后的顺序，含 Trigger、InputGroupButton、Content、Group、Label、Separator、RadioGroup 和 RadioItem。外层 InputGroup 与底部 Addon 由 PromptInput 提供。

Faber 以服务商 ID 和模型名绑定已选项，同名模型在按钮上显示服务商。示例静态数组替换为实际模型和国际化选项。只有当前选中的模型会查询思考能力，切换后忽略旧响应。Ollama 明确不支持思考时提供默认和关闭两项，未返回能力的兼容端点保留手动选择。最终请求由现有 Pi 适配器发送，服务端仍独立校验。默认不传 reasoning_effort。

## 复现与核对

在 Faber 仓库根目录执行以下命令。上游目录只需准备一次。

```sh
git clone --no-checkout https://github.com/unovue/shadcn-vue.git /tmp/faber-shadcn-vue
git -C /tmp/faber-shadcn-vue checkout --detach 834601f3d2dc8ac892d6a6966e00f1711051c706
node scripts/shadcn-vue.mjs /tmp/faber-shadcn-vue
```

[复制脚本](../scripts/shadcn-vue.mjs) 默认只读。它先核对八份注册表 JSON 和 LICENSE 的 SHA-256，再逐个比对 49 个本地组件及辅助文件和许可文本。它还校验 ModelSelectorDemo.vue 的 SHA-256 和两段菜单的组件标签顺序。此检查不覆盖应用数据绑定和样式。需要重新生成基础组件时，确认这些文件没有需要保留的本地编辑，再执行以下命令。

```sh
node scripts/shadcn-vue.mjs /tmp/faber-shadcn-vue --install
npm run check
```

脚本仅复制使用的导出，重定向路径到本地 cn、Button 和 Collapsible，适配图标按钮尺寸、严格可选属性、无障碍属性透传和 UnoCSS 的长行折行。项目使用 Vue 3.5.43、Reka UI 2.10.1，直接声明现有的 @vueuse/core 14.4.0。Vite 与 Vue 类型检查共用 typescript-sfc 6.0.2 来解析导入的组件类型，项目其余部分继续使用 TypeScript 7。
