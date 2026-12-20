<p align="center"><img src="src/mark.svg" width="82" height="82" alt=""></p>
<h1 align="center">Local AI Desk</h1>
<p align="center">A local workspace for questions, document review and project decisions.<br>Built by <a href="https://github.com/NewWorldSolution">NewWorldSolution</a> · Preview 1.8</p>

[Download the source ZIP](https://github.com/NewWorldSolution/local-ai-mac/archive/refs/heads/main.zip) · [Try the example](examples/open-studio/) · [Explore the design](docs/ARCHITECTURE.md) · [MIT License](LICENSE)

Local AI Desk helps you check an answer against your own documents. Attach two files, choose which passages the model sees, then compare answers side by side. Keep the decision in a project with its notes, tasks and saved conversations.

## Try it without a model

[![Fictional workshop example. The room has 60 seats but two hosts can cover only 40 of the 48 guests. Eight must wait.](examples/open-studio/preview.svg)](examples/open-studio/)

**Can all 48 guests come to Open Studio?** One note gives the room size. The other sets a limit per host. Check whether your model notices both limits.

1. Extract the [source ZIP](https://github.com/NewWorldSolution/local-ai-mac/archive/refs/heads/main.zip) and open `examples/open-studio/index.html` in your browser. This standalone calculator needs no installation, account or model.
2. Confirm the third host or change the number of guests. Watch how many places become available.
3. [Give the two notes to a local model](examples/open-studio/#ask-your-own-model). Compare its answer and citations with the calculation. The calculator shows the expected result, independent of any model.

## Run Local AI Desk

**Public edition limits** — The Mac app has no OS sandbox for the worker or engine, no app-level encryption at rest and no hardened runtime. Selected launch restrictions do not isolate an entire process. The portable edition runs a local web server and stores records without app-level encryption. Use fictional or non-sensitive data.

**Avoid the old portable ZIP from preview.2.** The file was named `Local-AI-Desk-Windows-Linux-preview.zip`. Its browser launch address included an access key that could appear in process arguments. Stop that launcher before using the current source. Keep your saved data. Preview.3 uses a one-time terminal code.

Use the extracted source above, or clone the public project with `git clone https://github.com/NewWorldSolution/local-ai-mac.git`. Start in the folder containing this README.

| Platform | Requirements | Start from source |
| --- | --- | --- |
| [Mac](docs/MAC.md) | macOS 14+, Apple silicon or Intel, Python 3.9+, Xcode or Command Line Tools with a macOS 14+ SDK | Run `bash build.sh`, then open `build/Local AI Mac.app`. |
| [Windows](docs/PORTABLE.md#windows) | Python 3.10+ with SQLite, desktop browser | Open **Start Windows.cmd**. |
| [Linux](docs/PORTABLE.md#linux) | Python 3.10+ with SQLite, desktop browser | Run `sh start-linux.sh`. |

For a first look, open **Help** or type `/help`. To chat, install Ollama and a local chat model separately. Start with a small model and 8K context. The Mac app starts its own service. On Windows and Linux, keep Ollama running, enter the terminal’s one-time code in the local tab within three minutes and keep the terminal open.

**Preview status** — This is the public 1.8 Preview 3 source. The Mac build uses a local ad hoc signature and has no Apple notarization. Windows and Linux support is experimental. Live model performance and platform launches still need testing.

[Packaging notes](docs/RELEASE-1.8-preview.3.md) list the planned files for `v1.8.0-preview.3` as `Local-AI-Mac-1.8-preview.3.zip` and `Local-AI-Desk-Windows-Linux-1.8-preview.3.zip`. These are package names only. Use the source ZIP above.

## Start with a task

| I want to… | Try this |
| --- | --- |
| Find out what I can do | Open **Help** or enter `/help`. Search for a task, inspect active instructions or try an example without starting a model. |
| Compare answers | Choose **Compare** and set a different model or thinking mode on each side. Both receive the same fresh prompt, one at a time. |
| Check a document | Use **+ → Attach files** or **Add folder**. Open **Library**, search for a phrase and pin the passages that matter. Review the labels under the answer. |
| Return to a project | Add a goal, instructions, notes and tasks. Save a chat in that project, then search or pin it for later. |
| Reuse an assistant | Choose an agent, use a skill or import `CLAUDE.md` or `SKILL.md`. Review the text and apply it to one message, the session or the project. |
| Work through a long conversation | Use **Compact** to draft a summary, choose how much recent history to keep and review it before accepting. You can restore the full history. |
| Continue in another tool | Use `/prepare-codex-prompt` or `/prepare-claude-prompt`. Review the draft before copying it yourself. |

## Which features differ?

| | Mac | Windows and Linux |
| --- | --- | --- |
| Interface | Native macOS window | Local browser tab and Python launcher |
| Models | Ollama plus optional experimental engines | Local Ollama chat models |
| Read-only sources | File and folder picker, path entry and drag and drop | Browser file and folder picker, drag individual files |
| Documents | Text, code, Markdown, CSV, TSV, DOC, DOCX, RTF, XLSX and selectable PDF text with Poppler | UTF-8 text, code, Markdown, CSV, TSV and structured text |
| Export | Markdown, PDF and Word | Markdown download |

## What stays on your device

- The app has no hosted chat service or GitHub sync. The repository and release packages contain no user workspaces, model weights or personal device settings.
- Chat saving and draft recovery are optional. Saved chats, projects and instructions are stored locally without app-level encryption. Check your backup, sync and browser settings before using sensitive information.
- Connected folders are read-only. Source indexes stay in memory. Questions, approved summaries, answers and citation labels may preserve information from a source after you revoke access.
- Imported Markdown is editable instruction text. It cannot grant permissions or execute a command. Treat documents as untrusted input and check citations before relying on an answer.
- Review [Ollama’s local-only settings](https://docs.ollama.com/faq) before use. Installing software or acquiring models separately may need internet access.

## Inside the project

The Mac window and document reader are written in Objective-C. The Windows and Linux launcher uses the Python standard library and SQLite. Both editions share the same HTML, CSS and JavaScript for chat, projects, agents and the searchable workflow guide.

- [How the app uses documents](docs/ARCHITECTURE.md) · [Designing a safe recovery test](docs/ARCHITECTURE.md#design-exercise-for-contributors) · [Run the checks](docs/ARCHITECTURE.md#reproduce-the-checks)
- [Mac build and engine notes](docs/MAC.md#build-from-source)
- [Windows and Linux setup, storage and troubleshooting](docs/PORTABLE.md)
- [Shared interface and Mac source](src/) · [Portable service and browser integration](portable/)

If reporting a problem, include the platform, app version and a small fictional example. Keep private prompts, documents, screenshots and launcher links out of public issues.

## License

The project code uses the [MIT License](LICENSE) under NewWorldSolution. Separate models, runtimes and tools retain their own licenses.
