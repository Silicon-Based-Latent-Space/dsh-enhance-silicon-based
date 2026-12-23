<div align="center">

<img src="./assets/icon.svg" alt="Better DSH logo" width="128" />
<br /><br />

# Better DSH

**Interface and feature enhancements for DeepSeek Harness**

**English** · [简体中文](./README.md)

![Version](https://img.shields.io/badge/version-1.11.2-4c6ef5?style=flat-square)
![DSH](https://img.shields.io/badge/DSH-0.3.0--rc.4-5f3dc4?style=flat-square)

</div>

You can install, enable, or disable each plugin independently in [DeepSeek Harness](https://www.deepseek.com) (DSH). Plugins are **disabled after installation**; enable only the ones you need on the Plugins page.

## Plugins

| Plugin | What it does |
| --- | --- |
| <img src="./packages/rewind-silicon-based/icon.svg" width="20" height="20" alt="" /> [Rewind](./packages/rewind-silicon-based/) | Rewind to a message and optionally restore files. **Discarded messages are permanently deleted.** |
| <img src="./packages/gen-ui-silicon-based/icon.svg" width="20" height="20" alt="" /> [\[Silicon-based\] Generative UI](./packages/gen-ui-silicon-based/) | Present replies with structured layouts, data charts, and Mermaid diagrams, with source viewing, zoom previews, and SVG and PNG export. |
| <img src="./packages/model-picker-silicon-based/icon.svg" width="20" height="20" alt="" /> [Model picker](./packages/model-picker-silicon-based/) | Find and switch models across providers with automatically matched icons. |
| <img src="./packages/subagents-silicon-based/icon.svg" width="20" height="20" alt="" /> [Better subagents](./packages/subagents-silicon-based/) | Manage delegation limits, the default model and the allowed models in **Subagents**. Create reusable subagent templates. |
| <img src="./packages/prompt-optimizer-silicon-based/icon.svg" width="20" height="20" alt="" /> [Prompt optimizer](./packages/prompt-optimizer-silicon-based/) | Click the wand beside Send to rewrite the prompt in your composer more clearly. |
| <img src="./packages/wake-lock-silicon-based/icon.svg" width="20" height="20" alt="" /> [\[Silicon-based\] Keep awake](./packages/wake-lock-silicon-based/) | Keep the computer or display awake when needed. |
| <img src="./packages/composer-predict-silicon-based/icon.svg" width="20" height="20" alt="" /> [Composer Predict](./packages/composer-predict-silicon-based/) | Preview a suggested follow-up in the empty composer after a reply. Press `Tab` to edit it. |
| <img src="./packages/composer-effects-silicon-based/icon.svg" width="20" height="20" alt="" /> [Atmosphere](./packages/composer-effects-silicon-based/) | Add animated snow, frost and other effects to the composer. |
| <img src="./packages/settings-silicon-based/icon.svg" width="20" height="20" alt="" /> [DSH Silicon-based settings](./packages/settings-silicon-based/) | Manage settings for supported plugins in one place; open it from Settings or the **DSH Silicon-based settings** entry in the main sidebar. The workspace row's **Edit workspace** action is also provided by this plugin. |
| <img src="./packages/delete-session-silicon-based/icon.svg" width="20" height="20" alt="" /> [Delete session](./packages/delete-session-silicon-based/) | Permanently delete local session logs. **This cannot be undone.** |
| <img src="./packages/notifications-silicon-based/icon.svg" width="20" height="20" alt="" /> [System notifications](./packages/notifications-silicon-based/) | Notify when an agent needs input, completes a task or fails, with configurable switches and sound. |

<details>
<summary>Rewind behavior and file recovery</summary>

- Click **Rewind to here** beside a message. Selecting your own message removes it and returns its text to the composer by default. Existing drafts take priority. Reattach files manually. Selecting an AI reply keeps it.
- Rewind changes the session ID and deletes the original log without keeping an archive or branch. Restoring files removes files created after the checkpoint. Review the diff and explicitly skip conflicts to proceed.
- By default, Rewind keeps 100 file checkpoints per session and up to 1 GiB of snapshots overall. Adjust these limits under **DSH Silicon-based settings → Rewind**.

</details>

<details>
<summary>Mermaid shortcuts</summary>

- In chat, hold `⌘` (`Ctrl` on Windows and Linux) and scroll to zoom. Drag to pan. With the diagram focused, use `+` / `-` to zoom, `0` to reset, `←` / `→` to pan horizontally and `Shift + ↑` / `Shift + ↓` to pan vertically.
- Click a diagram to open the preview. Press `W` to fit the width, `0` to fit the window, `1` for actual size or `Esc` to close.

</details>

<details>
<summary>System notification behavior and limits</summary>

- Agent-needs-input (approval or question requests) notifies only if the request is still unanswered after about half a second. Task completion means one top-level session turn ended normally and is not reported between automatic goal rounds. Failures, plus a token-limit stop, a blocked user message, or a stopped goal, use the task-failure switch and say "Task stopped".
- The dedicated **Notifications** tab at the top of **DSH Silicon-based settings** has, in order: enable notifications, agent task completion, agent needs input, task failure, notify when focused, and notification sound (Off / System default / Silicon-based). Notifications are never written to the session log or sent to the model.
- By default notifications are suppressed while the DSH window is focused; **Notify when focused** enables them then too. The page reports its focus state only to the local Host, with no network traffic.
- Notifications come from system commands: on macOS the plugin prefers the optional `terminal-notifier` (`brew install terminal-notifier`, then allow it under System Settings → Notifications the first time; clicking a notification returns to DSH) and falls back to `osascript` when it is missing or not allowed (the system may show Script Editor as the sender, and clicking opens it). Windows uses PowerShell and Linux uses `notify-send`. Allow notifications for that application in your OS. System default uses the OS notification sound; Silicon-based plays a short bundled chime (`afplay` on macOS, SoundPlayer on Windows, `paplay` on Linux).
- The plugin only observes; it never changes an approval or question result. Subagent completions are not announced separately.

</details>

## Preview

| Generative UI · Inline diagram |
| :---: |
| <img src="./assets/mermaid.png" alt="A light-theme Mermaid sequence diagram showing how the chat and local renderer interact, with source, copy, export and preview controls" width="800" /> |

| Model picker | Delete session |
| :---: | :---: |
| <img src="./assets/model-picker.png" alt="Model picker" width="400" /> | <img src="./assets/delete-session.png" alt="Delete session" width="180" /> |

| Ambient effects · Snow & frost |
| :---: |
| <img src="./assets/seasonal-atmosphere.png" alt="Pale blue snow falls above the new session composer, with a snowdrift along the top and frost in the upper right and both lower corners" width="900" /> |

| Workspace editor (DSH Silicon-based settings) · Dark | Workspace editor (DSH Silicon-based settings) · Light |
| :---: | :---: |
| <img src="./assets/workspace-editor-dark.png" alt="The workspace editor in a dark theme: the selected folder icon takes the chosen red, with source folders, workspace name, fifteen workspace icons and fifteen workspace colors, and Cancel and Save actions" width="450" /> | <img src="./assets/workspace-editor-light.png" alt="The same workspace editor in a light theme" width="450" /> |

## Compatibility

- Rewind requires exactly DSH `0.3.0-rc.4` and relies on its internal session lifecycle. It blocks conversation deletion if the writer or session state cannot be verified.
- Generative UI, Prompt optimizer, Keep awake, Composer Predict, Better subagents and System notifications require DeepSeek Harness `^0.3.0-rc.4`. DSH Silicon-based settings requires `^0.3.0-rc.3`. The other plugins support `^0.3.0-rc.2`.
- For DSH's Web interface, including the Web interface inside the desktop app.

## Installation

Each plugin is a standalone package; install the ones you need. The repository root is not a DSH bundle. Run `npm ci` in the repository root before installing DSH Silicon-based settings or Rewind from a local checkout.

1. Open **Plugins → Add plugin** and choose the plugin directories you want, or call `plugin_manager`'s `install_bundle` with a directory's absolute path as `target`:
   - `packages/delete-session-silicon-based`
   - `packages/rewind-silicon-based`
   - `packages/model-picker-silicon-based`
   - `packages/subagents-silicon-based`
   - `packages/prompt-optimizer-silicon-based`
   - `packages/wake-lock-silicon-based`
   - `packages/composer-predict-silicon-based`
   - `packages/composer-effects-silicon-based`
   - `packages/settings-silicon-based`
   - `packages/gen-ui-silicon-based`
   - `packages/notifications-silicon-based`
2. **Plugins are disabled after installation** and do nothing until you opt in. Enable only what you need on the **Plugins** page; each package has its own switch. Install everything first and turn plugins on one at a time, so a new install never conflicts with your existing plugins.
3. Refresh the interface to see each package's name and description.

When installing directly from Git, point each package at its own subdirectory in this repository and pin a full commit. Installing the repository root gives you no plugin.

When upgrading from the former Mermaid plugin, disable `mermaid-silicon-based` first, then install and enable **[Silicon-based] Generative UI**, so both plugins do not claim `mermaid` code blocks at the same time; the new plugin does not modify the old plugin instance automatically. The plugin does not read the old plugin's display preferences or Host config (old storage keys and config files are kept), so diagram display preferences start from defaults and must be chosen again.

## Data and boundaries

The plugins add no third-party service, account or telemetry. One line per plugin:

- **Rewind**: snapshots stay local under `rewind-silicon-based` and may contain sensitive text, covering regular UTF-8 files up to 4 MiB that DSH file tools changed in the current workspace.
- **Generative UI**: Mermaid and OpenUI render locally and fall back to the source when a limit is exceeded or parsing fails; images and links make no request before you click, and manual layout sends only that reply.
- **Delete session**: removes local JSONL logs only; DSH has no official deletion API, so other windows, in-memory sessions and search indexes may briefly retain old content.
- **Model picker**: reuses DSH’s model directory and `/model` state, and replaces the built-in model menu.
- **Better subagents**: templates persist to `~/.dsh/silicon-based/config-subagents-silicon-based.json`; the plugin replaces the built-in settings page and takes over delegation tools of the Standard, Cordis and PTC presets.
- **Prompt optimizer**: sends the draft to the chosen model on click, plus the last few turns of plain text when **Use conversation context** is on; the result only fills the composer.
- **Keep awake**: blocks idle sleep or display sleep locally with macOS `caffeinate`. macOS only.
- **Composer Predict**: each prediction sends recent user and assistant text in one extra model call. It follows the session model unless you choose another model and how many recent messages to use as context under **DSH Silicon-based settings → General → Composer Predict**. Failed predictions are skipped and suggestions are never sent automatically. The collection takes over when standalone 0.2.0 is also enabled. Disable older standalone versions first.
- **Atmosphere**: local animation only, no network.
- **DSH Silicon-based settings**: plugin preferences live under `~/.dsh/silicon-based/settings-silicon-based/` with `localStorage` as a cache; **Turn off the Auto review confirmation dialog** is off by default. Workspace editor icons, colors and extra source folders live in the same unified store (`config-workspace-editor.json`), keyed by workspace id. The primary folder is the session working directory; secondary folders are available to the model and become additional writable roots in `workspace-write` mode.
- **System notifications**: reads DSH events and the window focus state locally, then raises notifications through system commands; the body only carries the session title, tool, question or error summary, never the agent's reply text, and is not written to the log, sent to the model, or sent over the network.

## Project structure

```text
dsh-enhance-silicon-based/
├── package.json          private workspace manifest, not a DSH bundle
├── assets/               project logo and UI previews
├── packages/
│   ├── rewind-silicon-based/           [Silicon-based] Rewind
│   ├── delete-session-silicon-based/   [Silicon-based] Delete session
│   ├── model-picker-silicon-based/     [Silicon-based] Model picker
│   ├── subagents-silicon-based/        [Silicon-based] Better subagents
│   ├── prompt-optimizer-silicon-based/ [Silicon-based] Prompt optimizer
│   ├── wake-lock-silicon-based/        [Silicon-based] Keep awake
│   ├── composer-predict-silicon-based/ [Silicon-based] Composer Predict
│   ├── settings-silicon-based/         DSH Silicon-based settings
│   ├── gen-ui-silicon-based/           Generative UI
│   ├── composer-effects-silicon-based/ [Silicon-based] Atmosphere
│   └── notifications-silicon-based/    [Silicon-based] System notifications
└── scripts/              client build and plugin tests
```

Each `packages/<name>/` directory is a complete DSH bundle with its own `package.json`, Host entry, Client entry, `cordis.patch.yml`, locale and icon.

## Development

Node.js 20 or newer is required:

```sh
npm ci
npm run build
npm test
```

Use `npm run dev` to rebuild clients as you edit each plugin’s `src/` directory, and include the generated `client.js` in the commit.

The prompt optimizer ships a 28-draft evaluation set with `list`, `dump` and `score` subcommands (`node scripts/prompt-optimizer-eval.mjs <list|dump|score>`). The script does not call a model: `dump` exports the drafts, fill `output` with the real model’s rewrites, then run `score`.

### Register plugin settings

In `apply(ctx)`, register your preference store and setters through the optional `siliconSettings` service; DSH Silicon-based settings renders the whole page. See the [integration guide](docs/settings.md).

```js
ctx.inject(['siliconSettings'], child => {
  child.effect(() => child.siliconSettings.registerGeneralSection({
    id: 'example-plugin', order: 10, title: () => t('title'),
    store: { subscribe, getSnapshot },
    rows: [{ field: 'enabled', label: () => t('enabled'), onChange: setEnabled }],
  }))
})
```

Use `registerTab` for a dedicated tab and `form` with `switches` for host settings; `child.effect` removes registrations on unload.

## Acknowledgements · Open-source projects

This project uses or redistributes the following open-source projects:

- [Mermaid](https://github.com/mermaid-js/mermaid) (including [@mermaid-js/diagram-sankey](https://github.com/mermaid-js/mermaid/tree/develop/packages/diagram-sankey)): conversation diagram rendering
- [DOMPurify](https://github.com/cure53/DOMPurify): rendered-content sanitization
- [Source Han Serif](https://github.com/adobe-fonts/source-han-serif): on-demand font style (SIL OFL 1.1)
- [LXGW WenKai](https://github.com/lxgw/LxgwWenKai): on-demand font style (SIL OFL 1.1)

Font licenses: [Source Han Serif](./packages/settings-silicon-based/assets/SourceHanSerif-LICENSE.txt) and [LXGW WenKai](./packages/settings-silicon-based/assets/LXGWWenKai-LICENSE.txt). Other projects use the licenses in their repositories.

## Special thanks

- [Y1X1n](https://github.com/Y1X1n): provided a large amount of token support for this project’s development.

## License

[MIT](./LICENSE)
