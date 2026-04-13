# Vibe Ding

## English

Translated by Codex.

Vibe Ding is a VS Code extension that listens for the task status of Codex and Claude Code, then reminds you when a task finishes through VS Code notifications, the status bar, and optional JSONL events.

> The current version does not play sounds or trigger any system-level bell; "Ding" is only the extension name.

## Features

- Automatically detects the Codex CLI and Claude Code CLI.
- Automatically writes Codex/Claude hooks on Linux/macOS; Windows is skipped automatically.
- Shows VS Code toast notifications when tasks finish and updates the bottom status bar icon.
- Optionally writes external JSONL event files so other reminder tools can listen for them.
- Supports local environments and Remote SSH; under Remote SSH, event files are located in the remote environment.

## Notes

- Codex completion events rely on Codex notify. If you already have your own Codex notify configuration, Vibe Ding will preserve the existing configuration and may not be able to take over Codex completion reminders.
- Claude Code hooks preserve your existing hooks and only replace commands of the same type that were written by Vibe Ding itself.
- When the extension starts, it skips historical hook logs and only processes new events added after startup.

## 中文

Vibe Ding 是一个 VS Code 扩展，用来监听 Codex 和 Claude Code 的任务状态，并在任务结束时通过 VS Code 通知、状态栏和可选 JSONL 事件提醒你。

> 当前版本不会播放声音，也不会调用系统级响铃；“Ding”只是扩展名称。

## 功能

- 自动检测 Codex CLI 和 Claude Code CLI。
- 在 Linux/macOS 上自动写入 Codex/Claude hooks；Windows 会自动跳过。
- 任务结束时显示 VS Code 悬浮通知，并更新底部状态栏图标。
- 可选写入外部 JSONL 事件文件，方便其他提醒工具监听。
- 支持本机和 Remote SSH；Remote SSH 下事件文件位于远端环境。

## 注意

- Codex 结束事件依赖 Codex notify；如果你已有自己的 Codex notify 配置，Vibe Ding 会保留现有配置，可能无法接管 Codex 结束提醒。
- Claude Code hooks 会保留你已有的 hooks，只替换 Vibe Ding 自己写入过的同类命令。
- 扩展启动时会跳过历史 hooks 日志，只处理启动后的新增事件。
