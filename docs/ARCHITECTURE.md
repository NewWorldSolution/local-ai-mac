# How Local AI Desk answers a question

The [Open Studio example](../examples/open-studio/) asks a question with two constraints. The room has 60 seats, but only two hosts have accepted. Here's how the public 1.8 app brings both facts into a conversation.

## From files to a decision

1. **Choose two notes.** The Mac window uses [SourceLibrary.m](../src/SourceLibrary.m) and [reader.py](../src/reader.py) to read selected files. On Windows and Linux, [bridge.js](../portable/bridge.js) reads files selected through the browser. The browser does not need a path to the rest of the disk.
2. **Choose the evidence.** The shared [source panel](../src/sources.js) lets you search for “guests” and choose **Use passage** under each note. Picking both passages removes a variable when comparing answers. With automatic selection, the question affects which excerpts are retrieved. Keyword matches can miss a synonym.
3. **Send the question.** The [chat interface](../src/desk.js) passes the question and selected context to the [Mac host](../src/LocalAI.m) or the [portable service](../portable/server.py). The [Mac worker](../src/worker.py) starts its own local Ollama service by default. The portable service uses an existing local Ollama installation. Compare runs one answer at a time to limit simultaneous demand for memory.
4. **Check the answer.** A reference to the room alone misses the host constraint. Read the cited passages and check the arithmetic. The [standalone calculator](../examples/open-studio/index.html) implements the two rules directly. It runs separately from the app and never sends its expected answer to a model.
5. **Decide what to keep.** [Workspace controls](../src/workspace.js) let you save a chat and keep notes with a project. Revoking a folder ends access to the source. It cannot remove excerpts already repeated in an answer, a saved record or an export.

## Why share one interface?

The native Mac window and browser tab reuse the same chat, project, instruction and help screens. The platform-specific code handles file selection, local model access and storage. This lets the same example work across platforms while keeping different setup and permission requirements visible.

| Decision | What it enables | What to watch for |
| --- | --- | --- |
| Read selected sources into memory | Work without building a permanent document database | Reconnect folders in a new session. Check what a reply retained. |
| Run a local browser service on Windows and Linux | Use a desktop browser and standard Python libraries | Keep the launch code private. Close the launcher when finished. |
| Let the user install models separately | Choose weights and settings that fit each machine | Memory estimates are approximate. Start small and review model licenses. |
| Keep the example independent of inference | Check an answer without a model download | The calculator cannot tell you whether a model will reason correctly. |

**Storage limits.** The public preview stores saved records without app-level encryption. Read-only document access does not isolate a model process from the operating system. Use fictional material. See the [Mac](MAC.md#storage-and-privacy) and [portable](PORTABLE.md#stopping-and-storage) notes before enabling any saving.

## Design exercise for contributors

How would you test recovery from a failed save without risking a real workspace? Start with a fictional project named “Open Studio” and a draft that says “Confirm the third host”.

| Scenario | What a recovery test should demonstrate |
| --- | --- |
| An experiment runs next to a daily build | The test app uses a distinct identity and data directory. It can only read and write fixtures. |
| A write stops halfway through | The last readable copy still opens. The user can retry without losing the draft. |
| A future encrypted store cannot unlock | The app explains the problem and keeps the existing data intact. It never silently switches to plain text. |
| A backup is restored | A separate test environment can reopen the fictional project and show the draft. |

These are design goals for future work. The public preview does not include an encrypted vault or a key recovery feature. Keep signing identities, local settings, backups and records outside the public source tree.

## Reproduce the checks

From the repository root, use Python 3.10+ with SQLite and a current Node.js installation. No additional packages, keys or models are needed. On Windows, use `py -3` in place of `python3`.

```sh
python3 -B -m unittest discover -s tests -v
node tests/files.js
node tests/removal.js
node tests/renewal.js
node tests/open-studio.js
```

The Python cases exercise model selection using fictional metadata, packaging with temporary files, local record handling and launch-code behavior. The JavaScript cases check source limits, failed project removal, browser code renewal and the example calculator. The calculator checks cover 72 guest counts with two or three hosts and the reset control.

These checks do not measure live inference, test operating system dialogs or establish that a specific device can run a model. For a useful comparison, record the platform, local model tag, context size, reply limit and which of the [example criteria](../examples/open-studio/#ask-your-own-model) the answer met. Keep personal files out of issue reports.
