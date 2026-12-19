<div align="center">

<img src="./assets/icon.svg" alt="Better DSH logo" width="128" />
<br /><br />

# Better DSH

**Interface and feature enhancements for DeepSeek Harness**

**English** · [简体中文](./README.md)

![Version](https://img.shields.io/badge/version-1.6.0-4c6ef5?style=flat-square)
![DSH](https://img.shields.io/badge/DSH-0.3.0--rc.4-5f3dc4?style=flat-square)

</div>

You can install, enable, or disable each plugin independently in [DeepSeek Harness](https://www.deepseek.com) (DSH). Plugins are **disabled after installation**; enable only the ones you need on the Plugins page.

## Plugins

| Plugin | What it does |
| --- | --- |
| ⏪ [Rewind](./packages/rewind-silicon-based/) | Rewind to a message and optionally restore files. **Discarded messages are permanently deleted.** |
| 📊 [Mermaid](./packages/mermaid-silicon-based/) | Render diagrams offline in AI replies, zoom in, view source, or export SVG and PNG. |
| 🎛️ [Model picker](./packages/model-picker-silicon-based/) | Find and switch models across providers with automatically matched icons. |
| ✨ [Prompt optimizer](./packages/prompt-optimizer-silicon-based/) | Click the wand beside Send to rewrite the prompt in your composer more clearly. |
| 💬 [Composer Predict](./packages/composer-predict-silicon-based/) | Preview a suggested follow-up in the empty composer after a reply. Press `Tab` to edit it. |
| ❄️ [Atmosphere](./packages/composer-effects-silicon-based/) | Add animated snow, frost and other effects to the composer. |
| ⚙️ [DSH Silicon-based settings](./packages/settings-silicon-based/) | Manage settings for supported plugins in one place. |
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

| Mermaid · Inline diagram |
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
- Mermaid, Prompt optimizer and Composer Predict require DeepSeek Harness `^0.3.0-rc.4`. DSH Silicon-based settings requires `^0.3.0-rc.3`. The other plugins support `^0.3.0-rc.2`.
- For DSH's Web interface, including the Web interface inside the desktop app.

## Installation

Each plugin is a standalone package; install the ones you need. The repository root is not a DSH bundle. Run `npm ci` in the repository root before installing DSH Silicon-based settings or Rewind from a local checkout.

1. Open **Plugins → Add plugin** and choose the plugin directories you want, or call `plugin_manager`'s `install_bundle` with a directory's absolute path as `target`:
   - `packages/delete-session-silicon-based`
   - `packages/rewind-silicon-based`
   - `packages/model-picker-silicon-based`
   - `packages/prompt-optimizer-silicon-based`
   - `packages/composer-predict-silicon-based`
   - `packages/composer-effects-silicon-based`
   - `packages/settings-silicon-based`
   - `packages/mermaid-silicon-based`
2. **Plugins are disabled after installation** and do nothing until you opt in. Enable only what you need on the **Plugins** page; each package has its own switch. Install everything first and turn plugins on one at a time, so a new install never conflicts with your existing plugins.
3. Refresh the interface to see each package's name and description.

When installing directly from Git, point each package at its own subdirectory in this repository and pin a full commit. Installing the repository root gives you no plugin.

## Data and boundaries

- The plugins add no third-party service, account or telemetry. The model picker uses DSH's existing model directory and `/model` state. Rewind runs locally without calling a model.
- Prompt optimizer sends the draft text at the moment you click to the current model, or the model specified in **DSH Silicon-based settings → General → Prompt optimizer**. It only writes the result back to the composer: it does not send the message or start a conversation. The optimizer preference is stored in browser `localStorage`. Only plain-text drafts are supported, and an edited draft is not overwritten when a result returns.
- Each prediction sends recent user and assistant text to the session model in one additional model call. Suggestions stay in page memory and are never sent automatically. The switch under **DSH Silicon-based settings → General → Composer Predict** shares the standalone plugin’s `localStorage` preference. Disable the standalone plugin first to avoid duplicate calls.
- Rewind stores local SQLite snapshots under `rewind-silicon-based` in the active DSH profile directory. Snapshots may contain sensitive text. Recording starts when checkpoints are enabled and covers regular UTF-8 files up to 4 MiB in the current workspace written, edited, moved or deleted by DSH file tools. Shell changes, external edits, symbolic links, remote files and binary files are excluded. Expired or incomplete checkpoints prevent file recovery across that range.
- Deletion supports local JSONL storage with an absolute root path, including Zstd compression. It removes individual logs and attempts to clean up the lock file and empty directory. Unknown files, symbolic links, another instance’s write lock, or an inconclusive activity check stop deletion.
- DSH has no official deletion API. Other windows, in-memory sessions and search indexes may temporarily retain old content. If the outcome is unknown, refresh the list to check it first.
- The model picker's provider-rail width and icon preference, atmosphere selection, the bottom-left menu choice (DSH Silicon-based menu or the original one) and Mermaid display preferences are stored in browser `localStorage`.
- The **Turn off the Auto review confirmation dialog** switch in **DSH Silicon-based settings → General → Auto review** is off by default and stored in browser `localStorage`. With it on, switching to Auto review from the access mode menu or `/permission` takes effect directly without the experimental-risk dialog; Full access confirmations are unchanged.
- Mermaid 13 generates static SVGs in a local Web Worker with interactive links and external images disabled. Each diagram is limited to 50,000 UTF-16 code units, 500 nodes and 600 edges. Exceeding a limit or a 10-second timeout restores the source. The plugin controls the diagram theme.
- The model picker replaces DSH’s built-in model menu. Disable it to access Agent Team settings or menu items added by other plugins.

## Project structure

```text
dsh-enhance-silicon-based/
├── package.json          private workspace manifest, not a DSH bundle
├── assets/               project logo and UI previews
├── packages/
│   ├── rewind-silicon-based/           [Silicon-based] Rewind
│   ├── delete-session-silicon-based/   [Silicon-based] Delete session
│   ├── model-picker-silicon-based/     [Silicon-based] Model picker
│   ├── prompt-optimizer-silicon-based/ [Silicon-based] Prompt optimizer
│   ├── composer-predict-silicon-based/ [Silicon-based] Composer Predict
│   ├── settings-silicon-based/         DSH Silicon-based settings
│   ├── mermaid-silicon-based/          [Silicon-based] Mermaid
│   └── composer-effects-silicon-based/ [Silicon-based] Atmosphere
└── scripts/              client build and plugin tests
```

Each `packages/<name>/` directory is a complete DSH bundle with its own `package.json`, Host entry, Client entry, `cordis.patch.yml`, locale and icon.

## Development

Building Mermaid requires Node.js 20 or newer. The prebuilt client includes the rendering engine and needs no separate Mermaid installation. Use Node.js 24 for Rewind tests with built-in `node:sqlite`. In the DSH desktop environment, run `ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" --test scripts/test-rewind-*.mjs` to exercise installed host modules in temporary directories.

```sh
npm ci
npm run build
npm test
```

Run `npm run dev` to rebuild clients as you edit each plugin’s `src/` directory. Commit the generated `client.js` with your changes.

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

## License

[MIT](./LICENSE)
