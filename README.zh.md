# @miorin/dsh-workspace-title-badge

[English](README.md)

在侧栏单列表模式下于会话标题旁显示所属工作区名，悬停展开省略号或右键即可打开不含 **删除** 的工作区操作菜单。

- 沿用侧栏文件夹图标与 `default-workspace` 默认名本地化；在按工作区分组视图或无工作区归属的会话中自动隐藏。
- 需要 DeepSeek Harness `>=0.3.0-alpha.1 <0.3.1-0`。
  可独立安装 `@miorin/dsh-workspace-title-badge`，或通过 **模块模块化改良计划**（`@miorin/dsh-atlas-atlas`）按需启用。
- 本地安装时，从 **插件 → 添加插件** 选择构建好的目录，也可通过 `plugin_manager` 安装。
  构建产物已包含共享的标签和列表辅助代码。

## 从源码构建

将两个共享包放在相对本插件的 `../../packages` 下。
准备 Node.js `^22.18.0 || >=24.11.0` 和 pnpm，在插件目录执行以下命令。

```sh
pnpm --dir ../../packages/dsh-header-badge install --frozen-lockfile
pnpm --dir ../../packages/dsh-session-list install --frozen-lockfile
pnpm install --frozen-lockfile
npm run check
```

## 实拍截图

**工作区标签与省略号**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/entry-dark.png">
<img width="146" alt="工作区标签与省略号" src="docs/assets/screenshots/entry-light.png"> </picture>

**工作区菜单**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/main-dark.png"> <img
width="267" alt="会话标题旁的工作区标签及展开的菜单" src="docs/assets/screenshots/main-light.png"> </picture>

[菜单设计](docs/workspace-menu.md) · [项目文档](docs/README.md)
