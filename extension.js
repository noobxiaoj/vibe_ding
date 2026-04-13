const vscode = require("vscode");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { exec } = require("child_process");
const zhCnRuntimeTranslations = require("./l10n/bundle.l10n.zh-cn.json");

const CONFIG_SECTION = "vibeDing";
const DEFAULT_LANGUAGE = "en";
const RUNTIME_TRANSLATIONS = {
  "zh-CN": zhCnRuntimeTranslations
};

/**
 * 获取本地化后的用户可见文案。
 *
 * 这里使用 Vibe Ding 自己的语言设置，而不是直接跟随 VS Code 显示语言。
 * 默认英文；当用户在设置中选择 zh-CN 时，从运行时翻译表读取简体中文文案。
 *
 * @param {string} message - 默认英文文案，也是 l10n bundle 中的查找键。
 * @param {...unknown} args - 用于替换 {0}、{1} 等占位符的参数。
 * @returns {string} 本地化后的文案。
 */
function localize(message, ...args) {
  const language = getConfiguredLanguage();
  const translations = RUNTIME_TRANSLATIONS[language];
  const template = translations && translations[message] ? translations[message] : message;
  return formatLocalizedText(template, args);
}

/**
 * 读取用户选择的运行时语言。
 *
 * @returns {string} 当前运行时语言，默认返回 en。
 */
function getConfiguredLanguage() {
  const language = getConfig().get("language", DEFAULT_LANGUAGE);
  if (language === "zh-CN") {
    return language;
  }
  return DEFAULT_LANGUAGE;
}

/**
 * 替换本地化文案中的数字占位符。
 *
 * @param {string} template - 带有 {0}、{1} 等占位符的文案模板。
 * @param {unknown[]} args - 要替换进模板的参数列表。
 * @returns {string} 替换后的文案。
 */
function formatLocalizedText(template, args) {
  return String(template).replace(/\{(\d+)}/g, (match, indexText) => {
    const index = Number(indexText);
    return index < args.length ? String(args[index]) : match;
  });
}

/**
 * 生成带 Vibe Ding 前缀的本地化消息。
 *
 * @param {string} message - 默认英文文案，也是 l10n bundle 中的查找键。
 * @param {...unknown} args - 用于替换 {0}、{1} 等占位符的参数。
 * @returns {string} 带前缀的本地化消息。
 */
function vibeMessage(message, ...args) {
  return `[Vibe Ding] ${localize(message, ...args)}`;
}

/**
 * 将未知错误转换成可显示的简短文本。
 *
 * @param {unknown} error - 捕获到的错误对象或字符串。
 * @returns {string} 可写入输出面板的错误文本。
 */
function formatErrorMessage(error) {
  return error && error.message ? error.message : String(error);
}

/**
 * 扩展激活入口。
 *
 * @param {vscode.ExtensionContext} context - 扩展上下文。
 * @returns {void} 本函数不返回业务数据。
 */
function activate(context) {
  const output = vscode.window.createOutputChannel("Vibe Ding");
  context.subscriptions.push(output);
  registerTestStopNotificationCommand(context, output);
  initializeStatusBarItems(context);

  if (!isEnabled()) {
    output.appendLine(vibeMessage("Vibe Ding is disabled."));
    return;
  }

  if (process.platform === "win32") {
    output.appendLine(vibeMessage("Windows is not supported for hook writing. Automatic hook setup was skipped."));
    return;
  }

  if (getConfig().get("detectCodex", true)) {
    ensureCodexHooks(output)
      .then((enabled) => {
        if (!enabled) {
          output.appendLine(vibeMessage("Codex was not found. Hooks will be enabled when it becomes available."));
          return null;
        }
        startHookLogWatcher(context, output);
        return true;
      })
      .catch((error) => {
        output.appendLine(vibeMessage("Initialization failed: {0}", formatErrorMessage(error)));
      });
  } else {
    output.appendLine(vibeMessage("Codex detection is disabled."));
  }

  if (getConfig().get("detectClaude", true)) {
    ensureClaudeHooks(output)
      .then((enabled) => {
        if (!enabled) {
          output.appendLine(vibeMessage("Claude Code was not found. Hooks will be enabled when it becomes available."));
          return;
        }
        startClaudeHookLogWatcher(context, output);
      })
      .catch((error) => {
        output.appendLine(vibeMessage("Claude hooks initialization failed: {0}", formatErrorMessage(error)));
      });
  } else {
    output.appendLine(vibeMessage("Claude Code detection is disabled."));
  }
}

/**
 * 扩展停用入口。
 *
 * @returns {void} 本函数不返回业务数据。
 */
function deactivate() {}

/**
 * 判断插件是否启用。
 *
 * @returns {boolean} 启用返回 true。
 */
function isEnabled() {
  return vscode.workspace.getConfiguration(CONFIG_SECTION).get("enabled", true);
}

/**
 * 注册用于手动验证结束提醒的测试命令。
 *
 * @param {vscode.ExtensionContext} context - 扩展上下文，用于托管命令生命周期。
 * @param {vscode.OutputChannel} output - 输出面板，用于记录测试命令触发结果。
 * @returns {void} 本函数不返回业务数据。
 */
function registerTestStopNotificationCommand(context, output) {
  const disposable = vscode.commands.registerCommand("vibeDing.testStopNotification", () => {
    simulateStopNotification(output);
  });
  context.subscriptions.push(disposable);
}

/**
 * 模拟一次任务结束状态，并复用正式结束事件的提醒逻辑。
 *
 * @param {vscode.OutputChannel} output - 输出面板，用于记录模拟过程和提醒结果。
 * @returns {void} 本函数不返回业务数据。
 */
function simulateStopNotification(output) {
  const config = getConfig();
  if (!isEnabled()) {
    const message = vibeMessage("Vibe Ding is disabled. The test reminder was not triggered.");
    output.appendLine(message);
    vscode.window.showWarningMessage(message);
    return;
  }

  if (!config.get("notifyEnabled", true)) {
    const message = vibeMessage("Finish reminders are disabled. The test reminder was not triggered.");
    output.appendLine(message);
    vscode.window.showWarningMessage(message);
    return;
  }

  output.appendLine(vibeMessage("Simulating a finished task."));
  notifyStop(output, localize("Test"));
}

/**
 * 自动开启 Codex hooks（仅在 Linux/macOS 且检测到 codex 时生效）。
 *
 * @param {vscode.OutputChannel} output - 输出面板。
 * @returns {Promise<boolean>} 成功开启 hooks 返回 true，未检测到 codex 返回 false。
 */
async function ensureCodexHooks(output) {
  const codexAvailable = await isCodexAvailable();
  if (!codexAvailable) {
    return false;
  }

  const codexDir = path.join(os.homedir(), ".codex");
  const configPath = path.join(codexDir, "config.toml");
  const hooksPath = path.join(codexDir, "hooks.json");
  const notifyScriptPath = path.join(codexDir, "vibe-ding-notify.sh");
  const hookLogPath = expandHomePath(getConfig().get("codexHookLogPath", "~/.codex/hook-events.jsonl"));

  await fs.promises.mkdir(codexDir, { recursive: true });

  if (getConfig().get("autoWriteHooks", true)) {
    await ensureCodexNotifyScript(notifyScriptPath, hookLogPath);
    const notifyConfigured = await ensureCodexConfig(configPath, notifyScriptPath);
    if (!notifyConfigured) {
      output.appendLine(vibeMessage("An existing Codex notify configuration was found and kept. Codex finish reminders may be unavailable."));
    }
    await ensureHooksFile(hooksPath, hookLogPath);
  }

  output.appendLine(vibeMessage("Codex hooks configuration is ready."));
  output.appendLine(vibeMessage("Hook log file: {0}", hookLogPath));
  return true;
}

/**
 * 自动开启 Claude Code hooks（仅在 Linux/macOS 且检测到 claude 时生效）。
 *
 * @param {vscode.OutputChannel} output - 输出面板。
 * @returns {Promise<boolean>} 成功开启 hooks 返回 true，未检测到 Claude Code 返回 false。
 */
async function ensureClaudeHooks(output) {
  const claudeAvailable = await isClaudeAvailable();
  if (!claudeAvailable) {
    return false;
  }

  const claudeDir = path.join(os.homedir(), ".claude");
  const settingsPath = path.join(claudeDir, "settings.json");
  const hookLogPath = expandHomePath(getConfig().get("claudeHookLogPath", "~/.claude/hook-events.jsonl"));

  await fs.promises.mkdir(claudeDir, { recursive: true });
  if (getConfig().get("autoWriteHooks", true)) {
    await ensureClaudeSettingsHooks(settingsPath, hookLogPath);
  }

  output.appendLine(vibeMessage("Claude Code hooks configuration is ready."));
  output.appendLine(vibeMessage("Hook log file: {0}", hookLogPath));
  return true;
}

/**
 * 判断系统中是否存在 Codex CLI。
 *
 * @returns {Promise<boolean>} 找到返回 true。
 */
function isCodexAvailable() {
  const candidates = [
    "/usr/local/bin/codex",
    "/usr/bin/codex",
    "/bin/codex"
  ];

  if (candidates.some((p) => fs.existsSync(p))) {
    return Promise.resolve(true);
  }

  return new Promise((resolve) => {
    exec("which codex", (error, stdout) => {
      if (error) {
        resolve(false);
        return;
      }
      resolve(Boolean(String(stdout || "").trim()));
    });
  });
}

/**
 * 判断系统中是否存在 Claude Code CLI。
 *
 * @returns {Promise<boolean>} 找到返回 true。
 */
function isClaudeAvailable() {
  const candidates = [
    "/usr/local/bin/claude",
    "/usr/bin/claude",
    "/bin/claude"
  ];

  if (candidates.some((p) => fs.existsSync(p))) {
    return Promise.resolve(true);
  }

  return new Promise((resolve) => {
    exec("which claude", (error, stdout) => {
      if (error) {
        resolve(false);
        return;
      }
      resolve(Boolean(String(stdout || "").trim()));
    });
  });
}

/**
 * 确保 Codex config.toml 中开启 hooks，并在没有现有 notify 时写入 Vibe Ding notify。
 *
 * @param {string} configPath - config.toml 路径。
 * @param {string} notifyScriptPath - Codex agent-turn-complete 通知脚本路径。
 * @returns {Promise<boolean>} 成功写入或已存在 Vibe Ding notify 返回 true；检测到其他 notify 返回 false。
 */
async function ensureCodexConfig(configPath, notifyScriptPath) {
  let content = "";
  try {
    content = await fs.promises.readFile(configPath, "utf8");
  } catch (error) {
    if (error && error.code !== "ENOENT") {
      throw error;
    }
  }

  const nextContent = ensureCodexHooksFeature(content);
  const notifyResult = ensureTopLevelCodexNotify(nextContent, notifyScriptPath);
  await fs.promises.writeFile(configPath, notifyResult.content, "utf8");
  return notifyResult.configured;
}

/**
 * 在 config.toml 内容中确保 [features].codex_hooks = true 存在。
 *
 * @param {string} content - 原始 config.toml 内容。
 * @returns {string} 已补齐 codex_hooks 的 config.toml 内容。
 */
function ensureCodexHooksFeature(content) {
  if (/^\s*codex_hooks\s*=/.test(content) || /\n\s*codex_hooks\s*=/.test(content)) {
    return content;
  }

  const lines = content.split(/\r?\n/);
  const featureIndex = lines.findIndex((line) => /^\s*\[features]\s*$/.test(line));
  if (featureIndex !== -1) {
    lines.splice(featureIndex + 1, 0, "codex_hooks = true");
    return lines.join("\n");
  }

  const trimmed = content.trimEnd();
  const prefix = trimmed ? `${trimmed}\n\n` : "";
  return `${prefix}[features]\ncodex_hooks = true\n`;
}

/**
 * 在 config.toml 顶层写入 Codex notify 配置。
 *
 * Codex 的 notify 是单值配置；如果用户已有 notify，这里保守保留，避免覆盖用户自己的通知脚本。
 *
 * @param {string} content - 原始 config.toml 内容。
 * @param {string} notifyScriptPath - Vibe Ding notify 脚本路径。
 * @returns {{content: string, configured: boolean}} 更新后的内容，以及 Vibe Ding notify 是否可用。
 */
function ensureTopLevelCodexNotify(content, notifyScriptPath) {
  const notifyLine = `notify = ["bash", ${toTomlString(notifyScriptPath)}]`;
  const existingNotifyMatch = content.match(/^\s*notify\s*=\s*(.+)$/m);
  if (existingNotifyMatch) {
    return {
      content,
      configured: existingNotifyMatch[0].includes(notifyScriptPath)
    };
  }

  return {
    content: `${notifyLine}\n${content}`,
    configured: true
  };
}

/**
 * 写入 Codex notify 脚本，用于接收 agent-turn-complete JSON 参数并转存到 Vibe Ding 日志。
 *
 * @param {string} notifyScriptPath - 脚本目标路径。
 * @param {string} hookLogPath - Vibe Ding 监听的 JSONL 日志路径。
 * @returns {Promise<void>} 写入完成后 resolve。
 */
async function ensureCodexNotifyScript(notifyScriptPath, hookLogPath) {
  const script = `#!/usr/bin/env bash
set -eu

# Codex notify 会把事件 JSON 作为第一个参数传入。
# Vibe Ding 只负责转存这条 JSONL，由 VS Code 扩展侧统一去重和提醒。
event_json="\${1:-}"
if [ -z "$event_json" ]; then
  exit 0
fi

mkdir -p ${shellQuote(path.dirname(hookLogPath))}
printf '%s\\n' "$event_json" >> ${shellQuote(hookLogPath)}
`;
  await fs.promises.writeFile(notifyScriptPath, script, "utf8");
  await fs.promises.chmod(notifyScriptPath, 0o755);
}

/**
 * 写入 hooks.json（Codex hook 只保留开始事件；结束事件改用 Codex notify）。
 *
 * @param {string} hooksPath - hooks.json 路径。
 * @param {string} hookLogPath - hooks 事件输出路径。
 * @returns {Promise<void>} 写入完成后 resolve。
 */
async function ensureHooksFile(hooksPath, hookLogPath) {
  const hooksPayload = {
    hooks: {
      UserPromptSubmit: [
        {
          hooks: [
            {
              type: "command",
              command: createHookLogCommand(hookLogPath, "UserPromptSubmit")
            }
          ]
        }
      ]
    }
  };

  await fs.promises.writeFile(hooksPath, `${JSON.stringify(hooksPayload, null, 2)}\n`, "utf8");
}

/**
 * 确保 Claude Code settings.json 中包含任务开始和结束标记 hooks。
 *
 * @param {string} settingsPath - settings.json 路径。
 * @param {string} hookLogPath - hooks 事件输出路径。
 * @returns {Promise<void>} 写入完成后 resolve。
 */
async function ensureClaudeSettingsHooks(settingsPath, hookLogPath) {
  let content = "";
  try {
    content = await fs.promises.readFile(settingsPath, "utf8");
  } catch (error) {
    if (error && error.code !== "ENOENT") {
      throw error;
    }
  }

  let json = {};
  if (content.trim()) {
    try {
      json = JSON.parse(content);
    } catch (error) {
      // 如果已有 settings.json 不是合法 JSON，保守退出
      throw new Error(localize("Claude settings.json could not be parsed. Please fix it before enabling hooks."));
    }
  }

  if (!json.hooks) {
    json.hooks = {};
  }

  // Claude Code 的 UserPromptSubmit 与 Codex 同名，语义也是“用户提交 prompt 后、模型处理前”。
  // 因此这里用它标记单次任务开始；Stop 继续作为主 agent 完成响应的结束标记。
  json.hooks.UserPromptSubmit = ensureClaudeHookCommandGroup(json.hooks.UserPromptSubmit, hookLogPath, "UserPromptSubmit");
  json.hooks.Stop = ensureClaudeHookCommandGroup(json.hooks.Stop, hookLogPath, "Stop");

  await fs.promises.writeFile(settingsPath, `${JSON.stringify(json, null, 2)}\n`, "utf8");
}

/**
 * 在 Claude Code hook 配置中追加或更新 Vibe Ding 自己的命令组。
 *
 * 这里保留用户已有 hooks，只替换 Vibe Ding 之前写入的同类命令。这样当日志路径配置发生变化时，
 * 旧路径不会继续收到重复事件，也不会误删用户手工配置的其他 Claude Code hooks。
 *
 * @param {Array<object>} existingGroups - settings.json 中已有的同事件 hook 组。
 * @param {string} hookLogPath - hooks 事件输出路径。
 * @param {string} hookEventName - Claude Code hook 事件名称，例如 UserPromptSubmit 或 Stop。
 * @returns {Array<object>} 可直接写入 settings.json 的 Claude Code hooks 配置片段。
 */
function ensureClaudeHookCommandGroup(existingGroups, hookLogPath, hookEventName) {
  const groups = Array.isArray(existingGroups) ? existingGroups : [];
  const sanitizedGroups = groups.map((group) => removeVibeDingHookCommand(group, hookEventName)).filter(Boolean);
  sanitizedGroups.push(createClaudeHookCommandGroup(hookLogPath, hookEventName));
  return sanitizedGroups;
}

/**
 * 从单个 Claude Code hook 组中移除 Vibe Ding 之前写入的同事件命令。
 *
 * @param {object} group - Claude Code hook 组配置。
 * @param {string} hookEventName - 需要移除的 Vibe Ding hook 事件名称。
 * @returns {object|null} 清理后的 hook 组；如果该组已经没有任何 hook，则返回 null。
 */
function removeVibeDingHookCommand(group, hookEventName) {
  if (!group || typeof group !== "object" || !Array.isArray(group.hooks)) {
    return group;
  }

  const nextHooks = group.hooks.filter((hook) => !isVibeDingHookCommand(hook, hookEventName));
  if (nextHooks.length === 0) {
    return null;
  }

  return {
    ...group,
    hooks: nextHooks
  };
}

/**
 * 判断某条 Claude Code command hook 是否由 Vibe Ding 为指定事件写入。
 *
 * @param {object} hook - Claude Code hook 处理器配置。
 * @param {string} hookEventName - 目标 hook 事件名称。
 * @returns {boolean} 属于 Vibe Ding 自动写入命令时返回 true。
 */
function isVibeDingHookCommand(hook, hookEventName) {
  if (!hook || hook.type !== "command" || typeof hook.command !== "string") {
    return false;
  }

  const eventMarker = `\\"hook_event_name\\":\\"${hookEventName}\\"`;
  return hook.command.includes("bash -lc") && hook.command.includes(eventMarker);
}

/**
 * 创建 Claude Code hook 命令组。
 *
 * @param {string} hookLogPath - hooks 事件输出路径。
 * @param {string} hookEventName - Claude Code hook 事件名称，例如 UserPromptSubmit 或 Stop。
 * @returns {object} 可直接写入 settings.json 的单个 Claude Code hook 组。
 */
function createClaudeHookCommandGroup(hookLogPath, hookEventName) {
  return {
    hooks: [
      {
        type: "command",
        command: createHookLogCommand(hookLogPath, hookEventName)
      }
    ]
  };
}

/**
 * 创建 Codex/Claude hook 的日志写入命令。
 *
 * @param {string} hookLogPath - hooks 事件输出路径。
 * @param {string} hookEventName - hook 事件名称，例如 UserPromptSubmit 或 Stop。
 * @returns {string} 向 JSONL 文件写入最小事件标记的 shell 命令。
 */
function createHookLogCommand(hookLogPath, hookEventName) {
  return `bash -lc 'printf "%s\\n" "{\\"hook_event_name\\":\\"${hookEventName}\\"}" >> "${hookLogPath}"'`;
}

/**
 * 监听 hooks 日志文件变化，并输出结束提示。
 *
 * @param {vscode.ExtensionContext} context - 扩展上下文。
 * @param {vscode.OutputChannel} output - 输出面板。
 * @returns {void} 本函数不返回业务数据。
 */
function startHookLogWatcher(context, output) {
  const hookLogPath = expandHomePath(getConfig().get("codexHookLogPath", "~/.codex/hook-events.jsonl"));
  let lastSize = 0;
  let buffer = "";
  const recentEvents = new Map();
  const requestScan = createHookLogScanRequester(
    context,
    output,
    hookLogPath,
    "codex",
    recentEvents,
    () => buffer,
    (newBuffer) => {
      buffer = newBuffer;
    },
    () => lastSize,
    (size) => {
      lastSize = size;
    }
  );

  output.appendLine(vibeMessage("Started watching Codex hook logs."));
  output.appendLine(vibeMessage("Watch path: {0}", hookLogPath));

  // 启动时跳过历史记录，只处理后续新增内容
  fs.promises.stat(hookLogPath)
    .then((stat) => {
      lastSize = stat.size;
    })
    .catch((error) => {
      if (error && error.code !== "ENOENT") {
        output.appendLine(vibeMessage("Initial hook log positioning failed: {0}", formatErrorMessage(error)));
      }
    });

  // 额外使用 fs.watch，提升触发及时性
  let watcher = null;
  try {
    watcher = fs.watch(hookLogPath, async () => {
      try {
        await requestScan();
      } catch (error) {
        if (error && error.code === "ENOENT") {
          return;
        }
        output.appendLine(vibeMessage("Hook log watching failed: {0}", formatErrorMessage(error)));
      }
    });
    context.subscriptions.push({ dispose: () => watcher && watcher.close() });
  } catch (error) {
    output.appendLine(vibeMessage("fs.watch is unavailable. Falling back to polling."));
  }

  const interval = setInterval(async () => {
    try {
      await requestScan();
    } catch (error) {
      if (error && error.code === "ENOENT") {
        return;
      }
      output.appendLine(vibeMessage("Hook log watching failed: {0}", formatErrorMessage(error)));
    }
  }, 1000);

  context.subscriptions.push({
    dispose: () => clearInterval(interval)
  });
}

/**
 * 监听 Claude Code hooks 日志文件变化，并输出结束提示。
 *
 * @param {vscode.ExtensionContext} context - 扩展上下文。
 * @param {vscode.OutputChannel} output - 输出面板。
 * @returns {void} 本函数不返回业务数据。
 */
function startClaudeHookLogWatcher(context, output) {
  const hookLogPath = expandHomePath(getConfig().get("claudeHookLogPath", "~/.claude/hook-events.jsonl"));
  let lastSize = 0;
  let buffer = "";
  const recentEvents = new Map();
  const requestScan = createHookLogScanRequester(
    context,
    output,
    hookLogPath,
    "claude",
    recentEvents,
    () => buffer,
    (newBuffer) => {
      buffer = newBuffer;
    },
    () => lastSize,
    (size) => {
      lastSize = size;
    }
  );

  output.appendLine(vibeMessage("Started watching Claude Code hook logs."));
  output.appendLine(vibeMessage("Claude hook path: {0}", hookLogPath));

  fs.promises.stat(hookLogPath)
    .then((stat) => {
      lastSize = stat.size;
    })
    .catch((error) => {
      if (error && error.code !== "ENOENT") {
        output.appendLine(vibeMessage("Claude initial hook log positioning failed: {0}", formatErrorMessage(error)));
      }
    });

  let watcher = null;
  try {
    watcher = fs.watch(hookLogPath, async () => {
      try {
        await requestScan();
      } catch (error) {
        if (error && error.code === "ENOENT") {
          return;
        }
        output.appendLine(vibeMessage("Claude hook log watching failed: {0}", formatErrorMessage(error)));
      }
    });
    context.subscriptions.push({ dispose: () => watcher && watcher.close() });
  } catch (error) {
    output.appendLine(vibeMessage("Claude fs.watch is unavailable. Falling back to polling."));
  }

  const interval = setInterval(async () => {
    try {
      await requestScan();
    } catch (error) {
      if (error && error.code === "ENOENT") {
        return;
      }
      output.appendLine(vibeMessage("Claude hook log watching failed: {0}", formatErrorMessage(error)));
    }
  }, 1000);

  context.subscriptions.push({
    dispose: () => clearInterval(interval)
  });
}

/**
 * 创建串行化的 hooks 日志扫描请求函数。
 *
 * @param {vscode.ExtensionContext} context - 扩展上下文。
 * @param {vscode.OutputChannel} output - 输出面板。
 * @param {string} hookLogPath - hooks 日志路径。
 * @param {string} source - 事件来源，codex 或 claude。
 * @param {Map<string, number>} recentEvents - 最近处理过的事件 key，用于去重。
 * @param {() => string} getBuffer - 读取当前半包缓存的回调。
 * @param {(buffer: string) => void} setBuffer - 更新半包缓存的回调。
 * @param {() => number} getSize - 读取上次扫描文件大小的回调。
 * @param {(size: number) => void} setSize - 更新上次扫描文件大小的回调。
 * @returns {() => Promise<void>} 可被 fs.watch 和轮询共同调用的扫描函数。
 */
function createHookLogScanRequester(context, output, hookLogPath, source, recentEvents, getBuffer, setBuffer, getSize, setSize) {
  let scanning = false;
  let scanAgain = false;

  return async function requestScan() {
    if (scanning) {
      scanAgain = true;
      return;
    }

    scanning = true;
    try {
      do {
        scanAgain = false;
        await scanHookLogOnce(
          context,
          output,
          hookLogPath,
          setBuffer,
          setSize,
          getBuffer(),
          getSize(),
          recentEvents,
          source
        );
      } while (scanAgain);
    } finally {
      scanning = false;
    }
  };
}

/**
 * 扫描 hooks 日志文件的新增内容。
 *
 * @param {vscode.ExtensionContext} context - 扩展上下文。
 * @param {vscode.OutputChannel} output - 输出面板。
 * @param {string} hookLogPath - hooks 日志路径。
 * @param {(buffer: string) => void} setBuffer - 设置缓存回调。
 * @param {(size: number) => void} setSize - 设置文件大小回调。
 * @param {string} buffer - 当前缓存。
 * @param {number} lastSize - 上次读取到的文件大小。
 * @param {Map<string, number>} recentEvents - 最近处理过的事件 key，用于去重。
 * @param {string} source - 事件来源，codex 或 claude。
 * @returns {Promise<number>} 当前文件大小。
 */
async function scanHookLogOnce(context, output, hookLogPath, setBuffer, setSize, buffer = "", lastSize = 0, recentEvents = new Map(), source = "codex") {
  const stat = await fs.promises.stat(hookLogPath);
  let start = lastSize;
  if (stat.size < lastSize) {
    start = 0;
  }
  if (stat.size === start) {
    return stat.size;
  }

  const stream = fs.createReadStream(hookLogPath, { start, end: stat.size - 1 });
  let chunk = "";
  stream.on("data", (data) => {
    chunk += data.toString("utf8");
  });
  await new Promise((resolve) => stream.on("end", resolve));

  let merged = buffer + chunk;
  const parsed = extractJsonObjects(merged);
  merged = parsed.rest;

  for (const obj of parsed.objects) {
    await handleHookObject(context, output, obj, recentEvents, source);
  }

  if (setBuffer) {
    setBuffer(merged);
  }
  if (setSize) {
    setSize(stat.size);
  }

  return stat.size;
}

/**
 * 从缓冲区中提取 JSON 对象（支持无换行连续 JSON）。
 *
 * @param {string} buffer - 原始缓冲区。
 * @returns {{objects: object[], rest: string}} 已解析对象和剩余未完备缓冲。
 */
function extractJsonObjects(buffer) {
  const objects = [];
  let inString = false;
  let escape = false;
  let depth = 0;
  let startIndex = -1;

  for (let i = 0; i < buffer.length; i += 1) {
    const ch = buffer[i];

    if (escape) {
      escape = false;
      continue;
    }

    if (ch === "\\") {
      if (inString) {
        escape = true;
      }
      continue;
    }

    if (ch === "\"") {
      inString = !inString;
      continue;
    }

    if (inString) {
      continue;
    }

    if (ch === "{") {
      if (depth === 0) {
        startIndex = i;
      }
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0 && startIndex !== -1) {
        const jsonText = buffer.slice(startIndex, i + 1);
        try {
          objects.push(JSON.parse(jsonText));
        } catch (error) {
          // 解析失败的对象留到下次（保守处理）
          return { objects, rest: buffer.slice(startIndex) };
        }
        startIndex = -1;
      }
    }
  }

  const rest = startIndex !== -1 ? buffer.slice(startIndex) : "";
  return { objects, rest };
}

/**
 * 处理 hooks JSON 对象。
 *
 * @param {vscode.ExtensionContext} context - 扩展上下文。
 * @param {vscode.OutputChannel} output - 输出面板。
 * @param {object} payload - hooks 事件对象。
 * @param {Map<string, number>} recentEvents - 最近处理过的事件 key，用于去重。
 * @param {string} source - 事件来源，codex 或 claude。
 * @returns {Promise<void>} 写入完成后 resolve。
 */
async function handleHookObject(context, output, payload, recentEvents, source) {
  const isCodexTurnComplete = source === "codex" && payload && payload.type === "agent-turn-complete";
  if (!payload || (!isCodexTurnComplete && payload.hook_event_name !== "Stop" && payload.hook_event_name !== "UserPromptSubmit")) {
    return;
  }

  if (isDuplicateHookEvent(payload, source, recentEvents)) {
    return;
  }

  if (isCodexTurnComplete) {
    if (isCodexTitleGenerationPayload(payload)) {
      return;
    }
    if (finishCodexTask()) {
      notifyStop(output, "Codex");
    }
    return;
  }

  if (payload.hook_event_name === "UserPromptSubmit") {
    if (source === "codex") {
      if (isCodexTitleGenerationPayload(payload)) {
        return;
      }
      notifyStart(output, "Codex");
    } else if (source === "claude") {
      notifyStart(output, "Claude Code");
    }
    return;
  }

  if (source === "claude") {
    notifyStop(output, "Claude Code");
  } else {
    return;
  }
}

/**
 * 标记 Codex 真实任务结束。
 *
 * @returns {boolean} 当前确实存在运行中任务时返回 true。
 */
function finishCodexTask() {
  if (!isTaskRunning("Codex")) {
    return false;
  }
  setTaskRunning("Codex", false);
  updateAgentStatus("Codex", "ended");
  return true;
}

/**
 * 判断 hooks 事件是否已经处理过。
 *
 * @param {object} payload - hooks 事件对象。
 * @param {string} source - 事件来源，codex 或 claude。
 * @param {Map<string, number>} recentEvents - 最近处理过的事件 key。
 * @returns {boolean} 已处理过返回 true。
 */
function isDuplicateHookEvent(payload, source, recentEvents) {
  const now = Date.now();
  const eventKey = createHookEventKey(payload, source);
  const ttlMs = payload.turn_id ? 5 * 60 * 1000 : 10 * 1000;
  const maxTtlMs = 5 * 60 * 1000;

  // 清理过期 key，避免插件长时间运行后 Map 无限制增长。
  for (const [key, timestamp] of recentEvents) {
    if (now - timestamp > maxTtlMs) {
      recentEvents.delete(key);
    }
  }

  const lastSeenAt = recentEvents.get(eventKey) || 0;
  if (lastSeenAt && now - lastSeenAt <= ttlMs) {
    return true;
  }

  recentEvents.set(eventKey, now);
  return false;
}

/**
 * 为 hooks 事件生成稳定的去重 key。
 *
 * @param {object} payload - hooks 事件对象。
 * @param {string} source - 事件来源，codex 或 claude。
 * @returns {string} 可用于最近事件 Map 的 key。
 */
function createHookEventKey(payload, source) {
  if (payload.turn_id) {
    return `${source}:${payload.hook_event_name || "unknown"}:turn:${payload.turn_id}`;
  }
  if (payload["turn-id"]) {
    return `${source}:${payload.type || payload.hook_event_name || "unknown"}:turn:${payload["turn-id"]}`;
  }

  // 某些 Codex/Claude 版本的 Stop payload 可能没有 turn_id。
  // 这里退回到完整 payload 内容和较短去重窗口，主要用于拦截同一段日志被 watch/轮询重复读取的情况。
  return `${source}:payload:${JSON.stringify(payload)}`;
}

/**
 * 判断 Codex notify payload 是否来自内部“新会话标题生成”任务。
 *
 * Codex 在真实用户任务前后可能会额外跑一次标题生成，这次也会触发
 * agent-turn-complete。它的 input-messages 含有固定的标题生成系统提示，
 * 因此这里按该提示过滤，避免把标题生成误报为一次任务结束。
 *
 * @param {object} payload - Codex notify 传入的 agent-turn-complete payload。
 * @returns {boolean} 属于标题生成任务时返回 true。
 */
function isCodexTitleGenerationPayload(payload) {
  const inputMessages = Array.isArray(payload && payload["input-messages"]) ? payload["input-messages"] : [];
  return inputMessages.some((message) => {
    const text = String(message || "");
    return text.includes("Generate a concise UI title") ||
      text.includes("job is to provide a short title for a task") ||
      text.includes("Generate a clear, informative task title");
  });
}

/**
 * 触发开始事件输出。
 *
 * @param {vscode.OutputChannel} output - 输出面板。
 * @param {string} label - 来源名称（如 Codex）。
 * @returns {void} 本函数不返回业务数据；开始事件只写输出面板，不弹 VS Code 提示框。
 */
function notifyStart(output, label) {
  const message = vibeMessage("{0} started", label);
  setTaskRunning(label, true);
  updateAgentStatus(label, "running");
  output.appendLine(message);
  notifyExternalHook(output, "Status", message, label, "running");
}

/**
 * 触发结束提醒。
 *
 * @param {vscode.OutputChannel} output - 输出面板。
 * @param {string} label - 来源名称（如 Codex / Claude Code）。
 * @returns {void} 本函数不返回业务数据。
 */
function notifyStop(output, label) {
  setTaskRunning(label, false);
  updateAgentStatus(label, "ended");

  const config = getConfig();
  if (!config.get("notifyEnabled", true)) {
    return;
  }

  const message = vibeMessage("{0} finished", label);
  notifyExternalHook(output, "Status", message, label, "ended");

  const cooldownSeconds = Number(config.get("notifyCooldownSeconds", 3)) || 3;
  if (isInCooldown(label, cooldownSeconds)) {
    return;
  }

  output.appendLine(message);

  const useNotification = config.get("notifyInNotification", true);
  if (useNotification) {
    vscode.window.showInformationMessage(message);
  }

}

/**
 * 向外部 hook 事件文件追加一条事件，供第三方提醒软件监听。
 *
 * @param {vscode.OutputChannel} output - 输出面板，用于记录外部 hook 写入失败等信息。
 * @param {string} eventName - 外部事件名称，例如 Status。
 * @param {string} message - 已生成的提醒文案。
 * @param {string} label - 来源名称（如 Codex / Claude Code）。
 * @param {string} status - 外露状态：idle、running 或 ended。
 * @returns {void} 本函数不返回业务数据；文件写入异步执行，避免阻塞 VS Code 通知。
 */
function notifyExternalHook(output, eventName, message, label, status) {
  const config = getConfig();
  if (!config.get("notifyInExternalHook", false)) {
    return;
  }

  const externalHookLogPath = expandHomePath(config.get("externalHookLogPath", "~/.vibe-ding/external-hook-events.jsonl"));
  const event = createExternalHookEvent(eventName, message, label, status);
  appendJsonLine(externalHookLogPath, event)
    .then(() => {
      output.appendLine(vibeMessage("External hook event written: {0}", externalHookLogPath));
    })
    .catch((error) => {
      output.appendLine(vibeMessage("Failed to write external hook event: {0}", formatErrorMessage(error)));
    });
}

/**
 * 创建外部 hook 事件对象。
 *
 * @param {string} eventName - 外部事件名称，例如 Status。
 * @param {string} message - 提醒软件可直接展示的消息。
 * @param {string} label - 来源名称（如 Codex / Claude Code）。
 * @param {string} status - 外露状态：idle、running 或 ended。
 * @returns {object} 可被 JSON.stringify 序列化的一条外部 hook 事件。
 */
function createExternalHookEvent(eventName, message, label, status) {
  return {
    event: eventName,
    status,
    statusText: getExternalStatusText(status),
    label,
    message,
    extension: "vibe-ding",
    remoteName: vscode.env.remoteName || "",
    platform: process.platform,
    hostname: os.hostname(),
    workspaceFolder: getFirstWorkspaceFolderPath(),
    timestamp: new Date().toISOString()
  };
}

/**
 * 将外露状态转换为本地化展示文案。
 *
 * @param {string} status - 外露状态：idle、running 或 ended。
 * @returns {string} 本地化状态文案。
 */
function getExternalStatusText(status) {
  if (status === "running") {
    return localize("Running");
  }
  if (status === "ended") {
    return localize("Task finished");
  }
  return localize("No task");
}

/**
 * 获取第一个工作区目录路径，帮助外部提醒软件区分事件来自哪个项目。
 *
 * @returns {string} 工作区目录路径；没有打开工作区时返回空字符串。
 */
function getFirstWorkspaceFolderPath() {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return "";
  }

  return folders[0].uri.fsPath;
}

/**
 * 将对象以 JSONL 形式追加到目标文件，并在需要时自动创建父目录。
 *
 * @param {string} filePath - JSONL 事件文件路径。
 * @param {object} payload - 要写入的一条事件对象。
 * @returns {Promise<void>} 写入完成后 resolve。
 */
async function appendJsonLine(filePath, payload) {
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  await fs.promises.appendFile(filePath, `${JSON.stringify(payload)}\n`, "utf8");
}

/**
 * 初始化 VS Code 状态栏图标。
 *
 * 状态栏文字只支持 VS Code 内置 Codicon 图标语法，不能直接嵌入 Codex/Claude 的产品 SVG。
 * 因此这里使用两个相邻状态栏项，每项只显示 Agent 图标；运行状态通过图标颜色表达。
 *
 * @param {vscode.ExtensionContext} context - 扩展上下文，用于托管状态栏项生命周期。
 * @returns {void} 本函数不返回业务数据。
 */
function initializeStatusBarItems(context) {
  const items = new Map();
  items.set("Claude Code", createAgentStatusBarItem("Claude Code", "$(vibe-ding-claude)", 10001));
  items.set("Codex", createAgentStatusBarItem("Codex", "$(vibe-ding-codex)", 10000));
  globalThis.__vibeDingStatusBarItems = items;
  globalThis.__vibeDingAgentStatuses = new Map();
  for (const item of items.values()) {
    context.subscriptions.push(item);
  }
  registerClearEndedStatusCommand(context);
  registerStatusBarConfigurationWatcher(context);

  updateAgentStatus("Claude Code", "idle");
  updateAgentStatus("Codex", "idle");
}

/**
 * 创建单个 Agent 的状态栏图标组。
 *
 * @param {string} label - Agent 名称，例如 Codex 或 Claude Code。
 * @param {string} icon - VS Code Codicon 图标文本，例如 $(code)。
 * @param {number} priority - 状态栏排序优先级。
 * @returns {vscode.StatusBarItem} 创建好的状态栏项。
 */
function createAgentStatusBarItem(label, icon, priority) {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, priority);
  item.text = icon;
  item.name = localize("Vibe Ding {0} status", label);
  item.command = "vibeDing.clearEndedStatus";
  item.tooltip = localize("Click to dismiss reminder");
  item.accessibilityInformation = {
    label: localize("{0}, click to dismiss reminder", label)
  };
  item.color = getStatusBarColor("idle");
  return item;
}

/**
 * 注册状态栏点击命令。
 *
 * 点击状态栏时，只把 ended 状态重置为 idle；running 状态保持不变，避免误清正在执行的任务。
 *
 * @param {vscode.ExtensionContext} context - 扩展上下文，用于托管命令生命周期。
 * @returns {void} 本函数不返回业务数据。
 */
function registerClearEndedStatusCommand(context) {
  const disposable = vscode.commands.registerCommand("vibeDing.clearEndedStatus", () => {
    clearEndedAgentStatuses();
  });
  context.subscriptions.push(disposable);
}

/**
 * 监听状态栏显示开关配置变化。
 *
 * @param {vscode.ExtensionContext} context - 扩展上下文，用于托管配置监听器生命周期。
 * @returns {void} 本函数不返回业务数据。
 */
function registerStatusBarConfigurationWatcher(context) {
  const disposable = vscode.workspace.onDidChangeConfiguration((event) => {
    if (
      event.affectsConfiguration(`${CONFIG_SECTION}.language`) ||
      event.affectsConfiguration(`${CONFIG_SECTION}.showCodexStatusBar`) ||
      event.affectsConfiguration(`${CONFIG_SECTION}.showClaudeStatusBar`)
    ) {
      refreshAgentStatusBarVisibility();
    }
  });
  context.subscriptions.push(disposable);
}

/**
 * 按当前设置刷新所有 Agent 状态栏图标的显示/隐藏。
 *
 * @returns {void} 本函数不返回业务数据。
 */
function refreshAgentStatusBarVisibility() {
  const statuses = globalThis.__vibeDingAgentStatuses;
  if (!statuses) {
    return;
  }

  for (const [label, status] of statuses) {
    updateAgentStatus(label, status || "idle");
  }
}

/**
 * 将所有已结束状态重置为无任务。
 *
 * @returns {void} 本函数不返回业务数据。
 */
function clearEndedAgentStatuses() {
  const statuses = globalThis.__vibeDingAgentStatuses;
  if (!statuses) {
    return;
  }

  for (const [label, status] of statuses) {
    if (status === "ended") {
      setTaskRunning(label, false);
      updateAgentStatus(label, "idle");
    }
  }
}

/**
 * 更新状态栏图标状态。
 *
 * @param {string} label - Agent 名称，例如 Codex 或 Claude Code。
 * @param {string} status - 状态：idle、running 或 ended。
 * @returns {void} 本函数不返回业务数据。
 */
function updateAgentStatus(label, status) {
  const items = globalThis.__vibeDingStatusBarItems;
  const statuses = globalThis.__vibeDingAgentStatuses;
  if (!items || !statuses) {
    return;
  }

  const item = items.get(label);
  if (!item) {
    return;
  }

  statuses.set(label, status);
  item.name = localize("Vibe Ding {0} status", label);
  item.tooltip = localize("Click to dismiss reminder");
  item.accessibilityInformation = {
    label: localize("{0}, click to dismiss reminder", label)
  };
  item.color = getStatusBarColor(status);
  if (isAgentStatusBarVisible(label)) {
    item.show();
  } else {
    item.hide();
  }
}

/**
 * 判断某个 Agent 的状态栏图标是否应显示。
 *
 * @param {string} label - Agent 名称，例如 Codex 或 Claude Code。
 * @returns {boolean} 当前配置允许显示时返回 true。
 */
function isAgentStatusBarVisible(label) {
  const configKey = getAgentStatusBarConfigKey(label);
  if (!configKey) {
    return true;
  }
  return getConfig().get(configKey, true);
}

/**
 * 获取 Agent 对应的状态栏显示配置键。
 *
 * @param {string} label - Agent 名称，例如 Codex 或 Claude Code。
 * @returns {string} 配置键名称；未知 Agent 返回空字符串。
 */
function getAgentStatusBarConfigKey(label) {
  if (label === "Codex") {
    return "showCodexStatusBar";
  }
  if (label === "Claude Code") {
    return "showClaudeStatusBar";
  }
  return "";
}

/**
 * 获取状态栏图标颜色。
 *
 * @param {string} status - 状态：idle、running 或 ended。
 * @returns {vscode.ThemeColor} 对应状态的主题颜色。
 */
function getStatusBarColor(status) {
  if (status === "running") {
    return new vscode.ThemeColor("charts.green");
  }
  if (status === "ended") {
    return new vscode.ThemeColor("charts.red");
  }
  return new vscode.ThemeColor("disabledForeground");
}

/**
 * 判断是否处于提醒冷却期。
 *
 * @param {string} label - 提醒来源标识。
 * @param {number} cooldownSeconds - 冷却秒数。
 * @returns {boolean} 需要跳过提醒返回 true。
 */
function isInCooldown(label, cooldownSeconds) {
  if (!globalThis.__vibeDingLastNotify) {
    globalThis.__vibeDingLastNotify = new Map();
  }
  const map = globalThis.__vibeDingLastNotify;
  const now = Date.now();
  const last = map.get(label) || 0;
  if (now - last < cooldownSeconds * 1000) {
    return true;
  }
  map.set(label, now);
  return false;
}

/**
 * 设置任务运行状态。
 *
 * @param {string} label - 任务来源名称，例如 Codex 或 Claude Code。
 * @param {boolean} running - 是否处于运行中。
 * @returns {void} 本函数不返回业务数据。
 */
function setTaskRunning(label, running) {
  if (!globalThis.__vibeDingTaskRunning) {
    globalThis.__vibeDingTaskRunning = new Map();
  }
  globalThis.__vibeDingTaskRunning.set(label, Boolean(running));
}

/**
 * 查询任务是否处于运行中。
 *
 * @param {string} label - 任务来源名称，例如 Codex 或 Claude Code。
 * @returns {boolean} 正在运行时返回 true。
 */
function isTaskRunning(label) {
  if (!globalThis.__vibeDingTaskRunning) {
    return false;
  }
  return Boolean(globalThis.__vibeDingTaskRunning.get(label));
}

/**
 * 获取配置对象。
 *
 * @returns {vscode.WorkspaceConfiguration} 配置对象。
 */
function getConfig() {
  return vscode.workspace.getConfiguration(CONFIG_SECTION);
}

/**
 * 展开 ~ 路径。
 *
 * @param {string} value - 可能包含 ~ 的路径。
 * @returns {string} 展开后的路径。
 */
function expandHomePath(value) {
  if (!value) {
    return value;
  }
  if (value.startsWith("~")) {
    return path.join(os.homedir(), value.slice(1));
  }
  return value;
}

/**
 * 将字符串转换为 TOML 双引号字符串。
 *
 * @param {string} value - 要写入 TOML 的原始字符串。
 * @returns {string} 可安全放入 TOML 的字符串字面量。
 */
function toTomlString(value) {
  return `"${String(value).replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"`;
}

/**
 * 将字符串转换为 POSIX shell 单引号参数。
 *
 * @param {string} value - 要作为 shell 参数使用的原始字符串。
 * @returns {string} 可安全拼接进 shell 脚本的单引号参数。
 */
function shellQuote(value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

module.exports = {
  activate,
  deactivate
};
