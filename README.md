<div align="center">

<img src="./assets/icon.svg" alt="更好的 DSH - 硅基 logo" width="128" />
<br /><br />

# 更好的 DSH - 硅基

**DeepSeek Harness 界面和功能增强插件集**

**简体中文** · [English](./README.en.md)

![版本](https://img.shields.io/badge/version-1.14.0-4c6ef5?style=flat-square)
![DSH](https://img.shields.io/badge/DSH-0.4.0--alpha.1-5f3dc4?style=flat-square)

</div>

各插件均可在 [DeepSeek Harness](https://www.deepseek.com)（DSH）中独立安装和启停。插件包**安装后默认关闭**，可以在 Plugins 页按需开启。

## 插件

| 插件 | 功能 |
| --- | --- |
| <img src="./packages/rewind-silicon-based/icon.svg" width="20" height="20" alt="" /> [回溯](./packages/rewind-silicon-based/) | 从指定消息回溯对话，可同时恢复文件。**撤销的消息将永久删除。** |
| <img src="./packages/gen-ui-silicon-based/icon.svg" width="20" height="20" alt="" /> [\[硅基\]生成式 UI](./packages/gen-ui-silicon-based/) | 以结构化排版、数据图表与 Mermaid 呈现模型回复，支持源码查看、放大预览和 SVG、PNG 导出。 |
| <img src="./packages/model-picker-silicon-based/icon.svg" width="20" height="20" alt="" /> [模型选择器](./packages/model-picker-silicon-based/) | 跨供应商搜索和切换模型，自动匹配模型图标。 |
| <img src="./packages/subagents-silicon-based/icon.svg" width="20" height="20" alt="" /> [更好的子智能体](./packages/subagents-silicon-based/) | 在侧栏「子智能体」中管理运行限制、默认模型和授权清单，创建可重复委派的自定义子智能体。 |
| <img src="./packages/prompt-optimizer-silicon-based/icon.svg" width="20" height="20" alt="" /> [提示词优化](./packages/prompt-optimizer-silicon-based/) | 点击模型选择器右侧的魔法棒，把输入框里的提示词改写得更清晰。 |
| <img src="./packages/wake-lock-silicon-based/icon.svg" width="20" height="20" alt="" /> [\[硅基\]保持唤醒](./packages/wake-lock-silicon-based/) | 按需防止电脑或屏幕休眠。 |
| <img src="./packages/composer-predict-silicon-based/icon.svg" width="20" height="20" alt="" /> [输入预测](./packages/composer-predict-silicon-based/) | 助手回复且在空草稿（无附件）下预览下一条消息。按 `Tab` 填入可编辑草稿。 |
| <img src="./packages/composer-effects-silicon-based/icon.svg" width="20" height="20" alt="" /> [氛围](./packages/composer-effects-silicon-based/) | 为输入框添加落雪、冰霜等动效。 |
| <img src="./packages/settings-silicon-based/icon.svg" width="20" height="20" alt="" /> [DSH 硅基配置](./packages/settings-silicon-based/) | 提供通用设置，并接管官方「编辑工作区…」编辑名称、目录、图标和颜色；各功能插件的设置在自己的插件页管理。可从设置对话框或主界面侧栏「DSH 硅基配置」打开。 |
| <img src="./packages/delete-session-silicon-based/icon.svg" width="20" height="20" alt="" /> [删除会话](./packages/delete-session-silicon-based/) | 永久删除本地会话记录，**无法撤销**。 |
| <img src="./packages/notifications-silicon-based/icon.svg" width="20" height="20" alt="" /> [系统通知](./packages/notifications-silicon-based/) | 智能体需要输入、任务完成或出错时发送系统通知，可配置开关与提示音。 |
| <img src="./packages/workspace-relink-silicon-based/icon.svg" width="20" height="20" alt="" /> [工作区重连](./packages/workspace-relink-silicon-based/) | 文件夹移动后自动找回并重连原路径，让原会话继续使用；无法自动匹配时提示手动迁移。 |

<details>
<summary>回溯范围与文件恢复</summary>

- 在消息旁点击「回溯到此处」。选用户消息会撤回该消息并默认回填原文，选 AI 回复（含工具调用步骤）会保留该回复所在的步骤，截断后续步骤。已有草稿优先保留，附件需重新添加。
- 回溯会更换会话 ID 并删除原日志，不留归档或分支。恢复文件会删除检查点后新增的文件。确认前可查看差异，遇到冲突需手动选择跳过。
- 默认每个会话保留 100 个文件检查点，快照总容量上限为 1 GiB，可在「回溯」插件页调整。

</details>

<details>
<summary>Mermaid 快捷键</summary>

- 在对话中按住 `⌘`（Windows 和 Linux 用 `Ctrl`）并滚动鼠标滚轮即可缩放，拖动图表即可平移。聚焦图表后，按 `+` / `-` 缩放、`0` 复位，按 `←` / `→` 左右平移、`Shift + ↑` / `Shift + ↓` 上下平移。
- 单击图表放大预览。按 `W` 适应宽度、`0` 适应窗口、`1` 恢复原始大小、`Esc` 退出。

</details>

<details>
<summary>系统通知的行为与限制</summary>

- 智能体需要输入（审批或提问请求）发出约半秒后仍未被应答时才提醒；任务完成指顶层会话的一轮正常结束，goal 自动续跑期间不会每轮提醒。出错，以及输出达到 token 上限、用户消息被拦截或目标被中止，使用「任务出错」开关提示「任务已停止」。
- 可在「系统通知」插件页依次配置：启用通知、智能体任务完成、智能体需要输入、任务出错、聚焦时通知，以及播放提示音（关闭 / 系统默认值 / 硅基）。通知不写入会话，也不会发给模型。
- 默认只在 DSH 窗口未聚焦时提醒；打开「聚焦时通知」后，窗口在前台也会提醒。页面只在本机向 Host 报告聚焦状态，不联网。
- 通知由系统命令发出：macOS 优先使用可选的 `terminal-notifier`（`brew install terminal-notifier`，首次还需在系统设置 → 通知中允许；点击通知会回到 DSH），未安装或没有通知权限时回退 `osascript`（系统可能显示为「脚本编辑器」，点击会打开它）。Windows 使用 PowerShell，Linux 使用 `notify-send`。请允许对应应用的系统通知。系统默认值使用系统通知音；硅基使用插件内置短音效（macOS 用 `afplay`，Windows 用 SoundPlayer，Linux 需要 `paplay`）。
- 只观察通知，不改变审批与提问的结果；子智能体的完成不单独提醒。

</details>

<details>
<summary>工作区重连</summary>

- 插件启用或 DSH 启动时会检查没有对应目录的工作区，只在磁盘或用户根目录的直接子文件夹中按名称查找；确认只有一个后，自动在原路径创建目录链接，并把相关会话归入新位置的工作区，无需新开对话。启动时不会自动采用深层目录中的同名文件夹，避免把备份或评测产物误认成原项目。在旧会话里继续发送消息时，如果原项目文件夹不见了，还会在常见位置查找并执行相同的恢复，并把当前会话的工作目录更新到新位置。
- 找到多个同名文件夹、找不到匹配、原路径被占用或无法创建链接时，不会改动文件或会话；继续旧会话时会显示提示告知手动迁移。
- 自动匹配只按文件夹名称，且只处理会话的原始工作目录。目录链接会留在原位置（Windows 使用目录联接，其他系统使用符号链接）；删除链接不会删除新位置里的文件。

</details>

## 界面预览

| 生成式 UI · 对话内图表 |
| :---: |
| <img src="./assets/mermaid.png" alt="浅色主题下，对话与本地绘图线程的 Mermaid 时序图，上方可切换源码、复制、导出和放大预览" width="800" /> |

| 模型选择器 | 删除会话 |
| :---: | :---: |
| <img src="./assets/model-picker.png" alt="模型选择器" width="400" /> | <img src="./assets/delete-session.png" alt="删除会话" width="180" /> |

| 工作区编辑 · 图标与颜色 |
| :---: |
| <img src="./assets/workspace-editor.png" alt="浅色主题下的工作区图标与颜色选择面板" width="650" /> |

## 兼容性

- 回溯依赖 DSH 内部的会话释放机制，适配 `^0.4.0-alpha.1`。无法确认写锁或会话状态时会阻止回溯对话。
- 全部插件需要 DeepSeek Harness `^0.4.0-alpha.1`。
- 仅面向 DSH 的 Web 界面（包括桌面应用中的 Web 界面）。

## 安装

每个插件都是独立的包，按需安装即可；**仓库根目录不是 DSH bundle**。从本地源码安装「DSH 硅基配置」或「回溯」前，先在仓库根目录运行 `npm ci` 安装依赖。

1. 打开 **Plugins → Add plugin**，选择要安装的插件子目录；也可以调用 `plugin_manager` 的 `install_bundle`，把对应子目录的绝对路径作为 `target`：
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
   - `packages/workspace-relink-silicon-based`
2. **插件安装后默认关闭**，不会立即生效。到 **Plugins** 页按需开启要用的插件即可——每个包都有独立的开关。先装好、再按需逐个开启，就不会一安装就与其他插件起冲突。
3. 刷新界面，即可看到各包独立的名称和说明。

如果从 Git 地址直接安装，每个包要指向仓库内的对应子目录，并固定到完整提交；安装仓库根目录不会得到任何插件。

从旧版 Mermaid 插件升级时，请先停用 `mermaid-silicon-based`，再安装并启用「[硅基]生成式 UI」，避免两个插件同时接管 `mermaid` 代码块；新插件不会自动修改旧插件实例。新插件不读取旧插件的显示偏好和 Host 配置（旧存储键和旧配置文件保留不删除），首次加载使用默认值，需要重新选择图表显示偏好。

## 数据与边界

插件不增加第三方服务、账号或遥测。各插件各一条：

- **回溯**：快照只存在本地的 `rewind-silicon-based`（可能含敏感文本），覆盖当前工作区内由 DSH 文件工具改动的普通 UTF-8 文件，单文件上限 4 MiB。
- **生成式 UI**：Mermaid 与 OpenUI 均在本地渲染，超限或无法解析时回退原生代码块（OpenUI 在入口统一校验尺寸与硬约束：表格最多 100 行 × 12 列、图表最多 1000 数据点 × 12 系列、HtmlView HTML 不超过 65536 字符、Image 链接必须是无凭据的 https URL、表单 `pattern` 限 120 字且不含反向引用或嵌套/重叠分支重复量词，超限不再静默截断表格数据）；图片和链接在点击前不发起请求，手动排版只发送该条回复。OpenUI 表单内 `@ToAssistant` 会把表单字段值以「字段名: 值」逐行附在提示消息后填入草稿（只填草稿、不发送）；「查看原文」按块或本条回复隔离切换，互不串扰。
- **删除会话**：只删除本地 JSONL 日志，遵循 DSH 文件锁约定保留 `session.lock` 不在持锁期间删锁；DSH 尚无正式删除接口，其他窗口、内存会话和搜索索引可能暂时保留旧内容。请求超过 60 秒未确认会进入「无法确认删除结果」，可关闭弹窗且不会自动重发，请刷新列表核对。
- **模型选择器**：沿用 DSH 的模型目录和 `/model` 状态，并替换原生模型菜单；菜单内保留宿主扩展项（如默认启用的「智能体团队协作」开关与对应面板）。「自动匹配并显示模型图标」在「插件 → [硅基]模型选择器 → 设置」中调整。
- **更好的子智能体**：模板独立存到 `~/.dsh/silicon-based/config-subagents-silicon-based.json`，替换官方设置页并接管 Standard、Cordis、PTC 预设的委派工具。工具行单独配置的 `maxDepth`（含 `0` 禁止递归、`'provider-managed'`）优先于全局默认值；接管后的工具仍受后续动态工具限制约束。面板切换离开时保留未保存草稿。
- **提示词优化**：点击时把草稿发给所选模型，开启「参考当前对话」后另附本地截取的最近几轮纯文本（超出字符预算时整条丢弃最旧消息，预算含 XML 标签开销；仅最新单条超长时按完整字符截断并以 `…` 标记）。模型结果回填前会归一化剥掉一层外层代码围栏和简短前言引导语；只回填输入框，不覆盖等待期间用户改过的新草稿。优化模型与上下文选项在「插件 → [硅基]提示词优化 → 设置」中调整。
- **保持唤醒**：只在本机用 macOS `caffeinate` 阻止空闲休眠或关闭屏幕，仅 macOS 可用。`caffeinate` 异常退出后按退避间隔有限重试，连续快速崩溃会停止自动重试并显示开启失败，切换选项即可重试；网络/请求失败只提示可重试的同步失败，不误标为系统不支持；模式以 Host 状态为准，切会话不会强推本地缓存。
- **输入预测**：每次预测额外调用一次模型，发送近期用户和助手的对话文本。默认跟随会话，可在「插件 → [硅基]输入预测 → 设置」单独指定模型和作为上下文的最近对话条数。会话运行中、有待处理输入或草稿已含附件时不预测；多窗口对同一进度同一参数的并发预测在 Host 合并为一次模型调用；会话有新进展后切回不再显示旧缓存建议。调用失败时跳过预测，建议不会自动发送。与独立版 0.2.0 同时启用时由合集版接管，旧版请先停用。
- **氛围**：只做本地动效，不联网。节日氛围与环境氛围在「插件 → [硅基]氛围 → 设置」中调整。
- **工作区编辑**：直接接管右键菜单中的官方「编辑工作区…」（会话环境行上的「编辑工作区」按钮也走同一弹框），没有额外的「编辑工作区外观」菜单项。弹框保留官方全部能力：修改名称、添加/移除目录、设为主目录、不可用目录提示、目录选择器、权限判断与保存后新建页对齐；并额外提供 15 个图标、14 种颜色及系统默认项。名称与目录通过官方 Workspace 服务保存，图标与颜色写入统一存储的 `config-workspace-editor.json`。
- **DSH 硅基配置**：各插件偏好统一存到 `~/.dsh/silicon-based/settings-silicon-based/`，`localStorage` 仅作缓存；「关闭自动审查确认弹窗」默认关闭。字体风格（思源宋体 / 霞鹜文楷）按需下载时优先直连 GitHub 固定 Release（`2.003R` / `v1.530`），失败会回退经第三方代理 `gh-proxy.com` 中转下载；两条链路都强制校验固定 SHA-256 与字体文件头后才落盘。设置里的权限确认弹窗与权限图标复用官方组件，保留全局快捷键屏蔽与焦点管理。
- **系统通知**：只在本机读取 DSH 事件和窗口聚焦状态，并调用系统命令发出通知；正文只含会话标题、工具、问题或错误摘要，不包含智能体的具体回复，不写入日志、不发给模型、不联网。
- **工作区重连**：不保存额外数据，也不上传信息；只在原工作目录缺失且只找到唯一同名候选文件夹时，在原位置创建目录链接并把相关会话记入新位置的 Workspace，不改写会话日志。找不到或有多个候选、原路径被占用或链接失败时只显示提示，不修改文件。自动匹配只看文件夹名，且只处理会话的原始工作目录；原位置的链接会一直保留，直到用户自行删除。

## 项目结构

```text
dsh-enhance-silicon-based/
├── package.json          私有 workspace 清单，不是 DSH bundle
├── assets/               项目 logo 与界面预览
├── shared/               跨插件共享源码（Host 配置桥接、模型目录、模型选择器组件族等）
├── packages/
│   ├── rewind-silicon-based/           [硅基]回溯
│   ├── delete-session-silicon-based/   [硅基]删除会话
│   ├── model-picker-silicon-based/     [硅基]模型选择器
│   ├── subagents-silicon-based/        [硅基]更好的子智能体
│   ├── prompt-optimizer-silicon-based/ [硅基]提示词优化
│   ├── wake-lock-silicon-based/        [硅基]保持唤醒
│   ├── composer-predict-silicon-based/ [硅基]输入预测
│   ├── settings-silicon-based/         DSH 硅基配置
│   ├── gen-ui-silicon-based/           生成式 UI
│   ├── composer-effects-silicon-based/ [硅基]氛围
│   ├── notifications-silicon-based/    [硅基]系统通知
│   └── workspace-relink-silicon-based/ [硅基]工作区重连
└── scripts/              客户端构建、包契约检查与各插件测试
```

每个 `packages/<name>/` 都是一个完整的 DSH bundle，包含自己的 `package.json`、Host 入口、Client 入口、`cordis.patch.yml`、locale 和 icon。`packages/` 只放独立插件包；跨插件复用的源码统一放在仓库根 `shared/`，插件之间不得直接导入彼此包目录下的私有源码（`node scripts/checks/packages.mjs` 会检查）。

## 开发

需要 Node.js 20 或更高版本：

```sh
npm ci
npm run build
npm test
```

`npm test` 包含客户端构建一致性检查、包与插槽契约检查，以及 Node 单元测试。回溯替换会话日志、删除会话文件锁、子智能体工具真实接管等依赖 Electron 与真实 DSH 运行时的集成测试默认会跳过，需要本机安装 DSH 桌面端后单独运行：

```sh
npm run test:runtime
```

该脚本在 macOS 自动查找 `/Applications/DeepSeek Harness.app`（或 `~/Applications/DeepSeek Harness.app`）下的 Electron 与内置 DSH 运行时，所有测试均在隔离的临时 `DSH_HOME` 目录中进行，不读写在线会话数据。其他安装位置或系统可用 `DSH_APP_PATH` 指定 `.app`/安装根目录，或用 `ELECTRON` + `DSH_INSTALL_DIR` 显式指定可执行文件与 `dsh` 包路径；也可以在命令后追加具体测试文件路径只跑某几个文件。

修改各插件 `src/` 或 `shared/` 下的客户端源码时可用 `npm run dev` 自动构建，提交时带上生成的 `client.js`。

提示词优化带一组 28 条草稿的评测，子命令为 `list`、`dump` 和 `score`（`node scripts/prompt-optimizer-eval.mjs <list|dump|score>`）。脚本不调用模型：`dump` 导出草稿，真实模型改写后填入 `output` 再 `score`。

### 注册插件设置

业务插件在 `apply(ctx)` 中通过可选的 `siliconSettings` 服务注册状态和写入方法，设置页由「DSH 硅基配置」统一绘制，详见[配置接入指南](docs/settings.md)。

```js
ctx.inject(['siliconSettings'], child => {
  child.effect(() => child.siliconSettings.registerGeneralSection({
    id: 'example-plugin', order: 10, title: () => t('title'),
    store: { subscribe, getSnapshot },
    rows: [{ field: 'enabled', label: () => t('enabled'), onChange: setEnabled }],
  }))
})
```

独立标签页用 `registerTab`，宿主开关用 `form` 配合 `switches`；`child.effect` 在卸载时移除注册。

## 鸣谢·开源项目

本项目使用或分发以下开源项目：

- [Mermaid](https://github.com/mermaid-js/mermaid)（含 [@mermaid-js/diagram-sankey](https://github.com/mermaid-js/mermaid/tree/develop/packages/diagram-sankey)）：对话图表渲染
- [DOMPurify](https://github.com/cure53/DOMPurify)：渲染内容清理
- [思源宋体 Source Han Serif](https://github.com/adobe-fonts/source-han-serif)：按需下载的字体风格（SIL OFL 1.1）
- [霞鹜文楷 LXGW WenKai](https://github.com/lxgw/LxgwWenKai)：按需下载的字体风格（SIL OFL 1.1）

字体许可证见 [Source Han Serif](./packages/settings-silicon-based/assets/SourceHanSerif-LICENSE.txt) 与 [LXGW WenKai](./packages/settings-silicon-based/assets/LXGWWenKai-LICENSE.txt)；其他项目适用各自仓库中的许可证。

## 特别鸣谢

- [Y1X1n](https://github.com/Y1X1n)：提供大量 Token 支持本项目开发。

## 许可证

[MIT](./LICENSE)
