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

The plugins add no third-party service, account or telemetry. One line per plugin:

- **Rewind**: snapshots stay local under `rewind-silicon-based` and may contain sensitive text, covering regular UTF-8 files up to 4 MiB that DSH file tools changed in the current workspace.
- **Generative UI**: Mermaid and OpenUI render locally and fall back to the source when a limit is exceeded or parsing fails; images, YouTube and links make no request before you click, and manual layout sends only that reply.
- **Delete session**: removes local JSONL logs only; DSH has no official deletion API, so other windows, in-memory sessions and search indexes may briefly retain old content.
- **Model picker**: reuses DSH’s model directory and `/model` state, and replaces the built-in model menu.
- **Better subagents**: templates persist to `~/.dsh/silicon-based/config-subagents-silicon-based.json`; the plugin replaces the built-in settings page and takes over delegation tools of the Standard, Cordis and PTC presets.
- **Prompt optimizer**: sends the draft to the chosen model on click, plus the last few turns of plain text when **Use conversation context** is on; the result only fills the composer.
- **Atmosphere**: local animation only, no network.
- **DSH Silicon-based settings**: plugin preferences live under `~/.dsh/silicon-based/settings-silicon-based/` with `localStorage` as a cache; **Turn off the Auto review confirmation dialog** is off by default.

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

- [React](https://github.com/facebook/react): plugin UI
- [Mermaid](https://github.com/mermaid-js/mermaid) (including [@mermaid-js/diagram-sankey](https://github.com/mermaid-js/mermaid/tree/develop/packages/diagram-sankey)): conversation diagram rendering
- [DOMPurify](https://github.com/cure53/DOMPurify): rendered-content sanitization
- [Source Han Serif](https://github.com/adobe-fonts/source-han-serif): on-demand font style (SIL OFL 1.1)
- [LXGW WenKai](https://github.com/lxgw/LxgwWenKai): on-demand font style (SIL OFL 1.1)

Font licenses: [Source Han Serif](./packages/settings-silicon-based/assets/SourceHanSerif-LICENSE.txt) and [LXGW WenKai](./packages/settings-silicon-based/assets/LXGWWenKai-LICENSE.txt). Other projects use the licenses in their repositories.

## License

[MIT](./LICENSE)
