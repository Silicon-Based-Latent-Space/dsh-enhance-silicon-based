<div align="center">

<img src="./assets/icon.svg" alt="更好的 DSH - 硅基 logo" width="128" />
<br /><br />

# 更好的 DSH - 硅基

**DeepSeek Harness 界面和功能增强插件集**

**简体中文** · [English](./README.en.md)

![版本](https://img.shields.io/badge/version-1.11.2-4c6ef5?style=flat-square)
![DSH](https://img.shields.io/badge/DSH-0.3.0--rc.4-5f3dc4?style=flat-square)

</div>

各插件均可在 [DeepSeek Harness](https://www.deepseek.com)（DSH）中独立安装和启停。插件包**安装后默认关闭**，可以在 Plugins 页按需开启。

## 插件

| 插件 | 功能 |
| --- | --- |
| <img src="./packages/rewind-silicon-based/icon.svg" width="20" height="20" alt="" /> [回溯](./packages/rewind-silicon-based/) | 从指定消息回溯对话，可同时恢复文件。**撤销的消息将永久删除。** |
| <img src="./packages/gen-ui-silicon-based/icon.svg" width="20" height="20" alt="" /> [\[硅基\]生成式 UI](./packages/gen-ui-silicon-based/) | 以结构化排版、数据图表与 Mermaid 呈现模型回复，支持源码查看、放大预览和 SVG、PNG 导出。 |
| <img src="./packages/model-picker-silicon-based/icon.svg" width="20" height="20" alt="" /> [模型选择器](./packages/model-picker-silicon-based/) | 跨供应商搜索和切换模型，自动匹配模型图标。 |
| <img src="./packages/subagents-silicon-based/icon.svg" width="20" height="20" alt="" /> [更好的子智能体](./packages/subagents-silicon-based/) | 在侧栏「子智能体」中管理运行限制、默认模型和授权清单，创建可重复委派的自定义子智能体。 |
| <img src="./packages/prompt-optimizer-silicon-based/icon.svg" width="20" height="20" alt="" /> [提示词优化](./packages/prompt-optimizer-silicon-based/) | 点击发送按钮左侧的魔法棒，把输入框里的提示词改写得更清晰。 |
| <img src="./packages/wake-lock-silicon-based/icon.svg" width="20" height="20" alt="" /> [\[硅基\]保持唤醒](./packages/wake-lock-silicon-based/) | 按需防止电脑或屏幕休眠。 |
| <img src="./packages/composer-predict-silicon-based/icon.svg" width="20" height="20" alt="" /> [输入预测](./packages/composer-predict-silicon-based/) | 助手回复后，在空输入框预览下一条消息。按 `Tab` 填入可编辑草稿。 |
| <img src="./packages/composer-effects-silicon-based/icon.svg" width="20" height="20" alt="" /> [氛围](./packages/composer-effects-silicon-based/) | 为输入框添加落雪、冰霜等动效。 |
| <img src="./packages/settings-silicon-based/icon.svg" width="20" height="20" alt="" /> [DSH 硅基配置](./packages/settings-silicon-based/) | 在一个页面管理各插件的设置；可从设置对话框或主界面侧栏「DSH 硅基配置」打开。工作区行菜单中的「编辑工作区」也由该插件提供。 |
| <img src="./packages/delete-session-silicon-based/icon.svg" width="20" height="20" alt="" /> [删除会话](./packages/delete-session-silicon-based/) | 永久删除本地会话记录，**无法撤销**。 |
| <img src="./packages/notifications-silicon-based/icon.svg" width="20" height="20" alt="" /> [系统通知](./packages/notifications-silicon-based/) | 智能体需要输入、任务完成或出错时发送系统通知，可配置开关与提示音。 |

<details>
<summary>回溯范围与文件恢复</summary>

- 在消息旁点击「回溯到此处」。选用户消息会撤回该消息并默认回填原文，选 AI 回复会保留该回复。已有草稿优先保留，附件需重新添加。
- 回溯会更换会话 ID 并删除原日志，不留归档或分支。恢复文件会删除检查点后新增的文件。确认前可查看差异，遇到冲突需手动选择跳过。
- 默认每个会话保留 100 个文件检查点，快照总容量上限为 1 GiB，可在「DSH 硅基配置 → 回溯」调整。

</details>

<details>
<summary>Mermaid 快捷键</summary>

- 在对话中按住 `⌘`（Windows 和 Linux 用 `Ctrl`）并滚动鼠标滚轮即可缩放，拖动图表即可平移。聚焦图表后，按 `+` / `-` 缩放、`0` 复位，按 `←` / `→` 左右平移、`Shift + ↑` / `Shift + ↓` 上下平移。
- 单击图表放大预览。按 `W` 适应宽度、`0` 适应窗口、`1` 恢复原始大小、`Esc` 退出。

</details>

<details>
<summary>系统通知的行为与限制</summary>

- 智能体需要输入（审批或提问请求）发出约半秒后仍未被应答时才提醒；任务完成指顶层会话的一轮正常结束，goal 自动续跑期间不会每轮提醒。出错，以及输出达到 token 上限、用户消息被拦截或目标被中止，使用「任务出错」开关提示「任务已停止」。
- 可在「DSH 硅基配置」顶部的独立「通知」标签页依次配置：启用通知、智能体任务完成、智能体需要输入、任务出错、聚焦时通知，以及播放提示音（关闭 / 系统默认值 / 硅基）。通知不写入会话，也不会发给模型。
- 默认只在 DSH 窗口未聚焦时提醒；打开「聚焦时通知」后，窗口在前台也会提醒。页面只在本机向 Host 报告聚焦状态，不联网。
- 通知由系统命令发出：macOS 优先使用可选的 `terminal-notifier`（`brew install terminal-notifier`，首次还需在系统设置 → 通知中允许；点击通知会回到 DSH），未安装或没有通知权限时回退 `osascript`（系统可能显示为「脚本编辑器」，点击会打开它）。Windows 使用 PowerShell，Linux 使用 `notify-send`。请允许对应应用的系统通知。系统默认值使用系统通知音；硅基使用插件内置短音效（macOS 用 `afplay`，Windows 用 SoundPlayer，Linux 需要 `paplay`）。
- 只观察通知，不改变审批与提问的结果；子智能体的完成不单独提醒。

</details>

## 界面预览

| 生成式 UI · 对话内图表 |
| :---: |
| <img src="./assets/mermaid.png" alt="浅色主题下，对话与本地绘图线程的 Mermaid 时序图，上方可切换源码、复制、导出和放大预览" width="800" /> |

| 模型选择器 | 删除会话 |
| :---: | :---: |
| <img src="./assets/model-picker.png" alt="模型选择器" width="400" /> | <img src="./assets/delete-session.png" alt="删除会话" width="180" /> |

| 环境氛围 · 落雪与冰霜 |
| :---: |
| <img src="./assets/seasonal-atmosphere.png" alt="新会话界面中，淡蓝色雪花飘落在输入框上方，顶边积起雪脊，右上角和底部两角结出霜花" width="900" /> |

| 工作区编辑（DSH 硅基配置）· 深色 | 工作区编辑（DSH 硅基配置）· 浅色 |
| :---: | :---: |
| <img src="./assets/workspace-editor-dark.png" alt="深色主题的工作区编辑对话框：选中的文件夹图标显示为所选红色，包含源文件夹、工作区名称、十五个工作区图标和十五个工作区颜色，底部为取消和保存" width="450" /> | <img src="./assets/workspace-editor-light.png" alt="浅色主题的工作区编辑对话框，布局与深色一致" width="450" /> |

## 兼容性

- 回溯仅适配 DSH `0.3.0-rc.4`，依赖该版本内部的会话释放机制。无法确认写锁或会话状态时会阻止回溯对话。
- 生成式 UI、提示词优化、保持唤醒、输入预测、更好的子智能体和系统通知需要 DeepSeek Harness `^0.3.0-rc.4`，配置插件需要 `^0.3.0-rc.3`，其余插件支持 `^0.3.0-rc.2`。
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
2. **插件安装后默认关闭**，不会立即生效。到 **Plugins** 页按需开启要用的插件即可——每个包都有独立的开关。先装好、再按需逐个开启，就不会一安装就与其他插件起冲突。
3. 刷新界面，即可看到各包独立的名称和说明。

如果从 Git 地址直接安装，每个包要指向仓库内的对应子目录，并固定到完整提交；安装仓库根目录不会得到任何插件。

从旧版 Mermaid 插件升级时，请先停用 `mermaid-silicon-based`，再安装并启用「[硅基]生成式 UI」，避免两个插件同时接管 `mermaid` 代码块；新插件不会自动修改旧插件实例。新插件不读取旧插件的显示偏好和 Host 配置（旧存储键和旧配置文件保留不删除），首次加载使用默认值，需要重新选择图表显示偏好。

## 数据与边界

插件不增加第三方服务、账号或遥测。各插件各一条：

- **回溯**：快照只存在本地的 `rewind-silicon-based`（可能含敏感文本），覆盖当前工作区内由 DSH 文件工具改动的普通 UTF-8 文件，单文件上限 4 MiB。
- **生成式 UI**：Mermaid 与 OpenUI 均在本地渲染，超限或无法解析时回退源码；图片和链接在点击前不发起请求，手动排版只发送该条回复。
- **删除会话**：只删除本地 JSONL 日志；DSH 尚无正式删除接口，其他窗口、内存会话和搜索索引可能暂时保留旧内容。
- **模型选择器**：沿用 DSH 的模型目录和 `/model` 状态，并替换原生模型菜单。
- **更好的子智能体**：模板独立存到 `~/.dsh/silicon-based/config-subagents-silicon-based.json`，替换官方设置页并接管 Standard、Cordis、PTC 预设的委派工具。
- **提示词优化**：点击时把草稿发给所选模型，开启「参考当前对话」后另附本地截取的最近几轮纯文本；结果只回填输入框。
- **保持唤醒**：只在本机用 macOS `caffeinate` 阻止空闲休眠或关闭屏幕，仅 macOS 可用。
- **输入预测**：每次预测额外调用一次模型，发送近期用户和助手的对话文本。默认跟随会话，可在「DSH 硅基配置 → 通用 → 输入预测」单独指定模型和作为上下文的最近对话条数。调用失败时跳过预测，建议不会自动发送。与独立版 0.2.0 同时启用时由合集版接管，旧版请先停用。
- **氛围**：只做本地动效，不联网。
- **DSH 硅基配置**：各插件偏好统一存到 `~/.dsh/silicon-based/settings-silicon-based/`，`localStorage` 仅作缓存；「关闭自动审查确认弹窗」默认关闭。工作区编辑的图标、颜色和附加源文件夹也写入同一统一存储的 `config-workspace-editor.json`，按工作区 id 关联；主要文件夹用于会话工作目录，次要文件夹会提供给模型，并在 `workspace-write` 模式下作为额外可写根。
- **系统通知**：只在本机读取 DSH 事件和窗口聚焦状态，并调用系统命令发出通知；正文只含会话标题、工具、问题或错误摘要，不包含智能体的具体回复，不写入日志、不发给模型、不联网。

## 项目结构

```text
dsh-enhance-silicon-based/
├── package.json          私有 workspace 清单，不是 DSH bundle
├── assets/               项目 logo 与界面预览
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
│   └── notifications-silicon-based/    [硅基]系统通知
└── scripts/              客户端构建与各插件的测试
```

每个 `packages/<name>/` 都是一个完整的 DSH bundle，包含自己的 `package.json`、Host 入口、Client 入口、`cordis.patch.yml`、locale 和 icon。

## 开发

需要 Node.js 20 或更高版本：

```sh
npm ci
npm run build
npm test
```

修改各插件 `src/` 下的客户端源码时可用 `npm run dev` 自动构建，提交时带上生成的 `client.js`。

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
