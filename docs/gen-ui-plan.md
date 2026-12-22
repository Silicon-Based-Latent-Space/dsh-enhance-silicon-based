# [硅基]生成式 UI 插件方案

> 状态：第 1–7 步已实施，自动化测试通过（`npm test` 343 项：331 通过、12 跳过、0 失败）；第 8 步安全/性能审计已做代码级复核与体积测量；真实 DSH 界面验收见第 16 节  
> 日期：2026-12-21  
> 插件名：[硅基]生成式 UI  
> 包 ID：`gen-ui-silicon-based`  
> 当前兼容基线：DSH `0.3.0-rc.4`
> 测试入口：原先按功能拆分的 gen-ui 测试已合并到 `scripts/gen-ui.test.mjs`，下文历史条目中的旧文件名仅作记录。

“生成式 UI”合并现有 Mermaid 与新增 OpenUI 能力。本方案确定其架构、能力边界、旧插件替换和验收标准。

## 1. 背景与结论

AI 回复经常以连续长文呈现，缺少信息层级。OpenUI 可以让模型在回答时生成受约束的 UI 描述，再由客户端渲染为排版、表格和数据图表。项目已有 Mermaid 插件，擅长流程图、时序图、状态图、类图、ER 图、甘特图等语义图。

OpenUI 官方组件库虽然有 `Chart`，也有 `Svg`、`Path`、`Line` 等绘图基元，但没有与 Mermaid 对等的流程图、时序图等语义图组件。让模型用 SVG 基元手算节点坐标和连线，不可靠，也不符合本项目的安全边界。因此两者不能相互替代，但适合合并为一个插件：

- 一个插件统一负责 AI 回复的结构化展示。
- OpenUI 负责排版、卡片、表格、指标和数值图表。
- Mermaid 继续负责流程、关系、状态、时序等语义图。
- 内部保留两种语法和两套专用渲染器，不让 OpenUI 用 SVG 模拟 Mermaid。

## 2. 已确认的设计决策

1. **只交付一个插件 bundle**，不再新增一个与 Mermaid 并列的 OpenUI 插件。
2. 正式插件名为“[硅基]生成式 UI”，英文名为“[Silicon-based] Generative UI”；包 ID 和目录分别为 `gen-ui-silicon-based`、`packages/gen-ui-silicon-based`。
3. 新包替换原 `mermaid-silicon-based` bundle，复用其 Mermaid 实现并迁移旧偏好；最终仓库不保留两个并行插件。
4. `mermaid` 代码块继续进入现有 Mermaid 渲染器；`openui` 代码块进入新的 OpenUI Renderer。
5. 不替换完整的 `conversation.chat.node` / `assistant-step`，继续使用 `conversation.chat.markdown.fence`，保留 DSH 原生消息行为。
6. OpenUI 复用语言、解析器和 React Renderer，不直接引入 `@openuidev/react-ui` 的整套视觉组件。
7. 以官方 `@openuidev/intelligent-ui-library` 当前 52 个组件为全量覆盖基线，逐项用 DSH 官方控件、宿主主题 token 或安全的自定义复合组件适配，并保留 Zod 校验。
8. 新回答以直接生成为主：Host 追加 OpenUI 系统提示词，模型按内容选择普通 Markdown、OpenUI 或 Mermaid。
9. 已有回复提供手动排版入口：只有用户点击时才发起第二次模型请求，不自动转换所有长回复。
10. 原始会话内容始终是事实来源；所有增强视图都能查看原文，失败时回退，不改写会话日志。
11. OpenUI 的自动排版可以独立关闭；关闭后，现有 Mermaid 渲染、设置、预览和导出仍完整可用。
12. 允许破坏式更新：后续直接按新结构实现，不为旧版本代码和逻辑保留兼容层；第 1–3 步已实现的旧偏好迁移不再作为最终验收约束，可直接移除。

## 3. 目标与非目标

### 目标

- 改善长回答的标题层级、摘要、分组、对比和重点信息展示。
- 在有真实数值数据时，用受控数据图表替代表述繁琐的文字。
- 保留普通 Markdown 的简洁性，不把所有回答都卡片化。
- 保留并复用现有 Mermaid 的离线渲染、主题、缩放、源码、预览和 SVG/PNG 导出。
- 支持流式回答、失败回退、原文切换和已有回复的手动排版。
- 覆盖官方 Intelligent UI 当前 52 个组件；视觉和交互遵循 DSH，高风险能力使用安全等价行为。
- 默认不增加第三方云服务、账号、遥测或 OpenUI Gateway 请求。

### 非目标

- 不让模型生成或执行任意 HTML、JavaScript、React 组件或绘图脚本。
- 不用 OpenUI SVG 基元替代流程图、时序图或其他 Mermaid 语义图。
- 不接管完整助手消息，不重新实现官方复制、检查、fork、文件链接等行为。
- 不开放模型生成 UI 后的任意工具调用、Mutation 或自动 Action；表单和按钮只能执行明确白名单内的本地交互、填充草稿或打开安全链接，不自动发送消息或操作工作区。
- 不把手动排版结果写回原始会话，也不默认持久化一份额外的对话副本。
- 不为了合并而抽象一个“万能图表组件”；两套渲染器只共享确有必要的插件级能力。

## 4. 能力分工

| 内容 | 默认展示方式 |
| --- | --- |
| 短回答、普通解释、连续对话 | DSH 原生 Markdown |
| 代码、命令、补丁、排错细节 | DSH 原生 Markdown 和代码块 |
| 长文摘要、分组、对比、重点、计划 | OpenUI 结构化布局 |
| 指标、键值信息、小型数据表 | OpenUI 组件 |
| 柱状、折线、面积、饼图、散点等数值图表 | 受控 OpenUI `Chart`，由成熟图表框架渲染 |
| 流程图、时序图、状态图、类图、ER 图、甘特图 | Mermaid |
| 用户明确指定的输出格式 | 用户要求优先，不强制转换 |

OpenUI 与 Mermaid 可以在同一条回复中共存，但不能把 Mermaid 源码作为字符串嵌入 OpenUI 组件。需要语义图时直接输出独立的 `mermaid` 代码块。

## 5. 总体架构

```text
Host
├─ 生成式 UI Config
│  └─ OpenUI 排版开关
├─ OpenUI 系统提示词段
│  ├─ 由同一组件定义生成 spec / prompt
│  ├─ inlineMode: true
│  └─ 禁用 tools、Mutation 和 editMode；按需开放纯本地 bindings / functions
└─ 手动排版模型路由
   ├─ 校验消息、模型和大小
   ├─ 通过 ctx.llm.prepareCall 调用 DSH 已配置模型
   └─ 只返回转换结果，不写会话

Client
├─ conversation.chat.markdown.fence / key = mermaid
│  └─ 现有 Diagram、Worker、预览和导出
├─ conversation.chat.markdown.fence / key = openui
│  ├─ OpenUI Renderer
│  ├─ 自定义 DSH 组件库
│  ├─ 受控数据图表
│  └─ 原文与错误回退
├─ conversation.chat.assistant-actions
│  └─ 手动排版动作、取消和按消息缓存
└─ siliconSettings
   ├─ 保留现有 Mermaid 设置
   ├─ OpenUI 排版开关
   └─ 手动排版模型
```

### 包替换与旧偏好迁移

“生成式 UI”使用新的包 ID，因此实施时不是保留两个包，而是：

- 将现有 Mermaid 实现迁入 `packages/gen-ui-silicon-based`，最终从 workspace 插件清单中移除 `mermaid-silicon-based`。
- 新插件安装后仍默认关闭。已有 Mermaid 用户应先停用旧插件，再启用“生成式 UI”，避免两个实例同时接管 `mermaid`；安装和升级说明必须明确这一步。
- 不自动卸载或修改旧插件实例，也不删除旧设置文件，保留用户回退的能力。
- 新本地存储键为 `dsh.silicon-based.gen-ui.settings`，新 Host 配置文件为 `config-gen-ui-silicon-based.json`。
- 不兼容旧 Mermaid 插件的偏好（2026-12-21 决定采用破坏式更新）：不读取旧的 `dsh.silicon-based.mermaid.settings` 和 `config-mermaid-silicon-based.json`，旧键与旧文件原样保留、不迁移也不删除；首次加载使用默认值。
- 不搬移会话内容。历史消息中的 Mermaid 源码仍由新插件直接渲染。
- 新增字段缺省时使用默认值。

## 6. 新回答的直接生成流程

1. Host 从自定义组件库生成稳定的 OpenUI spec 和系统提示词。
2. 通过 `ctx.systemPrompt.section(...)` 追加提示词，不使用 `complete: true`，不替换宿主系统提示词。
3. 提示词使用 `inlineMode: true`，允许模型在无需 UI 时直接回答 Markdown。
4. 模型认为结构化展示确有价值时，输出 `openui` 代码块；Client 只接管该代码块。
5. 普通 Markdown、其他代码块和 Mermaid 仍走 DSH 原生或现有插件路径。

系统提示词至少包含以下产品规则：

- 只有结构或图表确实改善阅读时才使用 OpenUI。
- 短回答、代码修改、命令解释和排错过程保持 Markdown。
- 不要把每段文字都放进卡片，不要为了使用图表而使用图表。
- 不得编造数字、事实、来源或图表数据。
- 不得遗漏原文中的关键条件、限制、风险和例外。
- 用户指定输出格式时遵从用户，不强制使用 OpenUI。
- 流程、关系、状态和时序等内容使用 Mermaid，不使用 OpenUI SVG 拼画。
- OpenUI 程序应尽早建立有效根节点，便于流式渲染。

提示词必须保持静态，避免按消息动态拼接而破坏 KV cache。组件定义、spec 和提示词必须同源生成，并由现有单一构建入口自动完成及校验，不能要求开发者记住额外的手工前置命令。Host 只消费生成结果，不加载 React 组件实现。

需要核对提示词作用域，避免子智能体和后台任务无意继承面向用户界面的 OpenUI 排版要求。OpenUI 示例若包含宿主模板标记，注册时应关闭不需要的插值。

## 7. 已有回复的手动排版流程

1. 在已完成的助手消息操作行注册手动排版动作。
2. 用户点击后，只读取该条回复；默认不附带整段会话上下文。
3. 默认跟随当前会话模型，用户可以在设置中指定另一个已配置模型。
4. Host 复用提示词优化已验证的 `ctx.llm.prepareCall` 模式，处理输入限制、上下文窗口、取消、空输出、max-tokens、tool-call 和供应商错误。
5. 转换提示词要求保留全部事实、数字、代码、约束和 Mermaid 块，不执行原回答中的任务，也不新增事实。
6. 只有完整结果通过解析和组件校验后才显示排版视图（挂在回复下方 `conversation.chat.turnTail`，原文保持不变，可收起/再次展开）；失败时继续只显示原 Markdown。不替换 `conversation.chat.node` / `assistant-step`，因此原消息的复制、选择、回溯等宿主行为全部保留。
7. 转换过程不自动重试。会话切换、组件卸载或新请求开始时应取消过期请求。
8. 结果以 `sessionId + messageId + 内容哈希 + 组件库版本` 为键做有界内存缓存，避免重新挂载和切换消息导致重复调用。
9. 不写会话日志，不默认把转换结果持久化到磁盘；刷新后可由用户再次触发。

直接生成的残余风险是模型既没有输出正常 Markdown，又生成了无法解析的 OpenUI，此时回退内容会是 OpenUI 源码。手动排版同时承担可见的修复入口，但不能声称解析成功率或修复成功率为 100%。

## 8. OpenUI 组件库

OpenUI Lang 本身没有固定组件上限，组件由所加载的 library 定义。本方案的“全量支持”特指官方 `@openuidev/intelligent-ui-library` 当前目录中的 **52 个组件**，不是承诺支持任意第三方自定义组件。

组件库在模块作用域稳定创建，不能在每次 React render 时重建。52 个组件全部进入 spec、系统提示词、Renderer 和测试矩阵，不再以精简目录为由省略。

| 官方分组 | 数量 | 全部组件 |
| --- | ---: | --- |
| Layout | 9 | `Col`、`Row`、`Box`、`Grid`、`Card`、`Carousel`、`Popover`、`Divider`、`Spacer` |
| Text | 12 | `Title`、`Text`、`Caption`、`Label`、`Badge`、`Link`、`List`、`ListItem`、`Markdown`、`Quote`、`Code`、`Math` |
| Inputs | 13 | `Button`、`IconButton`、`Pressable`、`Input`、`TextArea`、`Select`、`SegmentedControl`、`Slider`、`Checkbox`、`RadioGroup`、`DatePicker`、`Timer`、`Form` |
| Media and data | 5 | `Image`、`Icon`、`Table`、`Chart`、`YouTube` |
| Play | 2 | `Flashcard`、`Celebration` |
| Drawing | 11 | `Svg`、`G`、`Circle`、`Ellipse`、`Rect`、`Line`、`Path`、`Polyline`、`Polygon`、`SvgText`、`HtmlView` |
| 合计 | 52 | `Col` 为官方根组件 |

### 适配原则

- 组件名称、用途和 props 与所选官方版本保持明确映射；若为了安全或 DSH 主题需要收紧 props，必须在组件适配表和测试中写明，不能悄悄忽略。
- 标准控件优先映射到 DSH `ui-primitives`；官方没有的 Carousel、Flashcard 等复合组件才自绘。
- 不直接引入 OpenUI 官方 Radix/Tailwind 视觉体系，但复用其组件语义、schema、spec 和必要的运行时能力。
- 不为模型开放任意 className、style、主题色或阴影参数；官方 props 中存在此类字段时，通过适配层映射到固定 DSH 语义样式。
- 每个组件都要有正常、空数据、长文本、错误输入、窄屏、键盘和明暗主题测试。

### 文本与富内容

- `Text`、`Title` 等普通文本默认按文本节点渲染。
- `Markdown` 使用安全 Markdown 管线，禁用原始 HTML、危险 URL 和外部资源自动加载。
- `Code` 提供只读代码展示与复制，高亮实现不得执行代码；技术回答仍优先使用原生 Markdown 代码块。
- `Math` 使用成熟数学渲染器并启用严格模式，不允许 Trust HTML、外部资源或宏导致的网络/脚本能力。
- `Table` 支持窄屏滚动、空状态和行列上限。
- `Link` 只允许明确的 `https` / `http` 地址并由用户点击打开，禁止 `javascript:`、`data:` 等协议和自动跳转。

### 输入、表单与 Action

- Inputs 和 `Form` 支持本地受控状态、校验、键盘操作和错误提示。
- 可按组件需要开放纯本地的 `$variables`、`@Set`、`@Reset` 和无副作用内置函数；状态只属于当前增强视图。
- `@ToAssistant` 的安全等价行为是把内容填入 DSH 输入框草稿，**不自动发送**；用户检查后再按原生发送操作。
- `@OpenUrl` 只处理合法 `https` / `http` 链接并需要明确点击，使用安全的 `noopener` / `noreferrer` 行为。
- 不开放 `@Run`、`Query`、`Mutation`、`toolProvider`、工作区写入或自定义网络 Action。
- `onAction` 运行时按事件逐项白名单处理，不能只依赖 prompt 或 schema 中的 action 限制。
- `Timer`、`Carousel`、`Flashcard`、`Celebration` 支持减少动态效果；页面隐藏、组件卸载和消息切换时清理计时器及监听。

### 外部媒体与 Drawing

- `Image` 和 `YouTube` 默认显示本地生成的占位/信息卡，不自动连接第三方；用户明确点击后才加载对应外部内容。
- 外部资源只接受校验后的 `https` URL，不转发 DSH 凭据，不允许任意协议；加载失败时保留链接和原始描述。
- `YouTube` 使用官方嵌入方式，受宿主 CSP 实测约束；无法嵌入时回退为可点击链接，不尝试绕过宿主限制。
- `Svg` 及其图形子组件支持静态、安全的矢量绘制；移除脚本、事件属性、`foreignObject`、外部引用和危险 URL，并限制节点数、路径长度和画布尺寸。
- Drawing 仍不得代替 Mermaid 的语义图布局；它用于装饰、示意图和用户明确要求的自由矢量内容。
- `HtmlView` 只能放入独立沙箱 iframe，禁止脚本、表单提交、弹窗、顶层导航、同源访问和默认网络访问；静态 HTML/CSS 经清洗后通过受限 `srcdoc` 与 CSP 渲染。
- 沙箱不支持或内容违反限制时回退到源码/说明，不能为了“全量支持”放开任意 HTML 或脚本。

### 数据图表

- 使用 AntV G2 等成熟图表框架，不手写绝对坐标布局。
- 模型只能提交固定图表类型、扁平数据数组和字段映射，不能提交任意 G2 spec 或函数。
- 图表类型使用枚举白名单，起始范围为 `bar`、`line`、`area`、`pie`、`scatter`；若官方 `Chart` 还支持其他类型，在适配表中逐项补齐，而不是开放任意 spec。
- 按需注册实际支持的图表能力，通过构建产物核对三方库体积。
- 图表遵循 DSH 主题；明暗分支使用 `light-dark()` 或 `useTheme` 的 `active.colorScheme`。
- 图表必须有可访问名称，关键数据仍能通过文本或表格读取。
- Mermaid 的缩放、平移和导出交互不机械套用到数据图表。

## 9. 流式、原文和错误行为

### Mermaid

保持现有行为不变：

- `streaming` 或空代码时渲染原生 `children`。
- 完成后进入 Worker 渲染。
- 保留缓存、取消、资源限制、主题、缩放、预览和导出。
- 现有测试不能因为合并而放宽。

### OpenUI

- 使用 Renderer 的流式能力，但首个有效根节点出现前保留原生回退。
- 解析和渲染更新应节流，避免每个 delta 都造成完整布局重算。
- 流式期间保留最后一个有效视图，避免节点闪烁和大幅布局跳动。
- 未完成时不把临时 parse warning 当作最终失败。
- 完成后遇到实质 parse error、unknown component、type mismatch、runtime error 或空 UI，回退原生代码块。
- 每个 OpenUI 块独立设置错误边界，单块失败不能中断整条消息或其他代码块。
- 每个增强块都提供原文切换；查看原文不依赖渲染成功。
- `prefers-reduced-motion` 下不使用无必要的加载动画或过渡。

## 10. 设置与持久化

合并后的设置组保留现有五项 Mermaid 偏好：

- 默认视图。
- 图表主题。
- 自动适应对话宽度。
- 显示图表工具栏。
- 启用放大预览。

新增设置只保留用户能理解的必要项：

- **OpenUI 排版**：控制新回答的系统提示词和手动排版入口；关闭不影响 Mermaid。
- **手动排版模型**：`null` 表示跟随当前会话模型，只用于用户主动触发的二次转换。

OpenUI 排版开关属于 Host 配置，通过配置页的 `form` + `switches` 接入，确保关闭时不只是隐藏 Client，而是真正停止提示词注入。开关变化后的注册/注销行为需按 rc.4 实测。

本地偏好继续由「DSH 硅基配置」统一持久化。旧 Mermaid 本地存储与 Host 文件按第 5 节规则一次性迁移，五个已有字段必须原样生效；新增模型字段接受 `null` 或合法 `{ provider, model }`，损坏字段单独回退默认值。

设置文案遵守现有克制原则：能够从 label 看懂的用途不重复写 hint；模型行只说明它用于手动排版及其发送范围，不复述显而易见的后果。

## 11. 安全、隐私与资源限制

所有 OpenUI 输入都按不可信模型输出处理，包括历史会话中重新加载的内容。

- 使用严格 Zod schema 和官方 52 组件白名单，拒绝未登记的自定义组件。
- 普通文本只通过 React 文本节点渲染；Markdown、SVG 和 `HtmlView` 分别使用第 8 节规定的专用清洗、沙箱与 CSP，不能把 `dangerouslySetInnerHTML` 当作通用渲染捷径。
- 不执行任意 JavaScript、表达式文件或工具调用；纯本地 bindings/functions 也不能访问网络、文件、会话或工作区。
- 禁止 `@Run`、`Query`、`Mutation`、`toolProvider` 和未登记自定义 Action；`@Set` / `@Reset` 只操作当前视图，`@ToAssistant` 只填草稿，`@OpenUrl` 只打开经校验且由用户点击的链接。
- 外部图片和 YouTube 在用户点击前不得自动发起第三方请求，也不得向第三方转发 DSH 凭据或会话内容。
- 限制源码长度、组件数量、嵌套深度、文本长度、表格行列和图表数据点。
- 实现时将限制集中为常量并覆盖测试。建议起始值为：源码 128 KiB、200 个组件、深度 8、表格 100 行 × 12 列、图表 1000 个数据点；再根据真实评测调整。
- 渲染错误只影响当前块，不允许清空或修改原始消息。
- 默认不连接 Thesys、Gateway、Autofix、Reliability Cloud 或其他第三方遥测。
- 直接生成只使用当前会话本来就会使用的模型，不增加第二次模型请求，但会增加系统提示词和可能的输出 token。
- 手动转换会把该条回复发送给所选模型供应商，并产生额外延迟和费用；必须由用户主动触发。

## 12. UI 与主题约束

- 标准按钮、开关、菜单、输入、提示和图标复用 `@deepseek-ai/dsh-client-ui-primitives/client`。
- 不引入 OpenUI 官方 Radix/Tailwind 视觉体系，不复制 DSH 已有控件。
- 自绘布局只使用宿主 `--dsw-alias-*` 语义 token，不写颜色字面量。
- 高层级表面、发丝描边、圆角、`corner-shape`、hover 媒体查询和焦点行为遵守 `docs/ui.md`。
- 不用 `flex: 1` 把所有卡片机械撑满；长回答仍要有明确视觉重心、标题层级和字号中间层。
- 窄屏下分栏退化为单列，表格允许有边界的横向滚动，不能撑破会话宽度。
- 保留键盘焦点、Esc、方向键和触摸滚动行为。

## 13. 工程改造范围

### 生成式 UI

- 将现有 Mermaid 实现迁入 `packages/gen-ui-silicon-based`，最终移除旧 `packages/mermaid-silicon-based` bundle，不保留两个并行插件入口。
- `package.json` 使用 `name: "gen-ui-silicon-based"`，locale 使用已确认的插件名“[硅基]生成式 UI”；配置页分组名保持“生成式 UI”。
- Host 从空入口扩展为系统提示词和手动排版路由。
- Client 增加 OpenUI fence、组件库、图表、错误边界和手动排版动作。
- 设置 store 增加字段时保持快照身份稳定、跨窗口同步和 Host 持久化，并实现旧 Mermaid 偏好的一次性只读迁移。
- `package.json` 增加实际使用的 inject 和固定版本依赖。
- `NOTICE.txt` 增加 OpenUI、Zod、图表库及其传递依赖所需的许可证信息。
- 更新 locale、描述和 README 的功能边界、隐私、token、兼容性、安装替换和旧偏好迁移说明。

### 仓库构建与检查

- 沿用现有 esbuild IIFE 构建，React 和 DSH 官方控件库继续 external。
- OpenUI parser/renderer、Zod 和图表代码进入生成式 UI bundle。
- 组件 spec/prompt 的生成与一致性检查纳入 `npm run build`、`npm run dev` 和 `npm run check:build`，维持单命令流程。
- 更新 `scripts/checks/packages.mjs`：以 `gen-ui-silicon-based` 替换旧 Mermaid 包清单，并检查新的依赖、inject 和禁止跨插件私有导入契约。
- 更新 `scripts/checks/clients.mjs`：模块 ID 使用 `gen-ui-silicon-based`，同一插件注册 `mermaid` 与 `openui` 两个 fence key，以及预期的 assistant action；普通 children 回退必须分别验证。
- 更新 `scripts/mermaid.test.mjs` 的源码引用并保留原有 31 项测试；新增独立 OpenUI 测试，避免把两套测试混成无法定位的大用例。
- 检查单文件 bundle 的原始体积、gzip 体积和启动开销。若体积超预期，优先优化适配器、按需注册和三方依赖，不得以减少官方 52 组件覆盖作为降体积手段，也不依赖 DSH 未提供的代码分割能力。

## 14. 测试与验收

### 自动化测试

至少覆盖：

1. 原有 Mermaid 31 项测试全部保持通过，现有偏好无迁移损失。
2. 只接管 `mermaid` 和 `openui`，其他语言和空内容保持原生 children。
3. 普通 Markdown 回复不经过 OpenUI，不改变官方消息节点。
4. 官方 52 个组件逐项具备有效 OpenUI 样例、渲染、交互或安全回退测试，并核对 spec、prompt 与 Client library 没有漏项。
5. 未知组件、缺必填字段、类型错误、非法 action、危险 URL、脚本/事件属性、沙箱逃逸尝试、过深嵌套和超限数据被拒绝。
6. 流式片段、完成、空 UI、运行错误和异常卸载均有正确回退与清理。
7. 一个 OpenUI 块失败不影响其他 OpenUI 块、Mermaid 或整条消息。
8. OpenUI 关闭时不注册生成提示词和手动入口，Mermaid 功能不受影响。
9. 手动路由校验请求大小、模型、取消、max-tokens、tool-call、供应商错误和空输出。
10. 手动结果按消息缓存，过期响应不能覆盖新消息，不能自动重复请求或写会话。
11. 旧设置、部分损坏设置、跨窗口同步、Host 同步和存储不可用行为保持正确。
12. 用户未点击外部图片或 YouTube 前，默认渲染路径没有 Thesys 或其他第三方网络请求。

### 可靠性与成本评测

建立确定性样例集，至少包含：

- 短回答、长摘要、对比、计划、指标、表格和真实数值图表。
- 代码回答、命令解释、排错、已有 Mermaid 和混合代码块。
- 用户明确指定格式、缺信息、注入文本和伪造 OpenUI 指令。
- 非法组件、错误引用、截断流、深层嵌套和超限输入。

评测不能只检查“显示出 UI”，还应检查：

- 事实、数字、代码和约束是否完整。
- 是否错误地把简单回答卡片化。
- 图表是否适合数据，是否编造数值。
- Mermaid 是否正确保留为 Mermaid。
- 系统提示词和输出 token、首字延迟、完整回答延迟的变化。
- 不同模型和重复运行的成功率，而不是只运行一次。

### 真实 DSH 验收

必须在真实 DSH `0.3.0-rc.4` 中核对：

- 浅色、深色、窄屏、长文案和中英文。
- 键盘焦点、方向键、Esc、焦点恢复和减少动态效果。
- 流式生成、暂停/中断、刷新、会话切换和插件卸载。
- OpenUI、Mermaid、普通代码块在同一条回复中的共存。
- Mermaid 缩放、预览、SVG/PNG 导出无回归。
- 回溯、复制和官方消息操作仍可用。
- 设置关闭后行为恢复，子智能体没有意外输出 OpenUI。

无法完成真实界面验收时，交付说明必须明确区分自动化检查和未实测范围。

## 15. 实现顺序（一次完整交付）

以下顺序按技术依赖排列，不是分期或缩减范围交付。前一步为后一步建立可测试的基础；任何客户端源码改动在对应步骤收尾都运行 `npm run build` 和 `npm test`，保留更新后的 `client.js`。现有 Mermaid 测试从迁移开始必须始终保持通过。

### 第 1 步：冻结基线并复验宿主与依赖兼容性

工作内容：

- 记录当前 `npm test`、Mermaid 31 项测试和客户端构建基线，区分工作区已有改动与本任务改动。
- 对照本机 DSH rc.4 源码复验两个 fence key、assistant action、Host Config、`systemPrompt.section`、配置变化后的生命周期及提示词作用域。
- 用最小静态 OpenUI 程序和流式片段实测 React、Zod、OpenUI parser/Renderer、esbuild IIFE、生产 DevTools 和卸载行为。
- 实测 AntV G2、Markdown、Math、代码高亮、SVG 清洗和 iframe 沙箱所需依赖的浏览器构建方式，固定兼容版本。

完成标准：形成没有产品代码歧义的 rc.4 接口结论；最小 OpenUI 程序可在当前构建体系渲染和回退；依赖版本与已知限制被记录。若最小链路不能工作，先解决依赖兼容，不开始包迁移和组件开发。

### 第 2 步：迁移为“生成式 UI”包并保持 Mermaid 不变

工作内容：

- 将现有 Mermaid 实现迁入 `packages/gen-ui-silicon-based`，更新包名、模块 ID、locale、设置标题和插件描述。
- 更新仓库包清单、客户端契约、测试引用和 README 安装项，最终移除旧 Mermaid bundle 入口。
- 实现新旧 localStorage 与 Host 配置文件的一次性只读偏好迁移；旧文件不删除，新偏好存在时不覆盖。
- 此步只改变包结构和命名，不改变 Mermaid 的 Worker、渲染、主题、缩放、预览、导出和默认行为。

完成标准：新包只注册原有 `mermaid` fence；旧五项偏好完整迁移；Mermaid 31 项测试、仓库契约、`npm run build` 和 `npm test` 全部通过。后续 OpenUI 工作不再夹杂包迁移修改。

### 第 3 步：建立 52 组件唯一清单与同源 spec/prompt 构建

工作内容：

- 建立官方 52 组件清单、版本基线、props 适配表和安全限制表，明确每项对应的 DSH 控件或自定义实现。
- 建立模块级稳定的 Client library；此时可以只有渲染桩，但清单不能漏项。
- 从同一组件定义生成 spec 和系统提示词，将生成、watch 和 `--check` 一致性校验纳入现有单命令构建。
- 增加自动检查：官方目录、组件清单、spec、prompt、Client library 和测试索引必须一一对应，缺少适配或测试即失败。

完成标准：52 个组件没有遗漏或重复；Host 不需要导入 React；修改组件定义后，过期生成物会被 `npm run check:build` 检出。此时尚不向真实会话注入提示词。

### 第 4 步：实现 OpenUI Client 渲染内核

工作内容：

- 在保留 `mermaid` 注册的同时增加 `openui` fence，其他语言和空内容继续返回原生 children。
- 接入 parser、Renderer、模块级 library、逐块错误边界、原文切换和独立失败回退。
- 实现流式节流、首个有效根节点前的回退、最后有效视图保留、完成后的最终错误判断和卸载清理。
- 实现源码、节点、深度、文本、表格、图表、SVG 和 HTML 的统一资源限制入口。
- 用第 5 步的静态布局与基础文本组件打通垂直链路，但不提前开放尚未完成的组件给模型。

完成标准：有效 OpenUI 能显示，非法/截断/空/超限程序只影响当前块；普通 Markdown、Mermaid 和官方消息节点不变；整个过程没有模型请求和第三方网络请求。

### 第 5 步：按依赖顺序完成 52 个组件适配

| 顺序 | 组件与基础能力 | 数量 |
| --- | --- | ---: |
| A. 静态布局与基础文本 | `Col`、`Row`、`Box`、`Grid`、`Card`、`Divider`、`Spacer`；`Title`、`Text`、`Caption`、`Label`、`Badge`、`List`、`ListItem`、`Quote` | 15 |
| B. 富内容与安全链接 | `Link`、`Markdown`、`Code`、`Math`，同步完成 Markdown/URL 清洗和只读代码展示 | 4 |
| C. 本地状态、Action 与交互组件 | 先完成受控状态、`@Set`/`@Reset`、草稿和安全链接 Action，再实现 `Carousel`、`Popover`、全部 13 个 Inputs 组件及 `Flashcard` | 16 |
| D. 媒体与数据 | `Image`、`Icon`、`Table`、`Chart`、`YouTube`，同步完成点击加载、图表数据校验和无障碍替代 | 5 |
| E. 动效与 Drawing | `Celebration`；`Svg`、`G`、`Circle`、`Ellipse`、`Rect`、`Line`、`Path`、`Polyline`、`Polygon`、`SvgText`、`HtmlView`，同步完成减少动态效果、SVG 清洗和 HTML 沙箱 | 12 |
| 合计 | 52 个组件全部具备实现和测试 | 52 |

每组内部都同步完成正常、空数据、长文本、非法 props、窄屏、键盘、触摸、浅色/深色和减少动态效果测试，不留到最终统一补安全。完成标准是 52 组件覆盖矩阵全部为绿色，且没有通过关闭组件来规避失败。

### 第 6 步：开启新回答的直接生成

工作内容：

- 在 52 组件全部可用后，才将同源 prompt 注册到 Host，启用 `inlineMode`，关闭 tools/Mutation/editMode，只开放经过验证的纯本地 bindings/functions。
- 接入 Host Config 的 OpenUI 排版开关；关闭时停止提示词注入和手动入口，Mermaid 不受影响。
- 加入内容选择、事实保真、代码优先 Markdown、语义图优先 Mermaid、用户格式优先等规则。
- 实测提示词注册/注销、插件卸载、配置变化、子智能体作用域、KV cache 稳定性和 token 开销。

完成标准：真实模型能按内容选择 Markdown、OpenUI 和 Mermaid；关闭开关后没有 OpenUI 提示词；非法模型输出安全回退，不导致自动重试或额外请求。

### 第 7 步：实现已有回复的手动排版

工作内容：

- 增加 Host 模型路由、assistant action 和“手动排版模型”设置。
- 实现请求校验、上下文窗口控制、取消、错误映射、空输出/tool-call/max-tokens 拒绝和过期响应丢弃。
- 实现按消息身份的有界内存缓存；切换会话和重新挂载不能重复发请求。
- 转换结果通过同一个 OpenUI parser、52 组件 library 和资源限制后才显示，原始会话永不改写。

完成标准：只有明确点击才产生第二次模型请求；失败保留原 Markdown；没有自动重试、后台重复请求、会话写入或默认磁盘副本。

### 第 8 步：整体安全、兼容与性能审计

工作内容：

- 按组件逐项复核 URL、Markdown、SVG、HTML、Action、外部媒体、计时器和事件监听，不以整页人工浏览代替攻击样例测试。
- 检查同一回复中多个 OpenUI、Mermaid 和普通代码块的隔离、缓存、卸载和异常恢复。
- 测量单文件 bundle、gzip、启动耗时、流式解析和图表渲染开销；通过适配器与按需注册优化，不减少 52 组件覆盖。
- 补齐 NOTICE、三方许可证和依赖来源，确认生产包不携带不需要的 DevTools、遥测或调试面板。

完成标准：安全测试没有未解释的高风险项；构建体积和性能有实测数据；没有通过禁用功能或放宽校验换取通过。

### 第 9 步：模型评测、文档与真实 DSH 验收

工作内容：

- 跑确定性样例和多模型重复评测，检查事实保真、组件选择、图表适用性、Mermaid 保留、token 和延迟。
- 更新 README、兼容性、安装替换、偏好迁移、隐私、外部媒体点击加载、手动排版费用和失败回退说明。
- 最终运行 `npm run build`、`npm test` 和全部 OpenUI 契约/评测检查。
- 在真实 DSH rc.4 验收浅色、深色、窄屏、键盘、触摸、减少动态效果、流式中断、刷新、会话切换、插件卸载、旧偏好迁移和 52 组件交互。
- 核对 Mermaid 31 项原能力及回溯、复制等官方消息行为无回归。

完成标准：第 14 节全部验收项有结果，生成物已更新，文档与实际行为一致；无法实测的项目明确列出，不把类型检查或单元测试声称为界面验收。

以上是同一方案的施工顺序，不表示把能力拆成多个不完整版本交付。

## 16. 技术复验与实施记录

### 第 1 步：基线与兼容性（已完成并复核）

- 基线 `npm test`：213 tests / 201 pass / 12 skip / 0 fail；Mermaid 31/31 pass。
- 已从本机 DSH `0.3.0-rc.4` 的 app.asar 抽取权威源码，确认同一 fence slot 支持 `[key, id]` 维度的多 key 注册，`mermaid` / `openui` 可分离；assistant action 的 owner 为 `messageId`，session 信息由运行时 props 提供。
- `systemPrompt.section` 支持静态/函数文本、`interpolate:false`、精确 disposer 和 retirement；根 Host 注册会被子智能体继承，第 6 步必须排除子智能体或采用合适 agent 作用域。
- OpenUI 开关需要 `.volatile()`；volatile 配置更新不 remount，Host 需监听 `loader/volatile-update`。
- DSH 共享 React 为 19.3.1。固定验证版本：`@openuidev/lang-core` / `react-lang` 1.3.1、`intelligent-ui-library` 0.0.6、Zod 4.6.7；G2 5.4.9、g-svg 2.1.3、marked 18.4.2、DOMPurify 3.5.1、KaTeX 0.18.7、highlight.js 11.13.0。
- 主代理复跑 OpenUI 探针 11/11 与依赖探针 6/6 通过，覆盖 IIFE、双 key、静态/流式/错误回退、卸载、G2 SVG、Markdown/Math/highlight/SVG 清洗和沙箱 helper。
- 实测当前仓库原构建风格会自动挂载 OpenUI DevTools；生产必须显式 `NODE_ENV=production` 并有效 DCE/minify，同时 external `react/jsx-runtime`。

### 第 2 步：包与偏好迁移（已完成并复核）

- 原 Mermaid 包已迁为 `packages/gen-ui-silicon-based`，当前只注册 `mermaid` fence，没有提前注册 `openui` 或注入提示词。
- 新本地 key / Host id 为 `gen-ui-silicon-based`。首版曾只读迁移旧 Mermaid 值；按破坏式更新要求，该迁移层（settings 的旧键读取、host-config 的 `legacyId` 及对应测试）已于第 9 步验收期间移除。
- 主代理逐文件比对确认：除 client、cordis patch、locale、manifest、main 和 settings 外，其余迁移文件与原 Mermaid 字节一致。
- 主代理复跑：全套 220 tests / 208 pass / 12 skip / 0 fail；Mermaid 原 31 项加 4 项迁移测试共 35/35 pass。

### 第 3 步：52 组件契约与同源生成（已完成并复核）

- `src/openui/catalog.js` 以真实 `defineComponent` + Zod 定义官方 52 个组件，root=`Col`；名称、顺序、分组、签名、props 顺序和必填项与 `intelligent-ui-library@0.0.6` 对齐。安全收紧均在 `adaptation.js` 显式登记。
- 当前 52 个 renderer 均为 `() => null` 桩，**不代表视觉组件已实现**；第 4/5 步仍需完成 Renderer 与全部适配器。
- Client library 为模块级单例，不导入官方 Radix/goober/CSS/视觉组件；官方 intelligent-ui 仅用于构建/测试对照。
- spec 与 prompt 由同一 library 生成，已纳入 build / watch / check。prompt 使用自定义 DSH inline 段，支持 Markdown、```openui、```mermaid 混排，不含官方 `openui-lang` fence、Query/Mutation 工作流或 `@Run`。
- 仅 gen-ui 客户端启用 production define + minify；其他插件保持原构建形态。生产 OpenUI 探针无 DevTools、调试 library、网络或遥测。
- 子代理实测 watch 会重新加载变更后的 ESM 并再生成；损坏/缺失生成物会使 check 非零。主代理复跑 `npm run build`、`npm run check:build`、全套测试和独立契约测试均通过。
- 最终自动化：283 tests / 271 pass / 12 skip / 0 fail；其中 gen-ui 63/63、Mermaid 35/35。
- 当前 gen-ui `client.js` 为 2,700,104 bytes / gzip 966,256 bytes，仍只包含 Mermaid 产品路径；生成 spec 63,058 bytes、prompt 23,228 bytes。后续加入 OpenUI/G2 后必须重新测量。

### 第 4 步与第 5 步 A 组：OpenUI 渲染内核与静态布局文本组件（已实施，自动化通过）

- 同一 `conversation.chat.markdown.fence` slot、同一插件 id 下新增 `key = openui`，保留 `mermaid` 注册与行为；空代码、流式无有效根节点、非法/未知/未实现/超限程序回退原生 `children`。
- 接入 `@openuidev/react-lang` 的 `Renderer`、模块级 `openUiLibrary` 与 `createParser`；每块有独立错误边界、原文切换（返回 `props.children`）、Runtime 错误回退，不写会话，不发起模型或第三方网络请求。
- 流式解析与渲染由控制器按 80ms 节流；保留最后有效视图，完成后立即做最终校验；卸载取消待执行计时器并清理订阅。资源限制在渲染前校验源码长度、组件数、嵌套深度与文本长度，并复用 schema 内表格/图表/富内容上限。
- 仅实现 A 组 15 个真实 renderer：`Col`、`Row`、`Box`、`Grid`、`Card`、`Divider`、`Spacer`、`Title`、`Text`、`Caption`、`Label`、`Badge`、`List`、`ListItem`、`Quote`；其余 37 个保留会抛错的桩，校验与渲染均触发当前块回退。`Badge` 复用官方 `Tag`，其余自绘样式只用 `--dsw-alias-*` 等语义 token。
- `adaptation.js` 中 15 项状态更新为 `implemented`，其余 37 项保持 `stub`；新增 `scripts/gen-ui-openui.test.mjs` 覆盖校验、节流、流式保留/回退、A 组静态渲染、Badge 映射、原文切换、错误隔离、卸载清理与样式/源码安全约束。
- 真实 DSH 界面中的浅色、深色、窄屏、键盘焦点与流式交互尚未实测。

### 真实 DSH 安装与 Mermaid 基础验证（2026-12-21）

- 已在 DSH desktop profile 安装本地 `gen-ui-silicon-based` 1.8.0，并确认插件总开关与内部组件均为运行中；失效的旧 Mermaid 条目已不在插件列表。
- 初次测试显示普通代码块，原因是新安装插件的内部组件默认停用，并非语言标记丢失；启用内部组件后，历史回复无需改写即可渲染 Mermaid。
- 已实测流程图渲染、源码切换、图表预览和 SVG 保存流程；预览中的缩放控件可见。PNG、导出文件内容、明暗主题、窄屏和键盘操作尚未实测。
- 源码切回图表时曾观察到一次内联图空白，预览仍正常；需在后续回归中复查，不能据此声称 Mermaid 全部路径已无回归。

### 第 5 步 B–E 组：全部 52 个 renderer 接入（已实施，自动化通过）

- 新增 `interactive-renderers.js`（Link、Markdown、Code、Math、Inputs 13 个、Carousel、Popover、Flashcard）、`data-renderers.js`（Image、Icon、Table、Chart、YouTube、Celebration）、`drawing-renderers.js`（Svg 及 10 个图形子组件、HtmlView）与配套的 `chart.js`、`sanitize.js`、`html-sandbox.js`、`actions.js`、`interactive.css`、`data.css`。
- 契约与渲染分离：`catalog.js` 只定义 schema，renderer 由 `renderers.js` 在 Client 入口注册（`configureOpenUiRenderers`），`OPENUI_IMPLEMENTED_COMPONENTS` 改为由注册表键派生（52 项）；`gen-ui-build.mjs` 仍可在 Node 原生加载 catalog 生成 spec/prompt。缺少 renderer 时组件抛错并由块级错误边界回退，校验层同样返回 `unimplemented`。
- 标准控件复用官方 ui-primitives（`Button`、`Input`、`Checkbox`、`SegmentedControl`、`Menu`、`Pill` 及图标），官方没有的 Carousel、Popover、Flashcard 等复合组件自绘；Markdown 用 `marked.lexer` 生成 token 后直接映射为 React 文本节点，不注入原始 HTML，图片只渲染说明占位。
- Math 改为与官方 primitives 相同的做法：KaTeX `strict: 'error'`、`trust: false`、`output: 'mathml'`，输出由浏览器 `DOMParser` 解析后按 MathML 标签/属性白名单映射为 React 元素，不使用 `dangerouslySetInnerHTML`；无 DOM 环境（Node 测试）回退纯文本。
- Action 白名单在 `actions.js`：只允许 `@Set`、`@Reset`、`@ToAssistant`、`@OpenUrl`，拒绝 `@Run`、自定义 Action、Query/Mutation 等；`@ToAssistant` 只调用注入的 `fillDraft`，`@OpenUrl` 要求用户点击上下文且只接受 http(s)。DSH 接线：`@ToAssistant` 追加到当前输入草稿（已有草稿时另起一行）并提示“已填入输入框，发送前可修改”，绝不自动发送；`@OpenUrl` 使用 `window.open(url, '_blank', 'noopener,noreferrer')`，与 DSH 自身外链处理一致。
- Image/YouTube 默认只显示本地占位卡，点击后才设置 `src`；仅接受 https（拒绝 http、data、带用户名密码 URL），`referrerPolicy="no-referrer"`，YouTube iframe 使用 `youtube-nocookie.com` 与 sandbox。
- HtmlView 使用 DOMPurify + 严格 HTML/CSS 白名单，在 `sandbox=""`、`referrerPolicy="no-referrer"` 的 iframe `srcdoc` 中渲染，CSP `default-src 'none'; script-src 'none'; img-src data:; form-action 'none'; sandbox`，不满足条件时回退源码说明。SVG 先由受控 props 生成标记，再经 DOMPurify 与白名单解析重建为 React 元素，移除脚本、事件属性、`foreignObject`、外部引用与危险 URL，并落实节点数、路径/点长度、viewBox 上限。
- 新增 `scripts/gen-ui-interactive.test.mjs`（18 项）与 `scripts/gen-ui-data.test.mjs`（13 项）；`scripts/gen-ui-openui.test.mjs`、`scripts/gen-ui.test.mjs`、`scripts/checks/clients.mjs`、`scripts/mermaid.test.mjs`、`scripts/settings.test.mjs` 同步到 52 项全部 `implemented`。

### 第 7 步：已有回复的手动排版（已实施，自动化通过）

- Host 新增 `host/layout.js` 与 `/api/gen-ui-silicon-based` 路由（请求头 `x-dsh-gen-ui: 1`），复用提示词优化已验证的 `ctx.llm.prepareCall` 模式：请求校验（仅 `text`/`provider`/`model`，正文 ≤ 200 KiB）、输入 token 预估与输出预算、取消、空输出、`max-tokens`、tool-call、供应商错误映射；Host 开关关闭时返回 403 `disabled`，模型原样返回时返回 409 `unchanged`，不自动重试。
- 排版系统提示词 = 转换规则（保留全部事实/数字/代码/约束/Mermaid 块、不执行原回复任务、不新增事实、只在明显有帮助时使用 OpenUI、只输出排版后的完整回复）+ 与直接生成同源的 `generated/openui.prompt.md`；用户消息用 `<reply>` 标签包裹原回复（标签冲突时自动改名）。
- Client 新增 `manual.js`（模型解析、请求、结果校验、按 `sessionId + turn` 的有界内存缓存，内容哈希 + 组件库版本变化后失效，待处理条目再点一次即取消）与 `manual-view.js`（`conversation.chat.assistant-actions` 的“排版这条回复”图标按钮，`conversation.chat.turnTail` 的排版视图面板）。面板内每条围栏经同一 `conversation.chat.markdown.fence` slot 分发，Mermaid/OpenUI/math/diff 行为与正文一致；面板可收起/展开，打开后自动滚动到可见位置（遵循减少动态效果）。
- 回复正文从当前会话事件窗口读取（`assistant/message` 事件的 `message.id`）；窗口中已不存在的旧消息不显示排版入口。排版结果只在每个 openui 程序通过校验时显示，否则提示原因并保留原文；不写会话日志、不持久化排版副本。
- 设置页新增“手动排版模型”模型选择行（`control: 'model'`，默认跟随当前会话模型，提示文案说明仅发送该条回复给所选模型）。
- 新增 `scripts/gen-ui-manual.test.mjs`（7 项）；`scripts/gen-ui-host.test.mjs` 扩展为 11 项覆盖路由校验与错误映射。

### 第 8 步：安全、兼容与性能审计（代码级复核与测量）

- 逐项复核：Link/Markdown 只放行 http(s) 并带 `noopener/noreferrer`；Markdown 图片不自动加载；Code 只读；Math 无 HTML 注入；Image/YouTube 点击前零请求；SVG/HtmlView 清洗后白名单重建并带 CSP 沙箱；Action 白名单；计时器与监听器在卸载/页面隐藏时清理；源码中无 `dangerouslySetInnerHTML`、`innerHTML`、`eval`、`fetch`、`localStorage` 与主题属性读写（`scripts/gen-ui-openui.test.mjs` 与两份子测试断言）。
- 体积实测（`npm run build` 后）：`gen-ui-silicon-based/client.js` 5,734,521 bytes / gzip 1,834,680 bytes（第 4 步为 3,239,028 / 1,104,082）。未压缩源码占比最高的依赖为 `@antv/g2` 及其 canvas 运行时（G2 默认导入 canvas 渲染器，即使只用 g-svg 也会被打包）、`zod`、`katex`、`html2canvas`（Mermaid PNG 导出既有依赖）。DSH 单文件加载模型不支持代码分割，后续可评估的优化项：G2 仅注册 SVG 渲染器、highlight.js 改为按语言子集导入；这些优化不减少 52 组件覆盖。
- 尚未实测：真实 DSH 中的启动耗时、流式解析与图表渲染开销；NOTICE 与三方许可证需在发布前补齐。

### 第 9 步：真实 DSH 验收（2026-12-21 至 2026-12-22）

- Host 半边（`index.js`、`host/*.js`）由 cordis 加载器以普通 `import()` 加载且无文件监听，Node 会缓存到进程结束，插件页关闭再启用也复用旧模块；只有 `client.js` 经 `dsh-client-hmr` 热更新。Host 侧改动后必须重启 DSH，否则设置页该分组显示“暂时无法读取开关状态”（`settings.describe` 跳过未激活的 fiber）。重启后开关可读，开启后写入 profile patch 的 `config.enabled`。
- 真实会话（DeepSeek V4.1 Flash，提示“给我生成一张 genui 卡片”）已能直接输出 `openui` 代码块并渲染：标题、Badge、引用块、列表、按钮与“查看原文”切换均出现。
- 发现并修复两类样式缺陷：(1) `List(..., "none")` 隐藏标记后正文成为网格首个子项，落入 0 宽的标记列，文字逐字竖排；改为无标记时网格只有 `minmax(0, 1fr)` 一列。(2) 卡片渲染在会话 `.markdown` 树内，宿主元素规则（`.markdown p`、`.markdown li:not(:first-child)`、`.markdown hr`、`.markdown blockquote`、`.markdown h1–h6`、`.markdown pre`）优先级高于单类名规则，导致引用块、分隔线与列表项出现额外边距和边框；相关重置规则统一改为 `.sbo-render` 作用域，分隔线改为与宿主一致的 0.5px 高度背景线。`scripts/gen-ui-openui.test.mjs` 增加作用域与无标记列断言。
- 提示词补充 4px 步进示例（4 = 16px，8 = 32px，省略 Card padding 保持默认）；实测模型曾把 `padding: 16` 当成 16px，实际渲染为 64px。
- 已用真实 Chromium 加载 DSH Markdown 样式表复现并确认修复；修复后在真实 DSH 中复核：卡片引用块、列表、分隔线、按钮紧凑排布，`@Set` 状态切换（换一句 / 打卡）生效。
- 手动排版入口在真实 DSH 中暴露三处缺陷并修复：(1) `form.subscribe` 直接传给 `useSyncExternalStore` 丢失 `this`，槽位崩溃，改为闭包绑定；(2) `ctx.modelDirectories.directoryFor()` 返回的对象没有 `getSnapshot()`，快照在 `directory.store.getSnapshot()` 上，`startLayout` 抛 TypeError 被映射为 `failed`，改用与提示词优化相同的适配；(3) `turnTail` 槽位传入的 `turn` 是时间线回合对象（序号在 `turn.turn`），面板用它拼缓存键得到 `[object Object]`，与操作行写入的键不匹配，面板永不显示；`LayoutPanel` 改为按回合序号取键，并放开 `store.read(key)` 不带 hash 时读取该回合已完成条目。`clients.mjs` 增加绑定订阅与真实目录形状断言，`gen-ui-openui.test.mjs` 增加 `LayoutAction`/`LayoutPanel` 渲染测试。
- 已确认 Host 路由在真实 DSH 中可被客户端请求到达并通过 `prepareCall`（排版请求成功发出）。
- 按产品决定移除 OpenUI 外框：不再渲染边框、背景和“OpenUI”标题栏，内容直接融入正文流，仅在内容下方右侧保留“查看原文 / 查看渲染”文字切换；Mermaid 图表边框保持不变。
- 移除旧 Mermaid 插件兼容层（localStorage 旧键读取、host-config 的 `legacyId` 迁移与对应测试）。
- 修复后在真实 DSH（浅色主题）复核通过：排版视图面板随回复显示（“排版视图”标题与关闭按钮，可收起）；手动排版请求到达 Host 并完成；新会话（“用表格和柱状图对比 Python、JavaScript、Rust…”）渲染出无外框的 G2 柱状图（坐标轴、分组、图例、说明）与可展开的 `Data table`，折叠后显示“注：”正文与“查看原文”，正文在卡片下方连续衔接。
- 用覆盖全部 52 个组件的展示程序在真实 DSH 逐组核对（布局、文本、输入、媒体与数据、互动、绘图），发现并修复 6 处缺陷：(1) `List(..., "none", true)` 时间线里 `ListItem` 自带的文字标记被 `sbo-list-marker-none` 整体隐藏，改为仅在没有自定义标记时才使用该类，并把文字标记时间线的连接线移到标记列右侧；(2) 分段控件绑定值不在选项里时，官方控件指示块停在序号 -1、移到轨道外，现自动选中第一项；(3) `HtmlView` 在浏览器端经 DOMPurify 净化时文本节点全部丢失（自定义 `ALLOWED_TAGS` 未包含 `#text`，Node 测试环境无 DOM、净化器不生效所以未暴露），已补上并增加带模拟净化器的测试；`HtmlView` 不传 `height` 时固定高度（默认 200px，沙箱无法量取内容高度），组件说明改为如实描述；(4) 图标映射只有 28 个名字而提示词承诺任意 lucide 名，扩充到 94 个名字（78 个官方图标），组件说明改为列出可用图标名；(5) 浅色主题下 `--dsw-alias-bg-layer-2` 与页面同色，soft 卡片没有填充，改用 `--dsw-alias-bg-module-platform`；(6) Grid 里的徽标被拉伸到整列宽度，给徽标加 `justify-self: start`。
- 真实 DSH 复核通过：标题、行内图标与徽标、徽标行、链接、有序列表、时间线、Markdown、引用、代码、公式；按钮组、图标按钮、Pressable、输入、下拉、日期、分段控件、滑块、复选、倒计时、单选（卡片 / 胶囊）、表单；图片点击加载、图标行、YouTube 卡片、表格、六种图表；翻转卡片、庆祝；SVG 各图形与 HtmlView 文字。
- 排版入口说明：点击后约十几秒内只有图标闪烁与提示文字变化，结果挂在操作行下方；内容与原回复相近时不易察觉。面板出现时改为滚到面板顶部。
- `@ToAssistant` 填入草稿后的确认改由 OpenUI fence 用官方 `Toast`（成功样式，顶部居中，约 4 秒自动淡出）：宿主 `input.notify('info', …)` 是输入框上方的常驻横幅、无关闭按钮，不再使用；`fillDraft` 改为返回是否填入成功。
- 尚未实测：深色主题（去外框后）、窄屏、键盘操作、YouTube 点击加载、`@ToAssistant`、`@OpenUrl`、排版中途取消。

### 尚未完成的验证与后续硬约束

- OpenUI 已在真实 Electron/Chromium DSH 中完成浅色主题下的基础验收（卡片、图表、表格、排版面板，见第 9 步）；CSP 沙箱、深色主题、窄屏、键盘与多插件共存尚未实测；Mermaid 仅完成上述基础路径实测。
- OpenUI 官方可靠性资料明确说明不完整生成、未知组件、错误引用和空 UI 仍可能发生；第 4 步回退和第 9 步多模型评测不能省略。
- DOMPurify 会保留部分危险 SVG presentation URL 和外部 image 引用，第 5 步保留后置白名单与禁止自动加载逻辑。
- 组件内部文案（如 Image/YouTube 占位卡的“Load image”、Code 的“Copy”）目前为英文，fence 级别的控件文案已双语；若需组件级本地化，需要把 `t` 通过 context 下发到 renderer。
- 合并后的最终 bundle 已包含 Mermaid Worker、OpenUI 和图表库，不能声称轻量。

## 17. 官方资料

- DSH 仓库：https://github.com/deepseek-ai/deepseek-harness
- DSH Slots：https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/slots.zh.md
- DSH UI Chat：https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/client/ui-chat/README.zh.md
- DSH System Prompt：https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/system-prompt.zh.md
- OpenUI 仓库：https://github.com/thesysdev/openui
- OpenUI System Prompts：https://www.openui.com/docs/openui-lang/system-prompts
- OpenUI Renderer：https://www.openui.com/docs/openui-lang/renderer
- OpenUI Actions：https://www.openui.com/docs/openui-lang/actions
- OpenUI Reliability：https://www.openui.com/docs/openui-lang/reliability
- OpenUI Intelligent UI 组件目录：https://github.com/thesysdev/openui/blob/main/packages/libraries/intelligent-ui/README.md
