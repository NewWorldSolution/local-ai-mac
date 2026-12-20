# Local AI Desk for Windows and Linux

**Public edition limits** — The Mac app has no OS sandbox for the worker or engine, no app-level encryption at rest and no hardened runtime. Selected launch restrictions do not isolate an entire process. The portable edition runs a local web server and stores records without app-level encryption. Use fictional or non-sensitive data.

[Download the source ZIP](https://github.com/NewWorldSolution/local-ai-mac/archive/refs/heads/main.zip) and extract it. Run the launcher from the folder containing the README. `Local-AI-Desk-Windows-Linux-1.8-preview.3.zip` is the planned package name for `v1.8.0-preview.3`.

This preview opens in a current desktop browser. It needs Python 3.10 or later with SQLite support. It uses the Python standard library, so no additional Python packages are needed. You can use Help and manage projects without loading a model.

**Avoid the old portable ZIP from preview.2.** The file was named `Local-AI-Desk-Windows-Linux-preview.zip`. Its browser launch address included an access key that could appear in process arguments. Stop that launcher before using the current source. Keep your saved data. Preview.3 uses a one-time terminal code. Enter it in the local tab within three minutes.

## Windows

1. Install [Python for Windows](https://www.python.org/downloads/windows/) with the Python launcher. If you already have Python, check the version in Terminal with `py -3 --version` or `python --version`.
2. Follow [Ollama’s Windows guide](https://docs.ollama.com/windows) and the [local model setup](#local-model-setup) below.
3. Choose **Extract All** on the ZIP. Keep the files together in a folder you trust.
4. Open **Start Windows.cmd**. Keep the terminal open while you use the tab. If your device blocks scripts, review the package with your administrator.
5. If the launcher cannot find the correct Python installation, open Terminal in the extracted folder and use `python -I -B -S portable/server.py` with Python 3.10 or later.

### If SmartScreen warns you

Review the source before running the launcher. For a packaged build, check the release and its published checksum first. For an unfamiliar-app warning, **More info** may show the publisher and a **Run anyway** option. Proceed only if you trust this specific file and your device policy allows it. Stop for malware warnings. Leave SmartScreen enabled. See [Microsoft’s reputation guidance](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation).

## Linux

1. Use a graphical desktop with a current browser. Check `python3 --version` in Terminal and install Python 3.10+ and its SQLite module through your distribution if necessary.
2. Follow [Ollama’s Linux guide](https://docs.ollama.com/linux) and the [local model setup](#local-model-setup) below.
3. Extract the ZIP. Open a terminal in the folder containing the launcher and run `sh start-linux.sh` as your regular user.
4. Keep that terminal open. If the browser does not appear, copy the complete private address printed by the launcher into your browser on this computer.

## Local model setup

1. Use Ollama’s local service on `127.0.0.1:11434`. Do not expose it on your network. Before using private data, [disable Ollama cloud features](https://docs.ollama.com/faq) by setting `OLLAMA_NO_CLOUD=1` for the **Ollama service** and restarting it. Alternatively, merge `"disable_ollama_cloud": true` into Ollama’s existing server.json as described in its guide, then restart Ollama.
2. Choose a locally installed chat model. If you need one, use Ollama separately to obtain a model that fits your hardware. Check its license. Local AI Desk never requests a model download.
3. End other model jobs and allow their models to unload. Leave the Ollama service running.
4. In Local AI Desk, open **Settings → This computer & local models → Refresh**. Pick a small available model, **Model default** thinking and **8K context**. Ask a short question such as “Make a three-item packing list.”
5. Try `/help review` for a workflow. Save a reply with **Save chat**. Reopen saved conversations in the sidebar. Enable draft recovery in Settings only if you want unsent text stored.

## Read-only files and folders

Click **+** and choose **Attach files** or **Add folder**. A browser may use the word “upload” for its folder picker. This app reads the selection in the tab and sends selected excerpts to the local service when you ask a question. No file path API is exposed. To use rules, choose **Import instructions** and review the Markdown before applying it.

Use UTF-8 text files, Markdown, CSV, TSV, JSON or common code formats. Convert Office and PDF documents to text first. The library accepts up to 16 sources, filters unsupported files first, then considers up to 2,000 eligible files per folder and reports counts, and limits a file to 2 MiB and the combined source data to 32 MiB. A large folder may take time for the browser to enumerate. Hidden items, some sensitive filenames and build folders are filtered. Pick a dedicated folder and check its contents first.

Search **Library** and pin up to six passages for precise questions. Otherwise the app ranks excerpts by keyword and may use a file’s opening passage when no words match. Check what it supplied. Revoke and re-add a source to pick up edits. Revoke, reload or close the tab to end access. Saved replies, notes and citation labels may include private details.

## Stopping and storage

- Keep the code private. Anyone who sees it before you use it could open the workspace on this computer. The browser keeps a temporary key in tab storage. Other software under the same account may read local records. Avoid shared accounts. Use one tab. Choose a trusted browser without extensions that read or send page content.
- Save work before closing or reloading. Closing the tab ends its file access but leaves the local service running. Press **Ctrl+C** in the launcher terminal to stop it. Ollama runs separately.
- Windows stores local records at `%LOCALAPPDATA%\LocalAIDesk\desk.sqlite3`. Linux uses `$XDG_DATA_HOME/LocalAIDesk/desk.sqlite3` or `~/.local/share/LocalAIDesk/desk.sqlite3` by default. Records are unencrypted. Use a private local account and a local data directory.
- Microsoft Store Python may redirect writes to `%LOCALAPPDATA%\Packages\PythonSoftwareFoundation.Python.<version>_<id>\LocalCache\Local\LocalAIDesk\desk.sqlite3`. Check the package for the Python version used by the launcher before moving or backing up data. See [Python’s Windows storage notes](https://docs.python.org/3.13/using/windows.html#the-microsoft-store-package).
- To back up, close the app and stop the launcher first. Copy the entire LocalAIDesk data folder to a secure location. Markdown exports go to your browser’s download destination.
- The service binds to a random port on 127.0.0.1. It checks the origin and launch key for API requests. The browser only loads packaged interface assets. The app does not control extensions, browser sync, third-party model software or other programs running on the computer.

## Troubleshooting

| Symptom | Next step |
| --- | --- |
| Browser tab did not open | Use the full private address printed in the launcher window. A bookmark from a previous launch will not work. |
| Nothing happens when I type | Enter the one-time code. Press Enter in the launcher for a fresh code if it expired. A rejected access key clears the tab’s stored key. Sign in again and retry any refused changes. Check that the launcher is still running. Save or copy work before reloading. |
| No models | Start local Ollama. Confirm a local chat model is installed and use Refresh. Remote models and models without confirmed local weights cannot be used. |
| Model already loaded | Wait until Ollama unloads it. The app avoids competing with other loaded models and requests immediate unload after each reply. |
| Memory warning | End other jobs, choose a smaller model or reduce context. The app estimates system RAM from model size plus a reserve. It monitors available RAM and, on Linux, swap growth. The estimate does not guarantee a fit or measure GPU memory. |
| No answer or an early stop | Use Model default, shorten the prompt or choose a larger reply limit. Some models use part of the limit for thinking. |
| Folder option missing | Use a current browser with folder selection support or attach individual text files. |
| Another tab updated my work | Copy any unsaved text before reloading. Use one tab and one launcher per local account. |

## From a source checkout

Use the same launchers at the repository root. The portable edition uses only `portable/` and the shared interface files in `src/`. macOS users should follow the [Mac guide](https://github.com/NewWorldSolution/local-ai-mac/blob/main/docs/MAC.md).

### Removing a chat or project

Deleted text can remain on disk, in backups or in exports. Deletion removes the selected item from the app. It does not securely erase every copy. Removing a project keeps its chats under **No project**.
