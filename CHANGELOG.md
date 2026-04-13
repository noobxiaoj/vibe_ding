# Changelog

## 0.9.0 - 2026-04-13

- Added Codex start event handling through `UserPromptSubmit`.
- Added Claude Code start event handling through `UserPromptSubmit`.
- Added external JSONL hook events for Codex/Claude Code start and task stop states.
- Added separate status bar visibility settings for Codex and Claude Code.
- Changed status bar tooltip to `点击后取消提醒`.
- Changed settings labels to always show bilingual English/Chinese text.
- Added a `vibeDing.language` setting for manually switching runtime reminder language.
- Kept start events in the Vibe Ding output channel without showing VS Code notification popups.
- Kept stop events as VS Code notifications with cooldown protection.
- Added configurable external hook event path for local and Remote SSH usage.
