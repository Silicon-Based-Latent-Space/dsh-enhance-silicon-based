<div align="center">

<img src="./assets/icon.svg" alt="更好的 DSH - 硅基 logo" width="128" />
<br /><br />

# 更好的 DSH - 硅基

**DeepSeek Harness 界面和功能增强插件集**

**简体中文** · [English](./README.en.md)

![版本](https://img.shields.io/badge/version-1.8.0-4c6ef5?style=flat-square)
![DSH](https://img.shields.io/badge/DSH-0.3.0--rc.4-5f3dc4?style=flat-square)

</div>

各插件均可在 [DeepSeek Harness](https://www.deepseek.com)（DSH）中独立安装和启停。插件包**安装后默认关闭**，可以在 Plugins 页按需开启。

## 插件

| 插件 | 功能 |
| --- | --- |
| ⏪ [回溯](./packages/rewind-silicon-based/) | 从指定消息回溯对话，可同时恢复文件。**撤销的消息将永久删除。** |
| 📊 [\[硅基\]生成式 UI](./packages/gen-ui-silicon-based/) | 以结构化排版、数据图表与 Mermaid 呈现模型回复，支持源码查看、放大预览和 SVG、PNG 导出。 |
| 🎛️ [模型选择器](./packages/model-picker-silicon-based/) | 跨供应商搜索和切换模型，自动匹配模型图标。 |
| 🐳 [更好的子智能体](./packages/subagents-silicon-based/) | 在侧栏「子智能体」中管理运行限制、默认模型和授权清单，创建可重复委派的自定义子智能体。 |
| ✨ [提示词优化](./packages/prompt-optimizer-silicon-based/) | 点击发送按钮左侧的魔法棒，把输入框里的提示词改写得更清晰。 |
| ❄️ [氛围](./packages/composer-effects-silicon-based/) | 为输入框添加落雪、冰霜等动效。 |
| ⚙️ [DSH 硅基配置](./packages/settings-silicon-based/) | 在一个页面管理各插件的设置；可从设置对话框或主界面侧栏「DSH 硅基配置」打开。 |
| 🗑️ [删除会话](./packages/delete-session-silicon-based/) | 永久删除本地会话记录，**无法撤销**。 |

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

## 兼容性

- 回溯仅适配 DSH `0.3.0-rc.4`，依赖该版本内部的会话释放机制。无法确认写锁或会话状态时会阻止回溯对话。
- 生成式 UI、提示词优化和更好的子智能体需要 DeepSeek Harness `^0.3.0-rc.4`，配置插件需要 `^0.3.0-rc.3`，其余插件支持 `^0.3.0-rc.2`。
- 仅面向 DSH 的 Web 界面（包括桌面应用中的 Web 界面）。

## 安装

每个插件都是独立的包，按需安装即可；**仓库根目录不是 DSH bundle**。从本地源码安装「DSH 硅基配置」或「回溯」前，先在仓库根目录运行 `npm ci` 安装依赖。

1. 打开 **Plugins → Add plugin**，选择要安装的插件子目录；也可以调用 `plugin_manager` 的 `install_bundle`，把对应子目录的绝对路径作为 `target`：
   - `packages/delete-session-silicon-based`
   - `packages/rewind-silicon-based`
   - `packages/model-picker-silicon-based`
   - `packages/subagents-silicon-based`
   - `packages/prompt-optimizer-silicon-based`
   - `packages/composer-effects-silicon-based`
   - `packages/settings-silicon-based`
   - `packages/gen-ui-silicon-based`
2. **插件安装后默认关闭**，不会立即生效。到 **Plugins** 页按需开启要用的插件即可——每个包都有独立的开关。先装好、再按需逐个开启，就不会一安装就与其他插件起冲突。
3. 刷新界面，即可看到各包独立的名称和说明。

如果从 Git 地址直接安装，每个包要指向仓库内的对应子目录，并固定到完整提交；安装仓库根目录不会得到任何插件。

从旧版 Mermaid 插件升级时，请先停用 `mermaid-silicon-based`，再安装并启用「[硅基]生成式 UI」，避免两个插件同时接管 `mermaid` 代码块；新插件不会自动修改旧插件实例。新插件不读取旧插件的显示偏好和 Host 配置（旧存储键和旧配置文件保留不删除），首次加载使用默认值，需要重新选择图表显示偏好。

## 使用子智能体

1. 在侧栏打开「子智能体」→「自定义子智能体」，点击「新建」。在弹框里填写名称、说明和系统提示词，按需选择头像、模型与权限后保存。
2. 「默认子智能体」始终置顶，可以编辑名称、头像、提示词、模型和权限，不能删除或修改说明。原有的默认模型在这里设置，改名后仍可通过固定 ID `default` 选用它。
3. 主会话可用 `list_subagent_templates` 查看模板 ID、名称和说明。调用 `subagent` 或 `subagent_fork` 时，传入模板 ID 或唯一名称。没有合适的专用模板时，传 `template: "default"` 或省略 `template`。指定不存在的模板会报错。修改或删除模板不会改写已有会话的提示词。
4. 新建会话依次尝试显式指定的模型、专用模板模型、默认子智能体的模型和父模型。继承对话时使用专用模板模型或父模型。关闭「模型授权」时，主会话只能显式指定父模型。开启后，显式选择和专用模板指定的模型都须在授权清单内。默认模型独立生效。
5. 模板可以继承或收紧父会话权限，超出父权限的委派会被拒绝。子会话保留 DSH 的非交互审批策略。
6. `send_message` 可继续已结束的子会话。`wait_agent` 等待下一步的收件箱输入，收到消息或超时就返回。`@` 引用只提供上下文。

## 数据与边界

- 插件不增加第三方服务、账号或遥测。模型选择器沿用 DSH 已有的模型目录和 `/model` 状态。回溯插件在本地运行，无需调用模型。
- 提示词优化会把你点击时的草稿文本发送给当前模型，或在「DSH 硅基配置 → 通用 → 提示词优化」中指定的模型。默认不发送对话上下文；开启「参考当前对话」后，还会发送按设置（1–20 轮、最多 200–20,000 字符）在本地截取的最近几轮用户/助手纯文本，不含工具输出、附件和思考内容。结果只写回输入框，不会自动发送，也不会新建对话。优化偏好由「DSH 硅基配置」统一持久化到 `~/.dsh/silicon-based/settings-silicon-based/config-prompt-optimizer-silicon-based.json`，浏览器 `localStorage` 仅作缓存。暂只支持纯文本草稿，结果返回前草稿若被修改则不会覆盖。
- 回溯插件从启用检查点起，在当前 DSH 配置目录下的 `rewind-silicon-based` 中保存本地 SQLite 快照。快照可能包含敏感文本。仅支持当前工作区内通过 DSH 文件工具写入、编辑、移动或删除的普通 UTF-8 文件，单文件不超过 4 MiB。命令行、外部编辑、符号链接、远程文件和二进制文件不在恢复范围内。检查点过期或记录不完整时无法恢复相应区间。
- 删除仅支持使用绝对路径的本地 JSONL 存储（含 Zstd 压缩）。插件逐个移除会话日志，并尝试清理锁文件和空目录。遇到未知文件、符号链接、其他实例的写锁或无法确认活动状态时会停止。
- DSH 尚未提供正式删除接口。其他窗口、内存中的会话和搜索索引可能暂时保留旧内容。若删除结果未知，请先刷新列表核对。
- 模型选择器的供应商栏宽度和图标开关、环境氛围的选择、左下角菜单的「DSH 硅基菜单 / 原版菜单」选择和「生成式 UI」的 Mermaid 显示偏好保存在浏览器 `localStorage` 与 `~/.dsh/silicon-based/settings-silicon-based/config-gen-ui-silicon-based.json`。旧版 Mermaid 的 `dsh.silicon-based.mermaid.settings` 和 `config-mermaid-silicon-based.json` 不再读取，可手动删除。
- 「DSH 硅基配置 → 通用 → 自动审查」中的「关闭[自动审查]确认弹窗」开关默认关闭，偏好由「DSH 硅基配置」统一持久化。启用后，从访问模式菜单或 `/permission` 切换到自动审查会直接生效，不再显示实验风险确认；完全权限的确认不受影响。
- 生成式 UI 内置的 Mermaid 13 在本地 Web Worker 中生成静态 SVG，禁用交互链接与外部图片。单图上限为 50,000 个 UTF-16 代码单元、500 个节点、600 条边，超限或绘制超过 10 秒时回退至源码。图表主题以插件设置为准。
- 「OpenUI 自动排版」开关开启后，模型可以在回复中输出 `openui` 代码块，由插件在本地渲染为结构化排版、表格和数值图表（52 个组件，AntV G2 绘图），不影响 Mermaid 代码块。图片和 YouTube 默认只显示说明卡，点击后才向第三方发起请求；OpenUI 内的按钮只能修改当前视图、填入输入草稿（不会自动发送）或由点击打开 http(s) 链接；HTML 视图在禁用脚本和网络的沙箱 iframe 中显示。无法解析或超出限制的程序回退为源码。
- 已完成回复的操作行提供「排版这条回复」入口：点击后只把这一条回复发送给所选模型重新排版，结果通过校验后显示在回复下方，可随时收起，原消息不会被改写，也不会自动重试。默认跟随当前会话模型，可在「DSH 硅基配置 → 生成式 UI → 手动排版模型」中指定其他模型。
- 模型选择器会替换 DSH 自带的模型菜单。需要使用原生菜单中的 Agent Team 设置或其他插件添加的菜单项时，请先停用模型选择器。
- 更好的子智能体替换官方设置页，沿用 `subagent` 和 `subagent-model-selection-settings` 配置。模板独立持久化到 `~/.dsh/silicon-based/config-subagents-silicon-based.json`，不依赖「DSH 硅基配置」是否启用；旧版 `storages/silicon_subagents.json` 会在首次加载时一次性迁入。停用后如官方页面未恢复，请刷新或重启 DSH。
- 插件接管内置 Standard、Cordis 和 PTC 预设已开放的委派、模型发现和控制工具。Chat、Minimal 和第三方预设保持原样。会话内的浏览、停止、续聊和后台执行仍由 DSH 提供。PTC 工具查询依赖 DSH 0.3.0-rc.4 的内部接口，升级时需复验。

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
│   ├── settings-silicon-based/         DSH 硅基配置
│   ├── gen-ui-silicon-based/           生成式 UI
│   └── composer-effects-silicon-based/ [硅基]氛围
└── scripts/              客户端构建与各插件的测试
```

每个 `packages/<name>/` 都是一个完整的 DSH bundle，包含自己的 `package.json`、Host 入口、Client 入口、`cordis.patch.yml`、locale 和 icon。

## 开发

构建生成式 UI 需要 Node.js 20 或更高版本。客户端已内置绘图引擎，安装构建好的插件无需单独安装 Mermaid。回溯测试使用内置 `node:sqlite`，建议使用 Node.js 24。在 DSH 桌面版提供的环境中可额外运行 `ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" --test scripts/rewind.test.mjs scripts/subagents.test.mjs`，用临时目录验证实际宿主模块。

```sh
npm ci
npm run build
npm test
```

修改各插件 `src/` 下的客户端源码时，可用 `npm run dev` 自动构建。提交时请带上生成的 `client.js`。

提示词优化带有一组 28 条草稿的确定性评测（模糊、已清晰、代码、约束、缺信息、长草稿和注入）：

```sh
node scripts/prompt-optimizer-eval.mjs list
node scripts/prompt-optimizer-eval.mjs dump > eval-input.json
node scripts/prompt-optimizer-eval.mjs score results.json
```

`results.json` 是 `[{ "id": "...", "output": "..." }]` 或 `{ "<id>": "..." }`。评测脚本不调用模型：先用 `dump` 导出草稿，让真实的优化模型改写后填入 `output`，再运行 `score`。

### 注册插件设置

「DSH 硅基配置」统一渲染设置行、开关和菜单。业务插件在 `apply(ctx)` 中接入自己的状态和写入方法，详见[配置接入指南](docs/settings.md)。

```js
ctx.inject(['siliconSettings'], child => {
  child.effect(() => child.siliconSettings.registerGeneralSection({
    id: 'example-plugin', order: 10, title: () => t('title'),
    store: { subscribe, getSnapshot },
    rows: [{ field: 'enabled', label: () => t('enabled'), onChange: setEnabled }],
  }))
})
```

独立标签页使用 `registerTab`，宿主开关可用 `form` 配合 `switches`。`child.effect` 在卸载时移除注册。整个页面由配置插件绘制，旧的 `Content` 自绘入口已移除。请一并更新配置插件和接入插件。

## 鸣谢·开源项目

本项目使用或分发以下开源项目：

- DeepSeek Harness（DSH 官方）：插件宿主与共享 UI/API
- [React](https://github.com/facebook/react)：插件界面
- [Mermaid](https://github.com/mermaid-js/mermaid)（含 [@mermaid-js/diagram-sankey](https://github.com/mermaid-js/mermaid/tree/develop/packages/diagram-sankey)）：对话图表渲染
- [DOMPurify](https://github.com/cure53/DOMPurify)：渲染内容清理
- [esbuild](https://github.com/evanw/esbuild)：客户端构建
- Schemastery（DSH 官方 vendor）：插件配置 schema
- [思源宋体 Source Han Serif](https://github.com/adobe-fonts/source-han-serif)：按需下载的字体风格（SIL OFL 1.1）
- [霞鹜文楷 LXGW WenKai](https://github.com/lxgw/LxgwWenKai)：按需下载的字体风格（SIL OFL 1.1）

字体许可证见 [Source Han Serif](./packages/settings-silicon-based/assets/SourceHanSerif-LICENSE.txt) 与 [LXGW WenKai](./packages/settings-silicon-based/assets/LXGWWenKai-LICENSE.txt)；其他项目适用各自仓库中的许可证。

## 许可证

[MIT](./LICENSE)
