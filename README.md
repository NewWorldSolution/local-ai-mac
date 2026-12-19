<p align="center"><img src="src/mark.svg" width="82" height="82" alt=""></p>
<h1 align="center">Local AI Desk</h1>
<p align="center">A local workspace for questions, document review and project decisions.<br>Built by <a href="https://github.com/NewWorldSolution">NewWorldSolution</a> · Preview 1.8</p>

Ask two models the same question, check the passages behind an answer and keep the result with your project. You choose which chats to save and which files the assistant can read. The app runs on your computer and uses models you install separately.

**Public edition limits** — The Mac app has no OS sandbox for the worker or engine, no app-level encryption at rest and no hardened runtime. Selected launch restrictions do not isolate an entire process. The portable edition runs a local web server and stores records without app-level encryption. Use fictional or non-sensitive data.

## Choose a download

**Avoid the old portable ZIP from preview.2.** The file was named `Local-AI-Desk-Windows-Linux-preview.zip`. Its browser launch address included an access key that could appear in process arguments. Stop that launcher before using the corrected package. Keep your saved data. Preview.3 uses a one-time terminal code.

[Preview 3 release notes](docs/RELEASE-1.8-preview.3.md). Download links below become available when the owner publishes the release.

| Platform | Download | What to do next |
| --- | --- | --- |
| macOS 14+ | [Mac app ZIP][mac] | [Set up the native app](docs/MAC.md) on Apple silicon or Intel. |
| Windows | [Windows & Linux ZIP][desktop] | Extract all files, then open **Start Windows.cmd**. [Windows setup](docs/PORTABLE.md#windows) |
| Linux | [Windows & Linux ZIP][desktop] | Extract the ZIP, then run `sh start-linux.sh` in the extracted folder. [Linux setup](docs/PORTABLE.md#linux) |

**You need Python, Ollama and a local chat model.** The app does not download weights. Windows and Linux share one package that opens a tab in your browser and connects to Ollama on your machine. Keep Ollama running on those systems. The Mac app starts a separate local service.

**Preview status** — The Mac build has a verified ad hoc signature and has not been notarized by Apple. The Windows and Linux launchers are experimental. Interactive workflows, model compatibility and performance still need testing on each platform. [Release files and checksums][release]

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

- [Mac build and engine notes](docs/MAC.md#build-from-source)
- [Windows and Linux setup, storage and troubleshooting](docs/PORTABLE.md)
- [Shared interface and Mac source](src/) · [Portable service and browser integration](portable/)

If reporting a problem, include the platform, app version and a small fictional example. Keep private prompts, documents, screenshots and launcher links out of public issues.

[mac]: https://github.com/NewWorldSolution/local-ai-mac/releases/download/v1.8.0-preview.3/Local-AI-Mac-1.8-preview.3.zip
[desktop]: https://github.com/NewWorldSolution/local-ai-mac/releases/download/v1.8.0-preview.3/Local-AI-Desk-Windows-Linux-1.8-preview.3.zip
[release]: https://github.com/NewWorldSolution/local-ai-mac/releases/tag/v1.8.0-preview.3

## License

The project code uses the [MIT License](LICENSE) under NewWorldSolution. Separate models, runtimes and tools retain their own licenses.
