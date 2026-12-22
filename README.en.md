<div align="center">

<img src="./assets/icon.svg" alt="Better DSH logo" width="128" />
<br /><br />

# Better DSH

**Interface and feature enhancements for DeepSeek Harness**

**English** · [简体中文](./README.md)

![Version](https://img.shields.io/badge/version-1.8.0-4c6ef5?style=flat-square)
![DSH](https://img.shields.io/badge/DSH-0.3.0--rc.4-5f3dc4?style=flat-square)

</div>

You can install, enable, or disable each plugin independently in [DeepSeek Harness](https://www.deepseek.com) (DSH). Plugins are **disabled after installation**; enable only the ones you need on the Plugins page.

## Plugins

| Plugin | What it does |
| --- | --- |
| ⏪ [Rewind](./packages/rewind-silicon-based/) | Rewind to a message and optionally restore files. **Discarded messages are permanently deleted.** |
| 📊 [\[Silicon-based\] Generative UI](./packages/gen-ui-silicon-based/) | Present replies with structured layouts, data charts, and Mermaid diagrams, with source viewing, zoom previews, and SVG and PNG export. |
| 🎛️ [Model picker](./packages/model-picker-silicon-based/) | Find and switch models across providers with automatically matched icons. |
| 🐳 [Better subagents](./packages/subagents-silicon-based/) | Manage delegation limits, the default model and the allowed models in **Subagents**. Create reusable subagent templates. |
| ✨ [Prompt optimizer](./packages/prompt-optimizer-silicon-based/) | Click the wand beside Send to rewrite the prompt in your composer more clearly. |
| ❄️ [Atmosphere](./packages/composer-effects-silicon-based/) | Add animated snow, frost and other effects to the composer. |
| ⚙️ [DSH Silicon-based settings](./packages/settings-silicon-based/) | Manage settings for supported plugins in one place; open it from Settings or the **DSH Silicon-based settings** entry in the main sidebar. |
| 🗑️ [Delete session](./packages/delete-session-silicon-based/) | Permanently delete local session logs. **This cannot be undone.** |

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

## Compatibility

- Rewind requires exactly DSH `0.3.0-rc.4` and relies on its internal session lifecycle. It blocks conversation deletion if the writer or session state cannot be verified.
- Generative UI, Prompt optimizer and Better subagents require DeepSeek Harness `^0.3.0-rc.4`. DSH Silicon-based settings requires `^0.3.0-rc.3`. The other plugins support `^0.3.0-rc.2`.
- For DSH's Web interface, including the Web interface inside the desktop app.

## Installation

Each plugin is a standalone package; install the ones you need. The repository root is not a DSH bundle. Run `npm ci` in the repository root before installing DSH Silicon-based settings or Rewind from a local checkout.

1. Open **Plugins → Add plugin** and choose the plugin directories you want, or call `plugin_manager`'s `install_bundle` with a directory's absolute path as `target`:
   - `packages/delete-session-silicon-based`
   - `packages/rewind-silicon-based`
   - `packages/model-picker-silicon-based`
   - `packages/subagents-silicon-based`
   - `packages/prompt-optimizer-silicon-based`
   - `packages/composer-effects-silicon-based`
   - `packages/settings-silicon-based`
   - `packages/gen-ui-silicon-based`
2. **Plugins are disabled after installation** and do nothing until you opt in. Enable only what you need on the **Plugins** page; each package has its own switch. Install everything first and turn plugins on one at a time, so a new install never conflicts with your existing plugins.
3. Refresh the interface to see each package's name and description.

When installing directly from Git, point each package at its own subdirectory in this repository and pin a full commit. Installing the repository root gives you no plugin.

When upgrading from the former Mermaid plugin, disable `mermaid-silicon-based` first, then install and enable **[Silicon-based] Generative UI**, so both plugins do not claim `mermaid` code blocks at the same time; the new plugin does not modify the old plugin instance automatically. The plugin does not read the old plugin's display preferences or Host config (old storage keys and config files are kept), so diagram display preferences start from defaults and must be chosen again.

## Using subagents

1. Open **Subagents → Custom subagents** in the sidebar and click **New**. Enter a name, description and system prompt in the dialog. Choose an avatar, model and permissions as needed, then save.
2. **Default subagent** stays at the top. You can edit its name, avatar, prompt, model and permissions, including the existing default model. Its description is fixed and it cannot be deleted. Its ID remains `default` after renaming.
3. Agents can call `list_subagent_templates` for template IDs, names and descriptions. Pass an ID or unique name as `template` to `subagent` or `subagent_fork`. If no specialist fits, use `template: "default"` or omit `template`. Unknown names fail. Existing child sessions keep their original prompt after template edits or deletion.
4. A fresh session uses the explicit model, specialist model, default subagent’s model or parent model, in that order. A fork uses the specialist model or parent model. With model permissions off, agents can explicitly request only the parent model. With permissions on, explicit choices and specialist models must be on the saved allowlist. The default model is independent of the list.
5. A template can inherit or narrow the parent’s permissions. Delegation fails if the template requires more access. Children retain DSH’s noninteractive approval policy.
6. Use `send_message` to continue an idle child conversation. `wait_agent` returns when input is pending for the next step or the timeout expires. An `@` mention only adds context.

## Data and boundaries

- The plugins add no third-party service, account or telemetry. The model picker uses DSH's existing model directory and `/model` state. Rewind runs locally without calling a model.
- Prompt optimizer sends the draft text at the moment you click to the current model, or the model specified in **DSH Silicon-based settings → General → Prompt optimizer**. No conversation context is sent by default; when **Use conversation context** is enabled, it also sends the locally selected last few turns of plain user/assistant text (1–20 turns, 200–20,000 characters; no tool output, attachments or thinking). It only writes the result back to the composer: it does not send the message or start a conversation. The preference is persisted by DSH Silicon-based settings to `~/.dsh/silicon-based/settings-silicon-based/config-prompt-optimizer-silicon-based.json`; browser `localStorage` is only a cache. Only plain-text drafts are supported, and an edited draft is not overwritten when a result returns.
- Rewind stores local SQLite snapshots under `rewind-silicon-based` in the active DSH profile directory. Snapshots may contain sensitive text. Recording starts when checkpoints are enabled and covers regular UTF-8 files up to 4 MiB in the current workspace written, edited, moved or deleted by DSH file tools. Shell changes, external edits, symbolic links, remote files and binary files are excluded. Expired or incomplete checkpoints prevent file recovery across that range.
- Deletion supports local JSONL storage with an absolute root path, including Zstd compression. It removes individual logs and attempts to clean up the lock file and empty directory. Unknown files, symbolic links, another instance’s write lock, or an inconclusive activity check stop deletion.
- DSH has no official deletion API. Other windows, in-memory sessions and search indexes may temporarily retain old content. If the outcome is unknown, refresh the list to check it first.
- The model picker's provider-rail width and icon preference, atmosphere selection, the bottom-left menu choice (DSH Silicon-based menu or the original one) and Generative UI's Mermaid display preferences are stored in browser `localStorage` and `~/.dsh/silicon-based/settings-silicon-based/config-gen-ui-silicon-based.json`. The legacy Mermaid `dsh.silicon-based.mermaid.settings` and `config-mermaid-silicon-based.json` are no longer read and can be deleted.
- The **Turn off the Auto review confirmation dialog** switch in **DSH Silicon-based settings → General → Auto review** is off by default and persisted by DSH Silicon-based settings. With it on, switching to Auto review from the access mode menu or `/permission` takes effect directly without the experimental-risk dialog; Full access confirmations are unchanged.
- Generative UI includes Mermaid 13, which generates static SVGs in a local Web Worker with interactive links and external images disabled. Each diagram is limited to 50,000 UTF-16 code units, 500 nodes and 600 edges. Exceeding a limit or a 10-second timeout restores the source. The plugin controls the diagram theme.
- With "OpenUI automatic layout" enabled, the model may include `openui` code blocks in replies, which the plugin renders locally as structured layouts, tables and data charts (52 components, charts drawn with AntV G2) without affecting Mermaid blocks. Images and YouTube videos show an information card until you click to load them; buttons inside OpenUI can only change the current view, fill the input draft (nothing is sent automatically) or open an http(s) link on click; HTML views render in a sandboxed iframe with scripts and network access disabled. Programs that cannot be parsed or exceed the limits fall back to the source.
- A completed reply offers "Lay out this reply" in its action row: only that reply is sent to the chosen model, and the result is shown below the reply after it passes validation. You can hide it at any time; the original message is never rewritten and requests are never retried automatically. The layout follows the session model unless you pick another one under "DSH Silicon-based Settings → Generative UI → Manual layout model".
- The model picker replaces DSH’s built-in model menu. Disable it to access Agent Team settings or menu items added by other plugins.
- Better subagents replaces the built-in settings page and writes to `subagent` and `subagent-model-selection-settings`. Templates persist independently to `~/.dsh/silicon-based/config-subagents-silicon-based.json`, without depending on DSH Silicon-based settings being enabled; the legacy `storages/silicon_subagents.json` is migrated once on first load. If the built-in page does not return after disabling the plugin, refresh or restart DSH.
- The plugin replaces delegation, model discovery and control tools exposed by the built-in Standard, Cordis and PTC presets. Chat, Minimal and third-party presets keep their own tools. DSH still runs child sessions and provides the in-session controls for browsing, stopping and continuing them. PTC lookup uses an internal interface verified on DSH 0.3.0-rc.4 and needs retesting on upgrade.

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
│   ├── settings-silicon-based/         DSH Silicon-based settings
│   ├── gen-ui-silicon-based/           Generative UI
│   └── composer-effects-silicon-based/ [Silicon-based] Atmosphere
└── scripts/              client build and plugin tests
```

Each `packages/<name>/` directory is a complete DSH bundle with its own `package.json`, Host entry, Client entry, `cordis.patch.yml`, locale and icon.

## Development

Building Generative UI requires Node.js 20 or newer. The prebuilt client includes the rendering engine and needs no separate Mermaid installation. Use Node.js 24 for Rewind tests with built-in `node:sqlite`. In the DSH desktop environment, run `ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" --test scripts/rewind.test.mjs scripts/subagents.test.mjs` to exercise installed host modules in temporary directories.

```sh
npm ci
npm run build
npm test
```

Run `npm run dev` to rebuild clients as you edit each plugin’s `src/` directory. Commit the generated `client.js` with your changes.

The prompt optimizer ships a deterministic 28-draft evaluation set (vague, already clear, code, constraints, missing input, long drafts and prompt injection):

```sh
node scripts/prompt-optimizer-eval.mjs list
node scripts/prompt-optimizer-eval.mjs dump > eval-input.json
node scripts/prompt-optimizer-eval.mjs score results.json
```

`results.json` is either `[{ "id": "...", "output": "..." }]` or `{ "<id>": "..." }`. The evaluator does not call a model: use `dump` to export the drafts, rewrite them with the real optimizer model, fill in `output`, then run `score`.

### Register plugin settings

DSH Silicon-based settings renders the entire page. In `apply(ctx)`, register your preference store and setters through the optional service. See the [integration guide](docs/settings.md) for examples.

```js
ctx.inject(['siliconSettings'], child => {
  child.effect(() => child.siliconSettings.registerGeneralSection({
    id: 'example-plugin', order: 10, title: () => t('title'),
    store: { subscribe, getSnapshot },
    rows: [{ field: 'enabled', label: () => t('enabled'), onChange: setEnabled }],
  }))
})
```

Use `registerTab` for a dedicated tab and `form` with `switches` for host settings. `child.effect` removes registrations on unload. The settings plugin now rejects custom `Content` components. Update the settings plugin and its contributors together.

## Acknowledgements · Open-source projects

This project uses or redistributes the following open-source projects:

- DeepSeek Harness (DSH official): plugin host and shared UI/API
- [React](https://github.com/facebook/react): plugin UI
- [Mermaid](https://github.com/mermaid-js/mermaid) (including [@mermaid-js/diagram-sankey](https://github.com/mermaid-js/mermaid/tree/develop/packages/diagram-sankey)): conversation diagram rendering
- [DOMPurify](https://github.com/cure53/DOMPurify): rendered-content sanitization
- [esbuild](https://github.com/evanw/esbuild): client builds
- Schemastery (DSH official vendor): plugin config schema
- [Source Han Serif](https://github.com/adobe-fonts/source-han-serif): on-demand font style (SIL OFL 1.1)
- [LXGW WenKai](https://github.com/lxgw/LxgwWenKai): on-demand font style (SIL OFL 1.1)

Font licenses: [Source Han Serif](./packages/settings-silicon-based/assets/SourceHanSerif-LICENSE.txt) and [LXGW WenKai](./packages/settings-silicon-based/assets/LXGWWenKai-LICENSE.txt). Other projects use the licenses in their repositories.

## License

[MIT](./LICENSE)
