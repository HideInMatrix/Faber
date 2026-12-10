# ngrok 使用教程

1. 打开 [ngrok Dashboard](https://dashboard.ngrok.com/)，注册并登录账号。
2. 在左侧菜单点击 **Your Authtoken**，复制 Authtoken。
3. 点击 **Domains**，复制 ngrok 分配的域名。
4. 打开 Faber，在「关于」页面点击 ngrok 的下载图标，从官网安装组件。
5. 在「Runtime → 网络与认证」中配置：
   - 网络方案：ngrok
   - 公网域名：填写分配的域名，带上 `https://`。
   - Auth Token：粘贴刚才复制的 Authtoken。
   - OAuth 密码：设置自己的授权密码。
6. 点击「保存」和「启动」。运行成功后，复制「MCP 连接地址」，即可用于连接 AI 客户端。
