// /authorize 授权页：构成主义版式 + 流动背景。
// 这是输入密码的页面，只使用内联 SVG 与 CSS，不加载脚本、字体或任何外部资源。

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

// [路径, 颜色类, 周期秒, 起始偏移秒]
const STREAMS: readonly (readonly [string, "c" | "r" | "p", number, number])[] = [
  ["M-40 790H190L420 560H640L800 400H1480", "c", 7, 0],
  ["M-40 842H300L520 622H900L1090 432H1480", "p", 11, -4],
  ["M140 -40V120L420 400V470", "c", 6, -2],
  ["M1480 110H1120L930 300H700L530 470H420", "r", 8, -5],
  ["M1480 760H1230L1060 590H720L600 470H420", "c", 9, -3],
  ["M760 940V800L950 610H1260L1480 390", "r", 10, -7],
  ["M520 -40L700 140H1010L1180 -30", "c", 8, -1],
];

const BACKGROUND = `<svg class="field" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
<defs><pattern id="grid" width="56" height="56" patternUnits="userSpaceOnUse"><path d="M56 0H0V56" fill="none" stroke="#35d6e8" stroke-opacity=".13"/></pattern></defs>
<g transform="rotate(-12 720 450)"><rect class="grid" x="-400" y="-400" width="2300" height="1750" fill="url(#grid)"/></g>
<path fill="#05070f" d="M-60 610L760 900H-60ZM960 -40H1070L1480 370V520Z"/>
<g class="art">
<circle cx="420" cy="470" r="208" fill="#efe8d8"/>
<path class="wedge" fill="#d62b1c" d="M-90 150L486 486L-90 424Z"/>
<circle class="orbit a" cx="420" cy="470" r="262" fill="none" stroke="#efe8d8" stroke-width="9" stroke-dasharray="2 18"/>
<circle class="orbit b" cx="420" cy="470" r="320" fill="none" stroke="#35d6e8" stroke-width="2" stroke-dasharray="330 90 40 90"/>
</g>
<path fill="#d62b1c" d="M620 735L900 650L912 690L632 775Z"/>
<path fill="#efe8d8" d="M170 205L390 92L396 104L176 217ZM655 755L850 696L854 708L659 767Z"/>
${STREAMS.map(([d, tone, seconds, delay]) => `<path class="rail ${tone}" d="${d}"/><path class="pulse ${tone}" pathLength="1000" style="animation-duration:${seconds}s;animation-delay:${delay}s" d="${d}"/>`).join("")}
</svg>`;

const STYLE = `
*{box-sizing:border-box}
html{background:#0a1024}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;align-items:center;justify-items:center;padding:32px 16px;color:#141210;font:14px/1.55 "Bahnschrift","DIN Alternate","Roboto Condensed","PingFang SC","Microsoft YaHei","Noto Sans CJK SC",system-ui,sans-serif}
.field{position:fixed;inset:0;width:100%;height:100%;pointer-events:none}
main{position:relative;width:100%;max-width:470px}
@media(min-width:980px){main{justify-self:end;margin-right:8vw}}
.card{display:grid;grid-template-columns:46px minmax(0,1fr);background:#efe8d8;box-shadow:14px 14px 0 #d62b1c;overflow-wrap:anywhere;animation:enter .6s cubic-bezier(.2,.8,.2,1) both}
.spine{grid-row:1/3;background:#141210;color:#efe8d8;writing-mode:vertical-rl;transform:rotate(180deg);display:flex;align-items:center;justify-content:space-between;padding:20px 0;font-size:17px;font-weight:800;letter-spacing:.34em}
.spine::after{content:"";width:14px;height:14px;background:#d62b1c}
header{position:relative;overflow:hidden;background:#d62b1c;color:#fff8e8;padding:28px 24px 44px;clip-path:polygon(0 0,100% 0,100% 68%,0 100%)}
header::after{content:"";position:absolute;right:-34px;top:-42px;width:104px;height:104px;border-radius:50%;background:#141210;box-shadow:0 0 0 9px #d62b1c,0 0 0 13px #fff8e8}
h1{position:relative;z-index:1;margin:0;font-size:clamp(27px,7.6vw,38px);line-height:1.15;font-weight:900;transform:rotate(-4deg);transform-origin:left bottom}
.body{padding:8px 24px 26px}
p{margin:0}
.request{font-size:15px;font-weight:700;padding-bottom:14px;border-bottom:4px solid #141210}
.request strong{display:block;font-size:25px;line-height:1.25;font-weight:900;margin-bottom:2px}
.fact{font-size:13px;padding:10px 0;border-bottom:1px solid #141210}
.warn{margin-top:14px;padding:11px 14px;background:#141210;color:#fff8e8;border-left:10px solid #d62b1c;font-size:13px}
.opt{display:flex;align-items:flex-start;gap:10px;margin-top:14px;font-size:13px;cursor:pointer}
.opt input{width:17px;height:17px;margin:2px 0 0;flex:none;accent-color:#d62b1c}
input[type=password],button{width:100%;font:inherit;font-size:16px;border:3px solid #141210;border-radius:0;padding:12px 14px;margin-top:16px}
input[type=password]{background:#fffaf0;color:#141210}
input::placeholder{color:#5d574c}
button{position:relative;overflow:hidden;margin-top:12px;background:#141210;color:#fff8e8;font-weight:900;letter-spacing:.3em;cursor:pointer;transition:background .15s}
button::after{content:"";position:absolute;right:0;top:0;bottom:0;width:58px;background:#d62b1c;clip-path:polygon(0 0,100% 50%,0 100%);transform:translateX(-10px);transition:transform .2s}
button:hover{background:#2c2823}
button:hover::after{transform:translateX(0)}
input:focus-visible,button:focus-visible{outline:3px solid #007f93;outline-offset:3px}
.grid{animation:drift 9s linear infinite}
.wedge{animation:push 6s ease-in-out infinite alternate}
.orbit{transform-origin:420px 470px}
.orbit.a{animation:spin 70s linear infinite}
.orbit.b{animation:spin 34s linear infinite reverse}
.rail,.pulse{fill:none;stroke:currentColor}
.rail{stroke-width:1.5;opacity:.24}
.pulse{stroke-width:5;stroke-dasharray:80 920;animation-name:flow;animation-timing-function:linear;animation-iteration-count:infinite}
.c{color:#35d6e8}.r{color:#ff4632}.p{color:#efe8d8}
@keyframes flow{from{stroke-dashoffset:1000}to{stroke-dashoffset:0}}
@keyframes drift{to{transform:translate(56px,56px)}}
@keyframes push{to{transform:translate(38px,16px)}}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes enter{from{opacity:0;transform:translateY(20px)}}
@media(max-aspect-ratio:3/4){.art{transform:translate(609px,-198px) scale(.55)}}
@media(max-width:520px){body{padding:20px 12px}.card{grid-template-columns:30px minmax(0,1fr);box-shadow:8px 8px 0 #d62b1c}.spine{font-size:12px}header::after{width:76px;height:76px;right:-34px;top:-34px}header{padding:22px 18px 38px}.body{padding:6px 18px 22px}}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`;

export function renderAuthorizePage(view: AuthorizePageView): string {
  const clientHost = view.metadataHost
    ? `<p class="fact">客户端元数据域名：${escapeHtml(view.metadataHost)}</p>`
    : `<p class="fact">客户端名称由注册方提供，仅授权你信任的客户端。</p>`;
  const warning = view.loopbackRedirect
    ? `<p class="warn">回调位于本机。客户端名称并不证明本机程序身份，仅授权你刚刚启动的可信客户端。</p>`
    : "";
  const duplicateOption = view.duplicateCount
    ? `<label class="opt"><input type="checkbox" name="replace_existing" value="1" checked><span>替换此域名下已有的 ${view.duplicateCount} 条同名客户端凭证（同一账号重新授权建议保持勾选；多账号共用时可取消）</span></label><input type="hidden" name="replace_existing_present" value="1">`
    : "";
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="only light"><title>授权 MCP</title><style>${STYLE}</style></head><body>${BACKGROUND}<main><form class="card" method="post" action="${escapeHtml(view.action)}"><div class="spine" aria-hidden="true">FABER RUNTIME</div><header><h1>授权 MCP 客户端</h1></header><div class="body"><p class="request"><strong>${escapeHtml(view.clientName)}</strong> 请求访问本机 Pi 工具。</p>${clientHost}<p class="fact">授权回调：${escapeHtml(view.redirectUri)}</p>${warning}${duplicateOption}<input type="password" name="password" autocomplete="current-password" placeholder="OAuth 密码" aria-label="OAuth 密码" required><button type="submit">授权连接</button></div></form></main></body></html>`;
}
