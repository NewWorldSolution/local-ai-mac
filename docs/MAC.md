# Local AI Mac

**Public edition limits** — The Mac app has no OS sandbox for the worker or engine, no app-level encryption at rest and no hardened runtime. Selected launch restrictions do not isolate an entire process. The portable edition runs a local web server and stores records without app-level encryption. Use fictional or non-sensitive data.

[Download the Mac preview](https://github.com/NewWorldSolution/local-ai-mac/releases/tag/v1.8.0-preview.3) · [Device setup](#set-up-your-mac) · [Build from source](#build-from-source)

**Preview status** — The universal app was compiled and its ad hoc signature was verified. Interactive use, model compatibility and performance on other Macs still need testing. It has no Apple Developer ID signature or notarization.

## Set up your Mac

1. Use a Mac with macOS 14 or later. This build contains Apple silicon and Intel code. [Ollama on macOS](https://docs.ollama.com/macos) describes the hardware requirements, including CPU-only inference on Intel.
2. Install a current [Python 3 for macOS](https://www.python.org/downloads/macos/) if needed. The app looks for Python 3.9 or later in standard Homebrew, Python.org and Apple developer tools locations. No pip packages are needed for the app.
3. Install [Ollama](https://ollama.com/download/mac) and make sure you have a **local chat model**. If you already have one, keep it. Otherwise choose a small model in Ollama and let it finish downloading. Cloud-only and embedding models are unsuitable. The ZIP contains no model weights.
4. Finish other model jobs. Quit the Ollama desktop app after setup. Local AI Mac starts its own local server when you send a message.
5. On the [release page](https://github.com/NewWorldSolution/local-ai-mac/releases/tag/v1.8.0-preview.3), choose **Local-AI-Mac-1.8-preview.3.zip**, expand it and move **Local AI Mac.app** into Applications. If macOS blocks the preview, use the local source build below.
6. Open **Settings → This Mac & local models**. Check memory, installed models and the location. Use **Choose folder** only for an existing local Ollama model directory containing both `manifests` and `blobs`. To switch back, choose **Use default**.
7. Pick a small available model in the header. Start with **Model default** and **8K context**. Try “Give me a three-item packing list for a day trip.” Enable **Remember model, engine, thinking and limits** in Settings if you want to keep your choices.

### When Gatekeeper shows a warning

Check that the archive came from the intended release and compare the published checksum. The normal “Apple could not verify” dialog can appear for this unnotarized preview. If that is the only warning, you trust this build and your Mac allows it, check **System Settings → Privacy & Security** after the first open attempt. Use **Open Anyway** only for this verified copy. If macOS reports damage or malware, stop. Keep Gatekeeper enabled. You can also build from reviewed source. See [Apple’s guidance](https://support.apple.com/en-us/102445).

Use **Help** or enter `/help` to explore features without starting a model. Try `/help review` for a sample workflow.

## What you can do

| Goal | Start here |
| --- | --- |
| Keep work together | Make a project, set its instructions, add tasks and save chats with ⌘S. |
| Ask about a document | Use **+ → Attach files** or **Add folder**. Open Library to pick passages and check citations. |
| Compare answers | Select **Compare**, set A and B independently and send one self-contained prompt. |
| Reuse instructions | Choose **Agents** or **Skills**, or import a Markdown file through **+ → Import instructions**. Review the text and choose one message, this session or this project. |
| Get help with a long chat | Use **Compact**, review the summary and keep recent exchanges. Restore full history from the same panel. |
| Prepare a handoff | Try `/prepare-codex-prompt` or `/prepare-claude-prompt`. Review the draft before copying it elsewhere. |

## Storage and privacy

- This distribution has its own app identifier and stores settings and saved work under `~/Library/Application Support/Local AI Mac/`. It does not import an existing Local AI installation or sync anything to this repository.
- Chat saving and draft recovery are optional. Saved chats, projects, agents and notes are plain text in your account. Answers and citation labels may include details from your documents.
- The document reader uses a separate process with writes and networking denied. Folder access and its in-memory index end when revoked or when the app quits. A custom **model** directory is a separate, persistent device preference.
- For Ollama inference the app starts a loopback server and uses the [Ollama local-only setting](https://docs.ollama.com/faq). The app requests no model downloads. Installing software or fetching weights separately may require the internet.
- Markdown imports are editable copies. The app does not execute hooks, scripts or linked files from an import.

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| No models | Check the local model in Ollama. In Settings choose its storage folder or **Use default**, then **Refresh**. Restart the app after installing Python or Ollama. |
| Model missing after a change | Select an installed model in the header. Saved choices keep their model names even when a model is removed. |
| Thinking is unsupported | Choose **Model default**. Thinking options depend on the weights and engine. |
| Memory warning | End other jobs, refresh memory, use a smaller model or lower context. The app estimates headroom and stops on sustained pressure or swap growth. |
| PDF text missing | Install Poppler’s `pdftotext` in a standard Homebrew location, then reopen. Scanned pages need selectable text. |
| Folder not indexed | Use downloaded local files. The reader skips links, hidden items, unsupported formats and some sensitive names. See Library for limits. |
| macOS blocks the downloaded app | Review the source and build locally. This preview is ad hoc signed. |

## Build from source

Install [Apple’s Command Line Tools](https://developer.apple.com/documentation/xcode/installing-the-command-line-tools) or Xcode with a macOS 14 or newer SDK. In the repository folder run

```sh
bash build.sh
```

The output is `build/Local AI Mac.app`. The build signs that copy locally and verifies it. It does not launch the app or install software. Move an earlier build out of the way before rebuilding.

### Package an existing Mac build

After the local build and signature checks succeed, run `python3 -B package_mac.py` from the repository folder. This step reads `build/Local AI Mac.app` and creates `dist/Local-AI-Mac-1.8-preview.3.zip` and its `.zip.sha256` checksum. It stops if either output already exists. The files stay local.

## Optional engines

Most people can use the default Ollama setup. Advanced engine support is experimental and requires separately installed software. No third-party engines, profiles or weights are bundled.

- **llama-server** can handle selected local Ollama GGUF tags. Create `~/Library/Application Support/Local AI Mac/Device.json` with `{"llamaModels":["your-model:your-tag"]}`, using an exact installed tag. The server must support the flags in `src/worker.py`. Use an empty list to return to Ollama.
- **Magnitude** stays off by default. In Device.json, set `enableMagnitude` to true and add a `magnitude` object with absolute paths for `home` (the runtime’s existing configuration directory) and `inference` (the installed magnitude-inference executable inside that directory). The CLI must resolve to version 0.3.41. Disable external providers, networking and automatic updates before use. Preparing a model may change local settings.
- **Strata** stays off by default. To use a prepared split model, set `enableStrata` to true and add a `strata` object with `tag` (your model name), `resources` (the app’s Resources directory), `profile` (a local profile file) and `tokenizer` (the directory containing vocab.json). Use absolute paths and profiles you have reviewed. The worker expects the control and engine-bundle directories below resources. Keep Device.json private and outside the repository.

## Source layout

`src/LocalAI.m` hosts the native window and local storage. `src/worker.py` discovers models and handles inference. `src/SourceLibrary.m` and `src/reader.py` handle document access. The remaining web assets implement the local interface, projects, workflows and Help.

### Removing a chat or project

Deleted text can remain on disk, in backups or in exports. Deletion removes the selected item from the app. It does not securely erase every copy. Removing a project keeps its chats under **No project**.
