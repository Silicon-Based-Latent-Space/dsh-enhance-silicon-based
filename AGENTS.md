# 硅基插件开发约定

## UI 绘制

绘制任何可见控件前，先读 [UI 绘制与官方控件复用](docs/ui.md)。标准控件复用官方共享控件库 `@deepseek-ai/dsh-client-ui-primitives/client`，不要自绘。

- **官方优先（硬性要求）**：DSH 官方提供可复用组件的，必须使用官方组件，不得自绘替代；官方已有同类界面布局和交互的，必须参照官方布局实现，不得自行另做一套。只有官方确实没有对应组件或布局时，才允许自绘，并遵守本节规范。
- 官方控件库和 React 一样属于客户端共享模块基座，构建已设为 external，源码直接 `import { Button, Switch, … } from '@deepseek-ai/dsh-client-ui-primitives/client'`。控件自带官方样式，文案经 `label` 等 prop 用插件自己的 `t` 传入。
- 按钮、开关、复选、分段、输入、菜单、模态、提示、图标等官方目录里有的控件一律复用；有意的视觉差异提升为 prop，而不是另拷一份。官方目录没有的自定义复合组件才可自绘，且第二个插件也需要时提升为共享源码包。
- 禁止导入其他功能插件目录（`packages/<其他插件>/`）下的私有源码、复制官方已有控件、依赖构建生成的类名。跨插件共享的纯逻辑与自定义复合组件放仓库根 `shared/`（如 `shared/model-picker/`、`shared/host-config.js`），不要把非插件目录放进 `packages/` 下。`scripts/checks/packages.mjs` 会强制检查跨插件私有导入。注意区分：**其他功能插件的私有源码**禁止导入；**官方共享控件库 ui-primitives**（含 `RiskConfirmation`、权限图标等）是 sanctioned 的复用通道，应当使用。
- 自绘部分只用宿主 `--dsw-alias-*` 语义 token：不写颜色字面量，明暗用 `light-dark()`，不读写 `body[data-ds-dark-theme]`/`html[data-ds-theme-source]`，发丝描边 0.5px、高层级表面用 elevation 投影，正圆/胶囊配对 `corner-shape: round`，`:hover` 置于 `@media (hover: hover)`，保留键盘焦点与减少动态效果行为。详见 docs/ui.md 样式规范。
- 改动客户端源码后运行 `npm run build` 和 `npm test`，保留更新的 `client.js`。核对浅色、深色、窄屏和键盘操作，无法实测时说明验证范围。
- 涉及会话替换/删除、日志写锁、子智能体工具真实接管等 Host 运行时改动的，除 `npm test` 外还必须运行 `npm run test:runtime`（用本机 DSH 桌面端 Electron + 内置运行时跑隔离临时目录下的集成测试）。

## DSH 硅基配置

修改配置项前，先读 [配置接入指南](docs/settings.md) 和 `packages/settings-silicon-based/src/page.js`。所有设置页的视觉与交互以当前安装的 DSH 原生设置为准。

- 只有 `settings-silicon-based` 绘制整个「DSH 硅基配置」页面，包括标签、分组、行布局、开关、菜单、说明和交互状态。其他插件仅注册字段、本地化纯文本、状态源和写入回调。
- 使用可选的 `siliconSettings` 服务。通过 `registerGeneralSection` 或 `registerTab` 注册 `store` 和 `rows`，宿主配置开关可使用 `form` 和 `switches`。订阅、React Hook 和控件渲染均由配置插件执行。
- 业务插件禁止向配置页传递 `Content`、组件、渲染函数、样式或类名，禁止注入设置 CSS、覆盖 `.sbc-*` 或复制控件。新增控件先在配置插件实现并补充接入指南和测试。不得恢复旧的自绘入口。
- 对照 DSH 同类控件，使用宿主主题变量；标准控件复用官方 ui-primitives（见上）。不要导入其他功能插件的私有组件或依赖构建生成的类名。业务插件在设置页以外的界面仍由自身维护。
- 设置行文案要克制：`label` 能说明用途时不加 `hint`；`hint` 只写从 `label` 或控件状态看不出的约束或影响（范围、读取范围、隐私边界等），不复述默认值、显而易见的后果或实现细节。从属设置用 `when(snapshot)` 随开关隐藏，不要一直显示无效选项。
- 改动客户端源码后运行 `npm run build` 和 `npm test`，保留更新的 `client.js`。核对浅色、深色、窄屏和键盘操作，无法实测时说明验证范围。
