# Faber

English · [简体中文](README.md)

**Faber is a desktop AI workspace for reviewing documents, writing code, and working in your browser and desktop apps with your permission.**

Choose a project folder and connect a local or cloud model to start working in Faber. If you prefer ChatGPT or Claude on the web, you can also use Faber to give them access to the tools you approve.

[Download Faber](https://github.com/HideInMatrix/Faber/releases/latest) · [User guide in Chinese](docs/user-guide.zh-CN.md)

## Start with a task

| Task | Try asking Faber |
| --- | --- |
| Compare documents | “Compare these two quotes by price, delivery date, and scope of work. Flag anything I need to confirm.” |
| Analyze data | “Chart monthly sales from this spreadsheet and highlight the three months with the biggest changes.” |
| Work on a project | “Find out why the tests are failing. Tell me which files you plan to edit and wait for my approval before making changes.” |
| Browse the web | “Find the return policy for this product. Put the conditions and links to the original sources in a table.” |
| Use a desktop app | “Open Calculator, add 1,230 and 2,345, and leave the window open.” |

## Working in Faber

- **Bring your files into the conversation.** Click **+** to attach documents, spreadsheets, or images. Review charts, code, and static web page previews in chat. Edit a message to get a new response.
- **Pick up where you left off.** Faber organizes conversations by project folder. Search by message or filename. Enable project memory to carry project conventions into new chats.
- **Choose your tools.** Enable the tools you need under **Plugins**. Models that support tool use can select an enabled plugin for the task. Type `@` to choose one yourself.
- **Follow the work and take over.** Expand an activity to see what the AI did. During desktop tasks, you can watch the live view and stop control when needed.

## Download and install

Choose the installer for your computer from the [latest release](https://github.com/HideInMatrix/Faber/releases/latest).

| System | Installation |
| --- | --- |
| macOS · Apple silicon (M series) | Open the file ending in `aarch64.dmg` and drag Faber to Applications |
| macOS · Intel | Open the file ending in `x64.dmg` and drag Faber to Applications |
| Windows · 64-bit | Run the installer ending in `-setup.exe` or `.msi` |
| Ubuntu / Debian · 64-bit | Open the `.deb` file with your system’s software installer |

Check for updates under **About**. Desktop control on Linux requires an X11 session.

## Your first chat

1. Open **Model providers** and click **Add provider**. Connect and enable your existing local Ollama installation or a cloud model service.
2. Click **New** in the sidebar. Choose a model, working folder, and permission mode below the message box. We recommend **Ask for approval** for your first task.
3. Describe the task and press Enter. While the AI replies, you can type a follow-up and click the arrow or press Enter to queue it.

**You can chat without starting Runtime.** To work in a browser where you’re already signed in, open **Browser connection** under **Plugins**. Follow the instructions to install the [Faber browser extension](https://chromewebstore.google.com/detail/faber/ninapmjihifjbcfigcbhnddnlbakgoji?hl=en) and choose which sites it can access.

## Connect a web AI app

Open **Runtime**, choose the working folder to share, and follow the prompts to set up the connection and authorization password. Save your settings and click **Start**. Add the connection URL to a web AI app that supports custom connections and authorize access. See the [user guide in Chinese](docs/user-guide.zh-CN.md) for detailed steps.

Chat and Runtime remember their working folders and permissions separately. Switching pages leaves an active connection running. To end it, return to **Runtime** and click **Stop**.

## Permissions and privacy

- **Ask for approval** lets you review actions that require permission. With **AI-assisted approval**, the current chat model reviews requests and asks you when it cannot decide. Use **Full access** only for tasks and environments you trust.
- Faber stores conversations and attachments on your computer. Check for private material before sharing a project folder. When you use a cloud model, your chosen provider receives the messages, attachment content, and tool results needed for the task.

## Acknowledgments

[Pi Agent](https://github.com/earendil-works/pi)
