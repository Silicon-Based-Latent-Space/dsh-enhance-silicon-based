<div align="center">

<img src="./assets/icon.svg" alt="更好的 DSH - 硅基 logo" width="128" />
<br /><br />

# 更好的 DSH - 硅基

**DeepSeek Harness 界面增强插件集**

**简体中文** · [English](./README.en.md)

![版本](https://img.shields.io/badge/version-1.3.0-4c6ef5?style=flat-square)
![DSH](https://img.shields.io/badge/DSH-0.3.0--rc.4-5f3dc4?style=flat-square)

</div>

各插件均可在 [DeepSeek Harness](https://www.deepseek.com)（DSH）中独立安装和启停。

## 插件

| 插件 | 功能 |
| --- | --- |
| ⏪ [回溯](./packages/rewind-silicon-based/) | 从指定消息回溯对话，可同时恢复文件。**撤销的消息将永久删除。** |
| 📊 [Mermaid](./packages/mermaid-silicon-based/) | 离线渲染 AI 回复中的图表，支持缩放、查看源码和导出 SVG、PNG。 |
| ✨ [提示词优化](./packages/prompt-optimizer-silicon-based/) | 一键把输入框草稿改写得清晰、具体、可执行。先预览再替换，替换后可撤回。 |
| 🎛️ [模型选择器](./packages/model-picker-silicon-based/) | 跨供应商搜索和切换模型，自动匹配模型图标。 |
| ❄️ [氛围](./packages/composer-effects-silicon-based/) | 为输入框添加落雪、冰霜等动效。 |
| ⚙️ [更好的 DSH 配置](./packages/config-silicon-based/) | 在一个页面管理各插件的设置。 |
| 🗑️ [删除会话](./packages/delete-session-silicon-based/) | 永久删除本地会话记录，**无法撤销**。 |

<details>
<summary>回溯范围与文件恢复</summary>

- 在消息旁点击「回溯到此处」。选用户消息会撤回该消息并默认回填原文，选 AI 回复会保留该回复。已有草稿优先保留，附件需重新添加。
- 回溯会更换会话 ID 并删除原日志，不留归档或分支。恢复文件会删除检查点后新增的文件。确认前可查看差异，遇到冲突需手动选择跳过。
- 默认每个会话保留 100 个文件检查点，快照总容量上限为 1 GiB，可在「DSH 配置(硅基) → 回溯」调整。

</details>

<details>
<summary>Mermaid 快捷键</summary>

- 在对话中按住 `⌘`（Windows 和 Linux 用 `Ctrl`）并滚动鼠标滚轮即可缩放，拖动图表即可平移。聚焦图表后，按 `+` / `-` 缩放、`0` 复位，按 `←` / `→` 左右平移、`Shift + ↑` / `Shift + ↓` 上下平移。
- 单击图表放大预览。按 `W` 适应宽度、`0` 适应窗口、`1` 恢复原始大小、`Esc` 退出。

</details>

<details>
<summary>提示词优化</summary>

- 点击发送栏的「优化」，或使用快捷键 `Ctrl/⌘ + Alt + E`（桌面端 `Ctrl/⌘ + Shift + E`，可在快捷键设置中修改），把草稿改写成更清晰、具体、可执行的提示词。结果先流式预览，点「替换输入框」才会写回草稿，从不自动发送；替换后可「撤回」恢复原稿，在替换结果上继续编辑后撤回自动失效。
- 方向支持 默认 / 更精简 / 更详细 / 结构化：在结果面板切换方向即重新生成，默认方向在「DSH 配置(硅基) → 提示词优化」设置。
- 保留原意与输入语言，不编造事实；`@` 引用、`/` 命令、附件与代码块不会丢：命令前缀被拆出、引用与代码块以占位符保护，替换时按原结构写回（引用仍是芯片、命令仍是命令）。失败、超时或取消都不改动原稿，可重试。
- 设置项：优化方向、优化模型（默认跟随当前会话）、回退模型、提示语言、模式（快速 / 完整）、推理强度、最大输出 Token、超时、采样温度、输出上限自适应与携带上下文开关。完整模式额外给出诊断分析；主路由零产出失败时可自动切换回退模型；结果面板的「测试连接」按同一路由发一次探活调用。

</details>

## 界面预览

| Mermaid · 对话内图表 |
| :---: |
| <img src="./assets/mermaid.png" alt="浅色主题下，对话与本地绘图线程的 Mermaid 时序图，上方可切换源码、复制、导出和放大预览" width="800" /> |

| 模型选择器 | 删除会话 |
| :---: | :---: |
| <img src="./assets/model-picker.png" alt="模型选择器" width="400" /> | <img src="./assets/delete-session.png" alt="删除会话" width="180" /> |

| 环境氛围 · 落雪与冰霜 |
| :---: |
| <img src="./assets/seasonal-atmosphere.png" alt="新会话界面中，淡蓝色雪花飘落在输入框上方，顶边积起雪脊，右上角和底部两角结出霜花" width="900" /> |

## 兼容性

- 回溯仅适配 DSH `0.3.0-rc.4`，依赖该版本内部的会话释放机制。无法确认写锁或会话状态时会阻止回溯对话。
- Mermaid 需要 DeepSeek Harness `^0.3.0-rc.4`，配置插件需要 `^0.3.0-rc.3`，提示词优化需要 `^0.3.0-rc.4`，其余插件支持 `^0.3.0-rc.2`。
- 仅面向 DSH 的 Web 界面（包括桌面应用中的 Web 界面）。

## 安装

各包分别安装，**仓库根目录不是 DSH bundle**。从本地源码安装配置插件或回溯插件前，在仓库根目录运行 `npm ci` 安装依赖。

1. 打开 **Plugins → Add plugin**，本地安装时选择需要的子目录；也可以用 `plugin_manager` 的 `install_bundle`，把下面对应子目录的绝对路径作为 `target`：
   - `packages/delete-session-silicon-based`
   - `packages/rewind-silicon-based`
   - `packages/model-picker-silicon-based`
   - `packages/prompt-optimizer-silicon-based`
   - `packages/composer-effects-silicon-based`
   - `packages/config-silicon-based`
   - `packages/mermaid-silicon-based`
2. 在 Plugins 页分别开启它们。每个包都有自己的开关。
3. 刷新界面，即可看到各包独立的名称和说明。

> **从 0.x 升级时**，请先停用或移除旧版 `dsh-enhance-silicon-based`，再从对应子目录安装所需插件。请勿同时启用新旧版本。

如果从 Git 地址直接安装，每个包要指向仓库内的对应子目录，并固定到完整提交；安装仓库根目录不会得到任何插件。

## 数据与边界

- 插件不增加第三方服务、账号或遥测。模型选择器沿用 DSH 已有的模型目录和 `/model` 状态。回溯插件在本地运行，无需调用模型。
- 提示词优化通过宿主已配置的模型路由发起一次真实计费的模型调用，接口只接受登录后的宿主所有者。默认携带当前会话最近对话（≤8 条 / 1600 字符）作为意图参考，可在设置中关闭；草稿只随本次请求发送，不会被插件保存，偏好保存在 profile 配置中。
- 回溯插件从启用检查点起，在当前 DSH 配置目录下的 `rewind-silicon-based` 中保存本地 SQLite 快照。快照可能包含敏感文本。仅支持当前工作区内通过 DSH 文件工具写入、编辑、移动或删除的普通 UTF-8 文件，单文件不超过 4 MiB。命令行、外部编辑、符号链接、远程文件和二进制文件不在恢复范围内。检查点过期或记录不完整时无法恢复相应区间。
- 删除仅支持使用绝对路径的本地 JSONL 存储（含 Zstd 压缩）。插件逐个移除会话日志，并尝试清理锁文件和空目录。遇到未知文件、符号链接、其他实例的写锁或无法确认活动状态时会停止。
- DSH 尚未提供正式删除接口。其他窗口、内存中的会话和搜索索引可能暂时保留旧内容。若删除结果未知，请先刷新列表核对。
- 模型选择器的供应商栏宽度和图标开关、环境氛围的选择和 Mermaid 显示偏好保存在浏览器 `localStorage`。
- Mermaid 13 在本地 Web Worker 中生成静态 SVG，禁用交互链接与外部图片。单图上限为 50,000 个 UTF-16 代码单元、500 个节点、600 条边，超限或绘制超过 10 秒时回退至源码。图表主题以插件设置为准。
- 模型选择器会替换 DSH 自带的模型菜单。需要使用原生菜单中的 Agent Team 设置或其他插件添加的菜单项时，请先停用模型选择器。

## 项目结构

```text
dsh-enhance-silicon-based/
├── package.json          私有 workspace 清单，不是 DSH bundle
├── assets/               项目 logo 与界面预览
├── packages/
│   ├── rewind-silicon-based/           [硅基]回溯
│   ├── delete-session-silicon-based/   [硅基]删除会话
│   ├── model-picker-silicon-based/     [硅基]模型选择器
│   ├── prompt-optimizer-silicon-based/ [硅基]提示词优化
│   ├── config-silicon-based/           [硅基]更好的 DSH 配置
│   ├── mermaid-silicon-based/          [硅基]Mermaid
│   └── composer-effects-silicon-based/ [硅基]氛围
└── scripts/              客户端构建与各插件的测试
```

每个 `packages/<name>/` 都是一个完整的 DSH bundle，包含自己的 `package.json`、Host 入口、Client 入口、`cordis.patch.yml`、locale 和 icon。

## 开发

构建 Mermaid 需要 Node.js 20 或更高版本。客户端已内置绘图引擎，安装构建好的插件无需单独安装 Mermaid。回溯测试使用内置 `node:sqlite`，建议使用 Node.js 24。在 DSH 桌面版提供的环境中可额外运行 `ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" --test scripts/test-rewind-*.mjs`，用临时目录验证实际宿主模块。

```sh
npm ci
npm run build
npm test
```

修改各插件 `src/` 下的客户端源码时，可用 `npm run dev` 自动构建。提交时请带上生成的 `client.js`。

### 注册插件设置

「DSH 配置(硅基)」统一渲染设置行、开关和菜单。业务插件在 `apply(ctx)` 中接入自己的状态和写入方法，详见[配置接入指南](docs/settings.md)。

```js
ctx.inject(['siliconSettings'], child => {
  child.effect(() => child.siliconSettings.registerGeneralSection({
    id: 'example-plugin', order: 10, title: () => t('title'),
    store: { subscribe, getSnapshot },
    rows: [{ field: 'enabled', label: () => t('enabled'), onChange: setEnabled }],
  }))
})
```

独立标签页使用 `registerTab`，宿主开关可用 `form` 配合 `switches`。`child.effect` 在卸载时移除注册。整个页面由配置插件绘制，旧的 `Content` 自绘入口已移除。选项 `options` 也可以传函数，用于之后才加载的选项（如提示词优化的模型目录）。请一并更新配置插件和接入插件。

## 许可证

[MIT](./LICENSE)
