# @miorin/dsh-workspace-title-badge

[简体中文](README.zh.md)

Displays each session's workspace name beside its title in flat-list mode, with an ellipsis
and right-click menu exposing workspace actions without **Delete**.

- Uses the sidebar's folder icon and default-name localization (`default-workspace`).
  The label hides in grouped sidebar views and standalone sessions.
- Requires DeepSeek Harness `>=0.3.0-alpha.1 <0.3.1-0`.
  Install `@miorin/dsh-workspace-title-badge` on its own or enable it
  via **Atlas Modular Improvement Plan** (`@miorin/dsh-atlas-atlas`).
- For a local installation, select the built directory under **Plugins → Add plugin** or use `plugin_manager`.
  The build includes the shared badge and list helpers.

## Build from source

Keep both shared packages under `../../packages` relative to this plugin.
Use pnpm with Node.js `^22.18.0 || >=24.11.0` and run these commands from the plugin directory.

```sh
pnpm --dir ../../packages/dsh-header-badge install --frozen-lockfile
pnpm --dir ../../packages/dsh-session-list install --frozen-lockfile
pnpm install --frozen-lockfile
npm run check
```

## Screenshots

The screenshots show the Chinese interface.

**Label and ellipsis**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/entry-dark.png"> <img width="146"
alt="Workspace label beside the session title with ellipsis" src="docs/assets/screenshots/entry-light.png"> </picture>

**Workspace menu**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/main-dark.png"> <img width="267"
alt="Workspace label beside the session title with its menu open" src="docs/assets/screenshots/main-light.png">
</picture>

[Menu design](docs/workspace-menu.md) · [Project documentation](docs/README.md)
