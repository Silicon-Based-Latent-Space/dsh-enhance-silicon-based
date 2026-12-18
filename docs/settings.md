# 接入 DSH 配置(硅基)

整个页面由 `config-silicon-based` 绘制。业务插件只向可选的 `siliconSettings` 服务注册数据和读写接口。配置插件停用时，业务插件仍能使用已保存的值或默认值。升级时请一并更新配置插件和接入插件。旧版配置页无法识别 `rows`，新版拒绝旧的 `Content` 注册。

## 声明本地偏好

在客户端 `apply(ctx)` 注册语言包后接入。示例中的 `getSnapshot` 返回插件当前偏好，`subscribe` 订阅变化，`save` 写入并通知订阅者。完整实现见 [Mermaid](../packages/mermaid-silicon-based/src/settings.js)。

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
- `options` 可以是数组，也可以是返回数组的函数 `options: () => [{ id, label }, …]`，供加载之后才有内容的选项使用（例如模型目录）。数组在注册时校验；函数的返回值在每次渲染时按同一规则校验。函数依赖的数据变化后，请通过 `store` 通知订阅者并让 `getSnapshot()` 返回新对象，配置页会重新渲染并采集新选项。见 [提示词优化](../packages/prompt-optimizer-silicon-based/src/settings.js)。
- 面板、行和选项均不接受自定义 UI。注册 `Content`、渲染函数、样式、类名等额外字段会报错。文本函数返回的 React 节点不会渲染。需要新控件时扩展配置插件。
- 独立标签使用 `registerTab`，可参考[模型选择器的图标开关](../packages/model-picker-silicon-based/src/main.js)。两种位置都按 `order` 升序排列，`id` 在各自列表内唯一。`child.effect` 在插件卸载时移除注册。

## 宿主配置开关

已有 ConfigForm 的布尔字段使用 `form` 和 `switches`。配置页统一处理订阅、只读、保存中和保存失败。该组也能同时声明 `store` 和 `rows`，本地偏好排在宿主开关之后。见 [节日氛围](../packages/composer-effects-silicon-based/src/main.js)。

```js
{ form, switches: [{ field: 'enabled', label: () => t('enabled'), hint: () => t('hint') }] }
```

## 新控件与 DSH 升级

1. 先查当前安装的 DSH 原生「通用」页。当前基准为 `0.3.0-rc.4`，分组参考 `GeneralSection`，布尔行参考 `DeveloperToolsRow` 和 `Switch`，选择行参考 `DesktopChannelRow` 和 `Menu`，标签参考 `SegmentedTabs`。
2. 只在 [配置页](../packages/config-silicon-based/src/page.js) 和 [公共菜单](../packages/config-silicon-based/src/menu.js) 或同目录新组件扩展渲染。对齐字号、间距、圆角、选中和禁用状态。颜色、阴影、焦点环使用 DSH 主题变量。
3. 更新本指南的字段示例，在 [配置测试](../scripts/test-config.mjs) 覆盖跨插件复用、键盘、写入和卸载。运行 `npm run build`、`npm test`。确认旧偏好仍可读取。
4. 在真实 DSH 的浅色和深色主题下对照原生设置，检查窄屏、长文案、菜单定位、方向键、Esc 和焦点恢复。分清已做的自动化检查和实际界面验收。
