# Local AI Desk 1.8 · Preview 3

**Avoid the old portable ZIP from preview.2.** The file was named `Local-AI-Desk-Windows-Linux-preview.zip`. Its browser launch address included an access key that could appear in process arguments. Stop that launcher before using the current source. Keep your saved data. Preview.3 uses a one-time terminal code.

## Source and planned packages

[Download the public source](https://github.com/NewWorldSolution/local-ai-mac/archive/refs/heads/main.zip). Extract it and follow the [Mac](https://github.com/NewWorldSolution/local-ai-mac/blob/main/docs/MAC.md) or [Windows and Linux](https://github.com/NewWorldSolution/local-ai-mac/blob/main/docs/PORTABLE.md) guide. No model files are included.

These are the expected filenames for a future `v1.8.0-preview.3` release. Use the source above until the packages and checksums are published.

- Universal Mac build 11 — `Local-AI-Mac-1.8-preview.3.zip`
- Windows and Linux — `Local-AI-Desk-Windows-Linux-1.8-preview.3.zip`

## What changed

- Windows and Linux accept a single-use code for three minutes. Press Enter in the launcher to replace it. A refused key prompts for a new code. Check and retry any refused edits.
- The next workspace save retries a failed project removal. Chats from a removed project stay under No project.
- Browser folder selection counts filtered, capped and unreadable files separately. The cap applies after filtering.
- The Mac app checks available model metadata for chat support. Alternative engines require explicit local configuration.

## Before use

The Mac app is ad hoc signed, without notarization, a hardened runtime or a full worker or engine sandbox. The portable app runs a local web server. Neither edition encrypts stored content. Deleted text can remain on disk, in backups or in exports. Use non-sensitive data.

Platform launches, live model tests and interactive confirmation dialogs remain unverified. These packages are previews. The source is available under the MIT License from NewWorldSolution.
