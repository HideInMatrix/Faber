# Faber

English · [简体中文](README.md)

Faber, Latin for “craftsman,” helps AI move beyond conversation and get real work done.

## What it does

Chat with a local model through Ollama or connect a web-based AI to local tools through MCP.

To use Ollama for local chat, start it, download a model with `ollama pull qwen3:1.7b`, and add an Ollama provider in **Settings → Model providers**. Choose **Chat** at the top of the sidebar and select a model. **Chat** and **Runtime** save their working directories and permission settings separately. With AI-assisted approval, the current chat model reviews each operation that needs approval. Faber asks you when the review fails or the decision is unclear. Runtime requests manual approval for external MCP calls without a verified model. Select thinking effort in the composer when the model supports it. Models that support tool calls can discover enabled plugins while Runtime and the tunnel are stopped. Use **+** to attach files or select a plugin. Attachment contents are sent to the selected model. Faber stores transcripts and attachments under `.faber/chat/<thread-id>/` and the search index in `.faber/chat/history.sqlite`. Open the original workspace once to import older chats before moving it. Include the hidden `.faber/` directory when moving your workspace and exclude it when sharing the project.

For web-based AI clients, Faber offers these features.

- **Files and commands**: read and write files in your working directory and run shell commands according to your approval settings.
- **Extensions**: add MCP services and Skills through the Pi plugin system.
- **Public connectivity**: connect web MCP clients through Cloudflare Tunnel or other network providers, with OAuth authentication and tool approvals.

Opening the app only loads settings. MCP and the tunnel run only after you click **Start**.

## Features

- **Web AI, local execution**: connect web AI reasoning to local files, commands, and tools through MCP, without deploying a local model.
- **Computer Use**: built-in desktop and browser control lets AI operate your computer after you enable it and grant the required system permissions.
- **Flexible extensions**: manage MCP services, Skills, and Pi plugins to assemble the tools each task needs.
- **Multiple connection options**: use Cloudflare Tunnel, ngrok, FRP, or Tailscale Funnel to connect compatible web MCP clients with OAuth authorization. Install and update the managed ngrok and frpc CLIs from About. FRP still needs a server and client configuration. Tailscale uses the installed system client; install and sign in through the official client first.
- **Configurable approvals**: choose approval for each request, automatic file-change approval, or full access. You control when Runtime starts and stops, with status and logs available in the app.
- **Ready to use, bilingual interface**: macOS, Windows and Linux installers bundle runtime dependencies, with Chinese/English switching, automatic update checks, and manual installation confirmation.

## Installation

Download the **installer** for your computer from [GitHub Releases](https://github.com/HideInMatrix/Faber/releases/latest):

| Platform | Download and install |
| --- | --- |
| macOS · Apple Silicon (M series) | Download `aarch64.dmg`, open it, and drag the app to Applications. |
| macOS · Intel | Download `x64.dmg`, open it, and drag the app to Applications. |
| Windows · x64 | Download `*-setup.exe` or `.msi` and run the installer. |
| Ubuntu / Debian · amd64 | Download the `.deb` and install with `sudo apt install ./filename.deb`. |

You do not need to install Node.js, Rust, or Python separately. The Cloudflare client is bundled. Linux is distributed only as an amd64 DEB for Ubuntu and Debian. Computer Use requires a local X11 desktop session; Wayland is not supported.

Getting started:

1. Open the app, configure your working directory, OAuth password, and network provider, then save and click **Start**.
2. Add the displayed MCP URL to a web MCP client that supports CIMD or DCR OAuth and complete authorization.

When you click **Start**, Faber creates or reuses `.faber/` in the selected working directory. Pi uses `.faber/pi/` and project memories are stored in `.faber/memory.jsonl`. App settings and credentials remain in the existing local configuration.

**Automatic project memory** is on by default. Faber guides the web AI to find earlier project conventions, decisions, and handoffs and to save brief summaries of confirmed details it can reuse. The tools only access the current project. Stop Runtime to change the setting. Turning it off keeps existing memory. The web client determines whether to follow the guidance or require approval for a tool call.

macOS installers use a long-lived self-signed certificate and are not notarized by Apple. Windows installers are not Authenticode-signed. If your system blocks the app, verify the download source before following the system’s instructions to allow it to run.

On macOS and Windows, the app checks for updates automatically; confirm installation on the **About** page. `.app.tar.gz`, `latest.json`, and checksum files are for updates or verification, not first-time installation.

**About** also shows the version of the Cloudflare Tunnel (cloudflared) executable currently in use, with separate checks and installation of official stable updates. Stop Runtime and the tunnel before updating. Downloads must pass the official SHA-256 and executable version checks before activation; the next tunnel start uses the update without restarting the app. Updates are stored in `components/cloudflared/` beside the runtime configuration, leaving the signed application bundle untouched. Failed downloads or validation leave the original component in place. Custom executable paths must be updated manually.

## Computer Use

Go beyond reading and writing files: let AI operate your desktop and browser through built-in Computer Use.

1. Stop Runtime and enable **Computer Use** on the **Plugins** page.
2. On macOS, click **Configure permissions**, follow the prompts to grant Accessibility and Screen Recording permissions, then recheck the permission status. On Windows, use an interactive desktop session. On Linux, use a non-root X11 desktop with AT-SPI enabled.
3. For the browser channel, expand **Browser connection**, choose **Use current browser (recommended)** and Chrome / Edge, then click **Prepare browser extension**. Follow the instructions to load the unpacked extension; it connects automatically once installed. Save the configuration. Browser restarts and unexpected disconnects reconnect automatically, and the extension shows connection status and failures. This mode reuses the current browser and sign-in state, operates within the target tab without moving the system pointer or taking other windows' focus, and provides visible control indicators and stop/disconnect controls. Initial extension loading is manual; it is not listed in an extension store.
4. Websites are unrestricted by default; enable the website restriction and fill in its list if needed. Managed separate windows and CDP attach mode remain available, and existing configurations retain their saved mode. Managed mode keeps dedicated sign-in data in private application storage; saving its configuration or starting Runtime does not open the managed window.
5. Start Runtime and call the tools through an authorized MCP client. Control actions follow your current approval policy.

Enabling Computer Use does not automatically start Runtime or a tunnel. Stop Runtime before changing the toggle or browser configuration.

## Importing Skills

Open **Plugins → Skills → Add Skill** while Runtime is running or stopped, select a local directory or `SKILL.md`, then scan and select the documents to import. Each document gets an independent configuration: its ID defaults to the folder name, while the Skill keeps its document's `name`. Each can be toggled or removed separately; a single source ID for the entire root directory is no longer required.

Already configured files (including disabled entries) are skipped, and conflicting Skill names are marked in the preview. Compatibility warnings do not block other documents. Existing directory sources offer **Split directory**: confirmation replaces that reference with the selected independent entries; cancelling leaves it unchanged. Import only saves file references: it does not copy, delete or execute original files, or automatically load unconfigured global directories.

## Discovering and connecting capabilities

Use `capabilities_search` with a natural-language task to search configured MCP services and model-invocable Skills together. The result includes exact IDs, live availability and next steps. Search never starts a process or executes a business tool. Read a matched Skill through the returned `skills_read` arguments.

New external MCP connections default to **On demand**; existing configurations retain **With Runtime**. Add an optional purpose description so a service can be found before its first connection. Successful tests and connections cache tool summaries beside the configuration in `.mcp-catalog.json`, bound to the connection identity without storing configuration credentials, addresses or startup arguments. Offline metadata is not callable.

For an available connection hint, call `mcp_connect` with the returned `mcp:service_id`. Concurrent requests share initialization and connected sessions are reused. The response contains original tool names, full schemas and `schema_revision`. Call `mcp_call` with the exact service ID, tool name, revision and business arguments. This gateway validates the current target and follows its actual approval policy without reconnecting or replaying calls.

While Runtime is running, add, edit, remove, connect, pause or resume an external service from Plugins. Pausing revokes tools and cancels connections/retries; AI cannot resume a user-paused service. Resume it explicitly in Faber. Pauses last for the current Runtime session; a full stop/start reapplies the saved startup mode. Built-in Computer Use retains its existing startup and permission flow.

## MCP tool names

External MCP tools retain their original server-provided names, such as `computer_act` and `lanhu_get_design_overview`. Faber adds no service prefix, truncation or hash suffix. Each service has its own tool names. Different services can offer the same tool without changing the top-level tool list.

After upgrading from older versions, stop and restart Runtime, then refresh the MCP client's tool list or reconnect the existing plugin. The server URL, OAuth authorization and upstream tools do not need changes. Fixed calls written with the old tool names must use the original names instead.

## Interface language

The interface defaults to Chinese. Choose **English** from the language dropdown at the bottom of the sidebar menu. Your choice is remembered on this computer. Changing the language does not start or stop Runtime, or change your working directory, credentials, or approval settings.

Only interface text is localized. Logs, third-party responses, and your input remain unchanged.

## Open-source acknowledgments

- [Pi Agent](https://github.com/earendil-works/pi)

### Networking and startup diagnostics

Faber no longer provides application-level HTTP proxy settings, proxy health routes or an authorization connection test. Tunnels, authorization metadata and public health checks use their respective default network paths. System routing and the user's proxy rules determine the actual egress. Enabling a system HTTP proxy does not guarantee that cloudflared or Node.js requests use it; configure routing and DNS rules in the proxy client when using TUN.

Startup errors identify the failed stage. Cloudflare diagnostics distinguish credential rejection, Fake-IP, DNS, certificate validation, TLS handshake and connectivity failures. HTTP/2 uses TCP 7844; QUIC uses UDP 7844. Check the selected protocol and its network path rather than treating one failed TCP/UDP pre-check as proof that both protocols are unavailable.

A connected tunnel followed by failed public service validation points to a later stage: check the public domain, origin forwarding address and port, access policies, or an old service instance. Details are retained in runtime logs. Individual health checks still have a 10-second deadline, with a 30-second interval while running.

Legacy `outbound_proxy`, `health_route` and their environment variables are ignored; saving removes the old fields. External URL remains removed. Old presets load as an unstarted Cloudflare Quick Tunnel draft, clearing their former public URL and provider-specific options without rewriting the original file until saved. Public tunnels still require an OAuth password or static token.

### Development directories

- `scripts/`: build, packaging, publication and release validation tools.
- `scripts/diagnostics/`: manual Windows freeze diagnostics and Ollama and MCP integration checks.
- `tests/`: local-only automated tests, ignored by Git. Test results and collected evidence are not committed either.

`npm run check` runs type checks, the frontend build and distribution boundary validation without local test files. Developers who retain the local tests can use `npm run test:local`, which builds the service before running them. Fresh clones do not include the tests directory. CI retains build, release provenance, signing, distribution boundary and vulnerability checks, without running local-only tests.

The root and `apps/daemon` pin the same Computer Use version so npm applies the Zod security override across workspace dependencies. Update both pins when upgrading the package; source boundary validation checks that they agree.

See [Build and release validation](docs/packaging.md) (Simplified Chinese) for current build inputs, CI triggers and required validation files.

For an unresponsive Windows desktop, manually run `powershell -NoProfile -File .\scripts\diagnostics\diagnose-windows-freeze.ps1 -DurationSeconds 1800` on Windows. Samples are written to `.local/diagnostics/`. The collector does not inject desktop input, take screenshots, terminate processes or upload data; collecting samples does not establish the root cause.
