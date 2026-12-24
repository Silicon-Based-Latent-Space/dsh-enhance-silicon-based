# 工作区多源文件夹（真目录支持）改造报告

> 实施状态（2026-12-23）：主要目录 + 次要源文件夹的 Host 统一存储、模型上下文和 Session 可写根注册已落地；侧栏文件树、`@` 跨目录补全与远程执行主机仍不在本阶段范围内。

## 0. 结论

**可以做，而且不需要修改 DSH 本体。**

当前 `settings-silicon-based` 内置工作区编辑的额外源文件夹只是浏览器 `localStorage` 里的一条记录，不参与会话、模型上下文或文件工具。要做成真正可用的多源文件夹，推荐拆成四层：

1. **Host 存储**：按 Workspace id 保存“额外目录列表”，不修改 DSH 的 Workspace 记录。
2. **Client 编辑**：弹窗读写 Host 记录，主文件夹仍然固定为原生 Workspace path。
3. **模型上下文**：通过 `ctx.systemPrompt.context()` 把当前工作区的源文件夹列表交给模型。
4. **可写根授权**：通过 `ctx.sandboxPolicy.registerWritableRoot(session, folder)` 给每个活跃 Session 注册额外可写目录；文件读取本身不受收窄限制。

这样能做到：

- 模型能看到工作区的多个源文件夹；
- 文件工具能按绝对路径读取额外目录；
- `workspace-write` 模式下，额外目录的写入能通过沙箱；
- 新会话、恢复会话、重新打开界面后都能重新生效。

但这不是“替换 DSH 工作区浏览器”的完整多根实现，仍有明确边界：

- 原生 Workspace 的 `path` 仍是唯一主要目录，不能改；
- 侧栏文件树、`@` 文件补全、工作区文件面板仍以主要目录为根；
- Windows 的进程沙箱忽略额外可写根，只有 DSH 文件工具会遵守；
- 额外可写根是运行时的，会话恢复/派生后需要重新注册（本插件会在生命周期事件里自动补做）。

## 1. 当前行为与问题

### 1.1 现在实际生效的

- 工作区名称：通过 `workspaces.rename()` 写回 Host。
- 主要文件夹：DSH 原生 Workspace 的 `path`，参与会话 cwd、原生工作区归属和沙箱根。
- 图标、颜色：浏览器 `localStorage`，用于侧栏装饰。

### 1.2 现在不生效的

额外源文件夹只保存在：

```text
localStorage: dsh.silicon.workspace-editor.v1
  -> { workspaces: { [workspaceId]: { icon, color, folders: [...] } } }
```

它不会：

- 改变 Session 的 cwd；
- 出现在模型上下文中；
- 改变 `@` 文件补全、侧栏文件树或工作区文件面板；
- 改变文件工具或 Shell 的可访问范围。

因此当前 UI 里的提示“会话仍在主要文件夹中运行”是准确的，也说明多源文件夹目前只是记录。

## 2. 目标语义

| 概念 | 目标语义 |
| --- | --- |
| 主要文件夹 | 原生 Workspace 的 `path`，不可变。新会话默认在这里，侧栏归属由它决定。 |
| 额外源文件夹 | 与 Workspace 关联的附加根目录。保存后进入 Host 记录、模型上下文和 Session 的可写根授权。 |
| 读权限 | DSH 文件系统读取本身不按 Workspace 根收窄；额外目录可读。 |
| 写权限 | `danger-full-access` 不受限；`workspace-write` 通过 `registerWritableRoot` 授权；`read-only` 不可写。 |
| 模型可见 | 每次请求的 runtime context 中列出当前工作区的源文件夹，主要目录标注为 primary。 |
| 侧栏文件树 / `@` | 第一阶段不扩展到额外目录；这是后续独立工作。 |
| 改主要目录 | 不在本阶段实现；DSH Workspace 的 `path` 不可变，改主目录需要重新注册 Workspace 或迁移会话，属于另一项功能。 |

## 3. 已确认可用的 DSH 接口

本机安装版本为 DSH `0.3.0-rc.4`，以下接口来自已安装源码和文档：

| 接口 | 所属包 | 用途 |
| --- | --- | --- |
| `workspaceRegistry.list()`、`Workspace.path` / `sessionIds` | `@deepseek-ai/dsh-workspace` | Host 权威 Workspace 记录；每个 Workspace 只有一个不可变 `path`。 |
| `ctx.agents.list()` / `ctx.agents.get(id)`、`Agent.session` | `@deepseek-ai/dsh-agent` | 枚举实时 Agent 及其 Session。 |
| `ctx.on('agent/created')` / `ctx.on('agent/disposed')` | `@deepseek-ai/dsh-agent` | 在 Agent 出现、消失时注册或清理额外可写根。 |
| `ctx.sandboxPolicy.registerWritableRoot(session, dir)` | `@deepseek-ai/dsh-sandbox-policy` | 给单个 live Session 在 `workspace-write` 下增加可写目录；仅运行时有效。 |
| `ctx.sandboxPolicy.resolve({ session })` | `@deepseek-ai/dsh-sandbox-policy` | 读取解析后的策略，验证额外目录是否进入边界。 |
| `sandbox:policy` runtime context | `@deepseek-ai/dsh-sandbox-policy` | `workspace-write` 下会向模型列出额外可写目录。 |
| `ctx.systemPrompt.context({ name, order, text })` | `@deepseek-ai/dsh-system-prompt` | 注册每个 Session 的 runtime context；text 回调可读取 `context.agent?.session`。 |
| `getContextOrder('WORKING_DIRECTORY' / 'SANDBOX_POLICY')` | `@deepseek-ai/dsh-system-prompt` | 标准槽位是 100 / 110，本功能可用 105。 |
| `createConfigStore` / `configRoute` / `createHostConfig` | `settings-silicon-based` | 统一配置存储、路由与 Client 桥；工作区编辑复用 id `workspace-editor`，不新增路由。 |

**不要**把额外目录写进 `sandboxPolicy.additionalWritableRoots` 配置：那是部署级全局授权，会让所有 Session 都能写这些目录，不适合按 Workspace 管理的目录。

## 4. 总体架构

```mermaid
sequenceDiagram
  participant U as 用户
  participant D as 编辑弹窗
  participant R as settings 配置路由
  participant S as settings 统一存储
  participant A as Agent 生命周期
  participant P as SandboxPolicy
  participant M as 模型

  U->>D: 添加 / 移除源文件夹
  D->>R: createHostConfig GET / POST
  R->>S: 校验并持久化
  S-->>R: revision / folders
  R->>A: 通知目录变更
  A->>P: registerWritableRoot(session, extra)
  M->>P: 下一次工具调用
  P-->>M: workspace-write 允许额外根写入
  S-->>M: systemPrompt.context 提供源文件夹列表
```

数据流：

```text
settings-silicon-based
├── host/
│   ├── store.js      现有统一配置存储（config-workspace-editor.json）
│   └── roots.js      新增：live Session 的可写根注册与重放
└── src/
    ├── workspace-editor/
    │   ├── meta.js       本地缓存 + 文档模型
    │   ├── dialog.js     源文件夹编辑
    │   ├── install.js    Host 配置桥、菜单、浮层
    │   └── ...
    └── main.js           现有设置页；挂载工作区编辑
```

## 5. Host 设计

### 5.1 数据模型

只保存“额外目录”，不重复保存主目录：

```json
{
  "version": 1,
  "workspaces": {
    "2584eab0-2412-48c1-b0a4-afc17252a537": {
      "icon": "code",
      "color": "#2f81f7",
      "folders": ["/Users/me/project-shared"]
    }
  }
}
```

规则：

- `workspaceId` 使用 DSH 的稳定 Workspace id。
- 主目录从 `Workspace.path` 读取，不写入 `folders`。
- 保存前做路径规范化：必须是绝对路径、无 NUL、`fs.realpath` 成功、确实是目录。
- 去重：同一个 Workspace 下不能重复；与主目录相同直接忽略。
- 限制：建议最多 32 个，单个路径最多 4096 字符。
- 目录不存在（或 realpath 后不是目录）：Host 侧只把 realpath 校验为存在目录的路径同时放进模型上下文与可写根（两者严格使用同一份解析结果）；弹窗侧通过目录列表接口检查并在 UI 标记“目录不可用”（`folderMissing`），允许删除不可用目录后保存。保存到 Host 的内容仍保留原始配置，但运行期只授权/注入有效目录。
- 删除 Workspace 后，记录可保留为孤儿或惰性清理；建议读取时忽略并延迟清理，避免误删瞬时不可用的目录。

### 5.2 持久化选型：复用 settings-silicon-based 的统一存储

不要把工作区数据放到独立文件；直接复用本插件已有的统一配置存储：

- Host 侧：`settings-silicon-based/host/store.js` 的 `createConfigStore()` 创建 store 实例后，由 `index.js` 在插件装配时直接传给 `installWorkspaceEditorHost(ctx, store)` 与路由（不再对外 `provide('siliconConfigStore')` 服务，也不使用 `store.register` 元数据参数，仅通过 `store.ensure(id)` 打开配置项）。
- Client 侧：仓库根 `shared/host-config.js` 的 `createHostConfig`（供跨插件共享，弹窗通过 `metaStore` 写入方法 `await` `hostConfig.sync()` 落盘成功后才关窗）。
- 文件：`~/.dsh/silicon-based/settings-silicon-based/config-workspace-editor.json`。
- 文件格式：`{ plugin: "workspace-editor", version, revision, data }`；`data` 里放上面的 `{ version: 1, workspaces }`。
- 写入：沿用现有临时文件 + `fsync` + 原子替换；Client 仍以 `localStorage` 作为同步缓存，Host 为权威。

这正是 `settings-silicon-based` 已经在用的统一持久化，所以不需要新的 Host 路由或第二套 JSON 文件。

### 5.3 Host 读取与变更通知

Host 侧新增的根注册器只需打开现有 store 的同一个 id：

```js
// store 由 settings index.js 中 createConfigStore() 创建并以参数传入
const handle = store.ensure('workspace-editor')
const { data } = await handle.read() // data = { version, workspaces }
handle.subscribe(() => refreshRoots())
```

不需要自定义配置 Host 路由：Client 侧的 `createHostConfig({ id: 'workspace-editor' })` 已经走 settings 插件自己的 `/api/settings-silicon-based/config` 路由。

校验与 revision 冲突由现有 `createConfigStore` / `configRoute` 负责；Host 根注册器只消费 `data.workspaces`，按 Workspace id 找到 `folders`。

### 5.4 Session 可写根注册器

这是“真正有效”的关键。

```js
// 伪代码
const rootsBySession = new Map(); // sessionId -> disposers[]

function reconcileAgent(agent) {
  const workspace = workspaceOf(agent.session);
  const extras = workspace ? projectFolders.get(workspace.id) ?? [] : [];
  disposeRoots(agent.session);
  if (!workspace || extras.length === 0) return;
  const disposers = extras.map(dir => sandboxPolicy.registerWritableRoot(agent.session, dir));
  rootsBySession.set(agent.session.id, disposers);
}
```

生命周期：

- 插件激活时：遍历 `ctx.agents.list()`，为已有 live Agent 补注册。
- `agent/created`：立即注册。
- `agent/disposed`：释放该 Session 的所有注册。
- 项目配置变更：对所有 live Agent 重新对账。
- `agent/pre-step`：做一次轻量兜底对账，防止工作区归属在会话中途变化或插件启动时漏掉。
- `agent/pre-step` 监听器只做同步对账，必须原样 `return next()`，不能改写步骤决策或阻塞请求。
- 插件卸载：统一释放所有 disposer。

Workspace 归属：

1. 优先按 `workspaceRegistry.list()` 的 `sessionIds` 找 Workspace。
2. 未在注册表中的子智能体/派生会话，可回退按 `session.header.cwd` 的 realpath 匹配 Workspace path。
3. 同一 Session 只归属一个 Workspace；发现冲突时保留主归属，避免重复授权。

注意：

- `registerWritableRoot` 是运行时授权，**恢复、fork、Host 重启后必须重新注册**；上面的 `agent/created` + `agent/pre-step` 就是为此。
- 不要调用全局 `additionalWritableRoots` 配置。
- 已存在的 shell 进程保留旧权限；新调用使用新授权。这是 DSH 既有语义，不是本功能可以绕过的。

### 5.5 模型上下文

注册一个 runtime context，而不是系统提示词静态段：

```js
ctx.inject(['systemPrompt'], scope => {
  scope.systemPrompt.context({
    name: 'workspace-editor:source-folders',
    order: 105, // 位于 WORKING_DIRECTORY 100 与 SANDBOX_POLICY 110 之间
    text: (assembly) => renderSourceFolders(assembly.agent?.session),
  })
})
```

渲染示例：

```text
Workspace source folders (primary first):
- "/Users/me/project" (primary, current working directory)
- "/Users/me/project-shared"
```

规则：

- 没有额外目录时返回空字符串，不增加 token。
- 跳过 realpath 校验不通过（不存在、非目录）的目录；进入可写根的目录与注入模型上下文的目录来自同一次 `resolveExtraFolders` 解析结果，并实时按工作区成员关系计算归属（配合 `agent/pre-step` 对账）。
- 不做变量插值，避免路径中的 `{{...}}` 被误处理。
- 建议把该 context 标为 `required: true`，这样用户关闭可选 runtime context 时源文件夹列表仍会交给模型；无额外目录时它仍返回空文本。
- 该上下文会在下一次组装时按 session 重新求值；目录变化不需要单独重写系统提示词。
- `workspace-write` 下 `sandbox:policy` 还会单独列出额外可写目录；这里主要解决 `danger-full-access` 和“让模型知道有哪些源目录”的问题。

## 6. Client 与 UI 设计

### 6.1 数据来源

弹窗打开时：

1. 读取 Workspace 列表，主目录来自 `Workspace.path`。
2. 通过本插件的 `createHostConfig({ id: 'workspace-editor' })` 从 settings 统一配置读取 `folders`；`localStorage` 作为同步缓存。
3. 保留现有图标/颜色逻辑；额外目录改为统一 Host 配置数据。

保存时：

1. 校验至少保留主目录，额外目录不能与主目录重复。
2. 更新本地缓存并调用 `hostConfig.sync()`，由 settings 插件现有 `api/settings-silicon-based/config` 路由写入 Host。
3. 成功后关闭弹窗；Host 侧订阅该配置并立即对 live Session 重新注册可写根、更新模型上下文。
4. 写入冲突由现有 revision 机制处理；界面可提示用户重新打开弹窗获取最新值。

### 6.2 交互

- “源文件夹”第一行固定展示主目录，带 `主要` 标签；不提供“改主要”。
- `+ 添加` 继续使用现有系统目录选择器。
- 额外目录行支持移除；目录不可用时显示状态，不静默删除。
- 说明文案从“会话仍在主要文件夹中运行”改为“保存后，额外目录会加入当前工作区；模型可读取，工作区写入模式下可写。”
- 如果 Host 不可达：显示错误，不把“仅本地保存”当作成功。

### 6.3 迁移

从当前版本升级时：

- Host 记录不存在但 `localStorage` 中有旧 `folders`，首次打开可以 POST 这些旧值作为迁移；
- 迁移成功后再由 Host 作为权威来源；
- `localStorage` 仅保留图标/颜色缓存，不再作为额外目录的权威来源。

## 7. 为什么不选其他实现

| 方案 | 问题 |
| --- | --- |
| 只把额外目录塞进 `sandboxPolicy.additionalWritableRoots` 配置 | 全局授权，所有 Workspace 的所有 Session 都获得写权限，不适合按工作区隔离。 |
| 为每个额外目录再建一个 DSH Workspace | 会把同一项目的会话拆到多个工作区，侧栏和归属都会乱，且不是“一个项目多源文件夹”。 |
| 直接修改原生 Workspace 的 `path` | DSH 的 Workspace path 不可变，会话 cwd 和归属校验依赖它；改 path 会导致会话不匹配。 |
| 换掉整个侧栏工作区浏览器 | 能实现完整多根 UI，但工程量远大于本功能；本方案先解决“模型和文件工具真正能用”。 |
| 只写 localStorage | 当前状态；模型和 Host 完全看不到，等于无效。 |

## 8. 分阶段实施

### 阶段一：Host 项目存储与弹窗读写

- 新增 Host 项目存储、路径校验、revision。
- 新增 GET/POST 路由。
- Client 弹窗改为读 Host、保存到 Host；保留现有图标/颜色。
- 迁移旧 localStorage `folders`。
- 增加 Host 存储和路由单元测试。

### 阶段二：真正生效的可写根与模型上下文

- 新增 Session 根注册器，监听 `agent/created` / `agent/disposed`，`agent/pre-step` 兜底。
- 注册 `systemPrompt.context` 源文件夹行。
- 处理 Workspace 归属、子智能体回退、恢复/fork 重注册、插件卸载清理。
- 增加注册生命周期、上下文文本、沙箱策略解析测试。

### 阶段三：状态、可用性与多窗口冲突

- 目录缺失、不可访问的 UI 状态。
- 两窗口编辑的 revision 冲突。
- Workspace 删除后的孤儿记录清理。
- CUA 验收。

### 阶段四（可选，独立）

- 侧栏文件树、`@` 文件补全、工作区文件面板支持额外目录；
- “在 Finder 中显示”额外目录；
- 改主要目录/工作区迁移。

工作量参考（单人）：阶段一约 1.5–2 天，阶段二约 2–3 天，阶段三约 1–2 天；阶段四另计。

## 9. 测试与验收

### 自动化

- 项目存储：路径规范化、去重、不存在目录、revision 冲突、损坏文件拒绝。
- 路由：GET/POST、错误 content-type、非法 workspace id、非目录、409、503。
- 根注册：`agent/created` 注册、`agent/disposed` 释放、目录变化重注册、插件卸载清理、恢复/fork 后重注册。
- 上下文：无额外目录不出行；有额外目录输出 primary + extras；缺失目录跳过。
- 兼容性：`sandboxPolicy` / `systemPrompt` 缺席时插件仍能启用，只是不生效。

### DSH 实测

1. 在弹窗给工作区添加一个真实目录（例如 `/tmp/ws-extra`）。
2. 保存后检查模型上下文：应出现该目录。
3. 在 `workspace-write` 模式下让 Agent 在 `/tmp/ws-extra/probe.txt` 写入文件，应成功。
4. 切到 `read-only`，同一写入应返回沙箱拒绝，读取仍可用。
5. 重开会话/恢复会话/重启 Host 后，再次写入仍能成功（验证重注册）。
6. 移除额外目录后，模型上下文消失，写入被拒。
7. 两个窗口同时编辑，revision 冲突能提示并重试。
8. Windows 上确认文件工具遵守额外根，沙箱进程不遵守（按 DSH 已知限制）。

## 10. 风险与开放问题

| 风险 / 问题 | 说明 |
| --- | --- |
| 主目录不可改 | DSH Workspace path 不可变；本方案不提供“改主要”，只提供附加目录。 |
| 侧栏/文件树/@ 不包含额外目录 | 第一阶段只保证模型和文件工具可用；完整文件浏览是后续独立工作。 |
| Windows 进程沙箱 | 额外写授权只对文件工具生效，沙箱进程忽略；需要明确告知用户。 |
| 远程执行主机 | `registerWritableRoot` 授权的是本地 Session/执行主机上的路径；远程主机需要另一套路径和授权，暂不支持。 |
| 子智能体归属 | 子智能体 Session 可能不在 Workspace `sessionIds` 中；需要决定是否通过 header cwd 继承父工作区权限。建议继承，避免子智能体看不到源目录。 |
| 目录丢失 | 不应自动删除记录；UI 显示不可用，模型上下文跳过，待恢复后重新可用。 |
| 路由安全 | Host 路由需要 owner-only / 自定义头 / JSON 校验，避免跨站误调用；不要信任 Client 传任意路径，Host 自行 stat 和 realpath。 |
| 跨窗口一致性 | 单进程 JSON 存储不会自动跨进程推送；同 Host 通过 POST 后 GET/revision 足够。多 Host 场景另行设计。 |
| Token 成本 | 源目录列表只在有额外目录时出现，通常很短；不要为每个目录重复写说明。 |

## 11. 建议

如果产品目标是“一个工作区确实有多个源文件夹，模型和文件工具能真正使用”，建议按本报告的阶段一 + 阶段二实施：

- 主文件夹保持原生 Workspace 的不可变 `path`；
- 额外目录存 Host、进入 runtime context；
- 对 live Session 调 `sandboxPolicy.registerWritableRoot`；
- 保持 `read-only` / `workspace-write` / `danger-full-access` 的既有语义，不另造一套权限系统；
- 文件树和 `@` 跨目录放到后续阶段，避免这次改动无限扩大。

这套方案不需要修改 DSH 本体，能与当前 `settings-silicon-based` 内置工作区编辑兼容；存储复用该插件现有的统一配置，Host 侧只需新增根注册器与 Session 生命周期对账。
