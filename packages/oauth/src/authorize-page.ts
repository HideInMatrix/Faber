// /authorize 授权页：卡带未来主义控制台。
// 这是输入密码的页面，只加载同源的 /authorize/app.js（three.js 背景与图标），无外部资源；脚本失败时表单仍可提交。

export interface AuthorizePageView {
  readonly action: string;
  readonly clientName: string;
  readonly metadataHost: string | undefined;
  readonly redirectUri: string;
  readonly loopbackRedirect: boolean;
  readonly duplicateCount: number;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
  })[character] ?? character);
}

const STYLE = `
*{box-sizing:border-box}
html{background:#17130f;color-scheme:dark}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:28px 14px;color:#1c1a17;font:14px/1.6 "DIN Alternate","Bahnschrift","PingFang SC","Microsoft YaHei",system-ui,sans-serif}
.scene{position:fixed;inset:0;width:100%;height:100%;pointer-events:none}
main{position:relative;width:100%;max-width:460px;overflow-wrap:anywhere}
.deck{background:#c9c1a9;border-radius:6px 6px 22px 22px;padding:18px;box-shadow:inset 0 2px 0 #eee8d6,inset 0 -5px 0 #968e78,0 30px 70px #000b}
header{display:flex;align-items:center;gap:10px}
h1{margin:0;flex:1;font-size:21px}
i[data-icon]{display:inline-flex;flex:none;width:18px;height:18px}
.led{width:10px;height:10px;border-radius:50%;background:#ff5a1f;box-shadow:0 0 10px #ff5a1f}
.stripes{height:18px;margin:12px -18px;background:linear-gradient(#e4571f 0 6px,transparent 6px 8px,#e0a526 8px 13px,transparent 13px 15px,#2f6f6a 15px)}
.crt{background:radial-gradient(ellipse at 50% 30%,#33240f,#140f08 80%);color:#ffbd55;border:8px solid #2b2620;border-radius:14px;padding:14px 16px;font:13px/1.6 "SF Mono","Cascadia Mono",Consolas,"PingFang SC",monospace;text-shadow:0 0 6px #ff9d2e88}
p{margin:0}
.crt strong{display:block;font-size:20px}
.fact,.warn{display:flex;gap:10px;margin-top:10px}
.fact span,.warn span{min-width:0}
.warn{padding:10px 12px;background:#1c1a17;color:#ffd9a0;border-left:8px solid #e4571f;font-size:13px}
.opt{display:flex;gap:10px;margin-top:14px;font-size:13px;cursor:pointer}
.opt input{flex:none;width:18px;height:18px;margin:2px 0 0;accent-color:#e4571f}
.slot{display:flex;align-items:center;gap:10px;margin-top:14px;padding:0 12px;background:#f4eedb;border:3px solid #2b2620;border-radius:5px}
.slot:focus-within{outline:3px solid #2f6f6a;outline-offset:2px}
.slot input{flex:1;min-width:0;border:0;outline:0;background:none;color:#1c1a17;font:inherit;font-size:16px;padding:12px 0}
button{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;margin-top:14px;padding:14px;border:0;border-radius:5px;background:#e4571f;color:#1c1a17;font:inherit;font-size:17px;font-weight:800;cursor:pointer;box-shadow:inset 0 2px 0 #ff9466,0 6px 0 #8f300c}
button:hover{background:#f2662d}
button:active{transform:translateY(5px);box-shadow:0 1px 0 #8f300c}
button:focus-visible{outline:3px solid #2f6f6a;outline-offset:8px}
#toast{position:fixed;z-index:9;top:16px;left:50%;max-width:calc(100% - 28px);width:max-content;padding:10px 18px;background:#1c1a17;color:#ffbd55;border:2px solid #e4571f;border-radius:5px;opacity:0;visibility:hidden;transform:translate(-50%,-12px);transition:.2s}
#toast.show{opacity:1;visibility:visible;transform:translate(-50%,0)}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
`;

export function renderAuthorizePage(view: AuthorizePageView): string {
  const clientHost = view.metadataHost
    ? `<p class="fact"><i data-icon="globe"></i><span>客户端元数据域名：${escapeHtml(view.metadataHost)}</span></p>`
    : `<p class="fact"><i data-icon="globe"></i><span>客户端名称由注册方提供，仅授权你信任的客户端。</span></p>`;
  const warning = view.loopbackRedirect
    ? `<p class="warn"><i data-icon="warn"></i><span>回调位于本机。客户端名称并不证明本机程序身份，仅授权你刚刚启动的可信客户端。</span></p>`
    : "";
  const duplicateOption = view.duplicateCount
    ? `<label class="opt"><input type="checkbox" name="replace_existing" value="1" checked><span>替换此域名下已有的 ${view.duplicateCount} 条同名客户端凭证（同一账号重新授权建议保持勾选；多账号共用时可取消）</span></label><input type="hidden" name="replace_existing_present" value="1">`
    : "";
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>授权 MCP</title><style>${STYLE}</style></head><body><div id="toast" role="status" aria-live="polite"></div><main><form class="deck" method="post" action="${escapeHtml(view.action)}"><header><i data-icon="tape"></i><h1>授权 MCP 客户端</h1><span>Faber Runtime</span><span class="led"></span></header><div class="stripes"></div><div class="crt"><p><strong>${escapeHtml(view.clientName)}</strong> 请求访问本机 Pi 工具。</p>${clientHost}<p class="fact"><i data-icon="link"></i><span>授权回调：${escapeHtml(view.redirectUri)}</span></p></div>${warning}${duplicateOption}<div class="slot"><i data-icon="key"></i><input type="password" name="password" autocomplete="current-password" placeholder="OAuth 密码" aria-label="OAuth 密码" required></div><button type="submit"><i data-icon="power"></i>授权连接</button></form></main><script src="/authorize/app.js" defer></script></body></html>`;
}
