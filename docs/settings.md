# 接入 DSH 硅基配置

整个页面由 `settings-silicon-based` 绘制，可从设置对话框或主界面侧栏「DSH 硅基配置」打开。业务插件只向可选的 `siliconSettings` 服务注册数据和读写接口。配置插件停用时，业务插件仍能使用已保存的值或默认值。升级时请一并更新配置插件和接入插件。旧版配置页无法识别 `rows`，新版拒绝旧的 `Content` 注册。

## 声明本地偏好

在客户端 `apply(ctx)` 注册语言包后接入。示例中的 `getSnapshot` 返回插件当前偏好，`subscribe` 订阅变化，`save` 写入并通知订阅者。通用设置的实现见[配置页入口](../packages/settings-silicon-based/src/main.js)。插件详情页的独立设置通过 `plugins.bundle.settings` 注册。

```js
ctx.inject(['siliconSettings'], child => {
  const t = ctx.locale.bind(name)
  child.effect(() => child.siliconSettings.registerGeneralSection({
    id: name, title: () => t('title'), order: 20,
    store: { subscribe, getSnapshot },
    rows: [
      { field: 'enabled', label: () => t('enabled'),
        onChange: next => save('enabled', next) },
      { field: 'theme', label: () => t('theme'),
        options: ['auto', 'light', 'dark'].map(id => ({ id, label: () => t(id) })),
        onChange: next => save('theme', next) },
    ],
  }))
})
```

- `getSnapshot()` 读取时不写入。数据未变时返回同一对象，如 `{ enabled: true, theme: 'auto' }`。`subscribe(notify)` 返回取消订阅函数。配置插件负责调用 React Hook 和清理订阅。
- `field` 在组内唯一，行按数组顺序展示。`title`、`label`、`hint` 和选项文案只接受纯文本或返回纯文本的函数。动态说明可使用 `hint: ({ reducedMotion }) => …`，参考 [氛围](../packages/composer-effects-silicon-based/src/setting.js)。
- 布尔字段渲染为开关。带 `options` 的行渲染为单选菜单，选项 `id` 使用稳定字符串，当前字段值必须匹配其中一项。`onChange(next)` 收到布尔值或选项 ID。
- `options` 可以是数组，也可以是返回数组的函数 `options: () => [{ id, label }, …]`，供加载之后才有内容的选项使用（例如模型目录）。数组在注册时校验；函数的返回值在每次渲染时按同一规则校验。函数依赖的数据变化后，请通过 `store` 通知订阅者并让 `getSnapshot()` 返回新对象，配置页会重新渲染并采集新选项。
- 选项列表可以为空，表示「加载中 / 暂无选项」：不会报错，菜单暂时禁用，数据就绪后经 `store` 通知刷新即可。选项刷新后若当前值已不在列表中，菜单仍可打开改选有效项（显示「—」）；插件可同时用 `hint` 说明加载或失败状态。
- 函数在渲染时抛错或返回非法列表，配置页会记录警告并把该行按空列表（禁用）显示，不会中断整个设置页；静态数组的非法选项仍在注册时报错。
- `when(snapshot)` 可选，只在 `rows` 中使用：返回 `false` 时该行不渲染，适合随开关隐藏从属设置；回调接收 `store` 快照，抛错时按显示处理并记录警告。
- 设置行文案要克制：`label` 能说明用途时不加 `hint`；`hint` 只写用户从 `label` 或控件状态看不出的约束或影响（范围、读取范围、隐私边界等），不复述默认值、显而易见的后果或实现细节。
- 面板、行和选项均不接受自定义 UI。注册 `Content`、渲染函数、样式、类名等额外字段会报错。文本函数返回的 React 节点不会渲染。需要新控件时扩展配置插件。
- 各功能插件应在自己的插件页通过官方 `plugins.bundle.settings` 槽位注册设置，并按 `subject.kind === 'bundle'` 与包名过滤。`id` 在各自列表内唯一，`order` 升序排列；`child.effect` 在插件卸载时移除注册。可参考[生成式 UI 的设置页](../packages/gen-ui-silicon-based/src/plugin-settings.js)。

## 模型选择行

需要让用户选择模型时，注册 `control: 'model'` 行。`store` 中的字段值是一个 `{ provider, model }` 对象，`null` 表示跟随当前会话的模型。配置插件读取 DSH 的模型目录，复用模型选择器的分组、搜索和键盘操作，不会切换任何会话正在使用的模型。业务插件只提供字段和写入回调。

```js
ctx.inject(['siliconSettings'], child => {
  const t = ctx.locale.bind(name)
  child.effect(() => child.siliconSettings.registerGeneralSection({
    id: name, title: () => t('title'), store: preferences,
    rows: [{
      field: 'model', control: 'model', label: () => t('model'),
      hint: () => t('modelHint'), onChange: setOptimizerModel,
    }],
  }))
})
```

`onChange(next)` 收到 `{ provider, model }` 或 `null`，返回 `false` 表示拒绝写入。模型选择行仅用于本地插件偏好。DSH 的 `modelDirectories` 管理目录缓存和重连失效，读失败后可重试。独立插件详情页使用[共享单选控件](../shared/model-preference.js)，参考[提示词优化](../packages/prompt-optimizer-silicon-based/src/plugin-settings.js)。

## 数字输入行

需要让用户填写有范围的数字时，注册 `control: 'number'` 行。`min`、`max`、`step` 是可选的有限数值：`min` 不得大于 `max`，`step` 必须大于 0；数字行不能同时声明 `options`，其他行也不能带这些数值约束。`onChange(next)` 收到数字，返回 `false` 表示拒绝写入。配置页用官方 `Input` 的 `type="number"` 绘制，失焦或回车提交；非整数、越界或 `onChange` 返回 `false`（或抛错）拒绝写入时，输入框会还原到当前存储值，并在行内显示 `role="alert"` 原因提示；非本地偏好行（`switches` / `form`）显式携带 `options` 或 `min`/`max`/`step` 会在注册时抛错。

```js
rows: [{
  field: 'turns', control: 'number', min: 1, max: 20, step: 1,
  when: snapshot => snapshot.enabled,
  label: () => t('turnsLabel'), hint: () => t('turnsHint'),
  onChange: setTurns,
}]
```

参考提示词优化的上下文设置。

## 宿主配置开关

功能插件在自己的 Host 入口导出 `Config`，客户端再用 `ctx.configForms.get(name)` 取到自己的表单，配合 `switches` 注册布尔字段。配置页统一处理订阅、只读、保存中和保存失败。该组也能同时声明 `store` 和 `rows`，本地偏好排在宿主开关之后。见[氛围](../packages/composer-effects-silicon-based/index.js)与[回溯](../packages/rewind-silicon-based/src/settings.js)。

```js
const form = ctx.configForms.get(name)
ctx.inject(['siliconSettings'], child => {
  child.effect(() => child.siliconSettings.registerGeneralSection({
    id: name, title: () => t('title'), order: 10, form,
    switches: [{ field: 'enabled', label: () => t('enabled'), hint: () => t('hint') }],
  }))
})
```

功能字段放在各自插件的 `Config` 里；配置页只负责渲染 `rows` 与 `switches`，不再提供共享的宿主表单。

## 统一持久化

统一设置页的 `siliconSettings` 扩展和插件独立设置页（`plugins.bundle.settings`）都是界面入口。偏好能否写入 Host 取决于「DSH 硅基配置」提供的存储服务。停用配置插件后，输入预测仍有自己的设置页。服务不可达时，开关、模型和上下文条数的改动只能在本地生效；浏览器禁止存储时仅保留在当前页面的内存中。

在插件独立设置页关闭输入预测后，若保存失败，页面会提示尚未同步并提供「重试」。本地存储可用时，插件单独标记尚未确认的关闭操作，重载后仍禁止预测。重试或重载先读取 Host 的最新版本，再合并关闭操作，保留其他窗口对模型和上下文条数的修改。Host 确认关闭或用户主动重新开启后移除标记。其他偏好只做普通缓存，重新读取时可能由 Host 覆盖。

注册进本页的本地偏好由「DSH 硅基配置」的 Host 侧统一落盘，一个插件一个文件：

```text
~/.dsh/silicon-based/settings-silicon-based/config-<插件ID>.json
```

文件格式为 `{ plugin, version, revision, data }`，写入经临时文件 + fsync + 原子替换 + 目录 fsync。缺失文件读为默认值且不创建；只有真实用户改动才落盘。损坏或更高版本的文件拒绝读取，不会重置成默认。

客户端通过仓库根 [shared/host-config.js](../shared/host-config.js) 的 `createHostConfig({ id, collect, apply, defaults, onError })` 桥接接入：`localStorage` 仍是同步缓存，Host 文件是持久化权威来源。桥接只在真实 DSH 页面（注入 `__DSH_BOOT__`）启用，单元测试可用 `force: true` 和自定义 `fetchImpl` 测试。

桥接契约（破坏性更新，旧 `legacyId` 参数已移除、不再支持）：

- 在插件激活时创建桥接，读取当前缓存作为初始基准。返回值包括 `sync`、`ready`、`reload` 和 `dispose`。初始读取结束后 `ready` 完成，卸载时调用 `dispose()` 释放广播通道并阻止延迟响应覆盖本地状态。
- 同一批 `sync()` 调用共享一个 Promise，Host 落盘后返回 `{ ok: true, data }`。Host 不可达、配置损坏或重试耗尽时 Promise 拒绝。需要确认保存结果的弹窗必须 `await` 并在失败时保留错误提示，例如「编辑工作区外观…」。普通开关调用自行 `.catch(...)` 处理。
- 初始 `GET` 与所有 `POST` 在同一条串行队列上执行。初始 `GET` 在途期间发生的本地修改不会被过期响应覆盖，而是基于最新 `revision` 推送落盘。
- `409 conflict` 不再用远端旧值回滚本地：桥接会把自上次同步以来本地改动的字段合并到最新远端数据上并重试（最多 5 次）；只有未改动的字段采纳远端新值。
- 同一 Host 配置在多个窗口写入时通过 `BroadcastChannel` 同步最新 `revision` 与数据；没有未提交本地修改的窗口自动应用其他窗口写入的结果。
- 文件缺失时只有 `collect()` 与 `defaults` 不同（存在真实用户非默认值）才种子写入；损坏或更高版本文件拒绝读取且不会自动重置覆盖。

子智能体模板单独写入 `~/.dsh/silicon-based/config-subagents-silicon-based.json`。默认模板与其他模板均可保存独立的 `model`。选择「跟随 DSH 设置」会清空该模板的模型，恢复 DSH 的新建和分叉规则。模板页只读取 DSH 的全局默认模型与授权清单，运行限制仍由 DSH 管理。工作区外观沿用已有图标与颜色，名称和目录由官方编辑器管理。输入框和 `/permission` 都使用 DSH 原生确认。

## 新控件与 DSH 升级

1. 先查当前安装的 DSH 原生「通用」页。版本以 [兼容性说明](../README.md#兼容性) 为准，分组参考 `GeneralSection`，布尔行参考 `DeveloperToolsRow` 和 `Switch`，选择行参考 `DesktopChannelRow` 和 `Menu`，标签参考 `SegmentedTabs`。标准控件直接从 `@deepseek-ai/dsh-client-ui-primitives/client` 导入。只有它没有导出的页面布局（标题、分组、卡片、行）才按 `GeneralSection` 的官方样式自绘。
2. 只在 [配置页](../packages/settings-silicon-based/src/page.js) 和 [公共菜单](../packages/settings-silicon-based/src/menu.js) 或同目录新组件扩展渲染。对齐字号、间距、圆角、选中和禁用状态。颜色、阴影、焦点环使用 DSH 主题变量。
3. 更新本指南的字段示例，在 [配置测试](../scripts/settings.test.mjs) 覆盖跨插件复用、键盘、写入和卸载。运行 `npm run build`、`npm test`。
4. 在真实 DSH 的浅色和深色主题下对照原生设置，检查窄屏、长文案、菜单定位、方向键、Esc 和焦点恢复。分清已做的自动化检查和实际界面验收。
