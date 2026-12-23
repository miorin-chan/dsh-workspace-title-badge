# AGENTS.local

Project rules for this DSH plugin bundle.
This file supplements [AGENTS.md](AGENTS.md) and takes precedence where the two conflict.
Inside `default-workspace`, shared plugin development, UI, Atlas, and release rules live
in the workspace root's `AGENTS.local.md` and `.agents/skills/`; keep only rules specific to this bundle here.

## Scope

This bundle shows a session’s workspace beside its title while the sidebar uses a single list.
[docs/README.md](docs/README.md) covers grouping, archive filtering, and upgrade checks;
[docs/workspace-menu.md](docs/workspace-menu.md) covers the menu bridge.

## Documentation and locales

- Keep `README.md` (English) and `README.zh.md` (Chinese) for users; read [DESIGN.md](DESIGN.md)
  before changing product behavior, and index implementation notes and verification records
  in [docs/README.md](docs/README.md).
- Maintain all eight locales (`en`, `zh`, `ja`, `de`, `es`, `fr`, `pt`, `ru`) together
  across `locale/*.json` and runtime labels.
- Keep the plugin page to a short `meta.description` plus one image and a guide link in `docs/DETAIL.md` (English)
  and `docs/DETAIL.zh.md` (Chinese); other locales fall back to English.
- Write design and development documents in Chinese.
  Put new design records in `docs/` and list them in its index.
- Screenshots are defined in `scripts/shots.mts`; refresh them with `npx @miorin/dsh-plugin-shots --write`.

## Structure and boundaries

- Keep this bundle independently installable and toggleable,
  using supported DSH plugin APIs only (do not modify DSH or patch its internals).
  Keep the factory side-effect-free and release resources in `apply` via `ctx.effect` or `ctx.on`.
- Source lives under `src/` (`host/`, `client/`); `index.js`, `client.js`,
  and compiled `scripts/*.mjs` are build outputs ignored by Git.
- Keep the plugin row id stable. Other plugins must not import this bundle’s `client.js`.
- Read the header of [src/client/index.ts](src/client/index.ts) before changing the client,
  and update it when a DSH-internal dependency or its fallback changes.
- Place the badge only through the public `conversation.session.header.actions` list slot
  and the standard `useWorkspaces` hook; do not read conversation content or guess at the DOM.
  Its `order` must stay below the preset label’s `-10` to hold the first position after the title.
- Follow the sidebar’s public presentation for the name and icon, and fall back to the plain title without an error.
- Follow the active list through `@miorin/dsh-session-list/scope`.
  When live fields are missing, fall back to the persisted `ui-workspace` preferences, always read-only.
- Register list subscriptions and fallback polling only in `apply`; components must not subscribe on their own.
- `@miorin/dsh-header-badge`, inlined at build time and shared with `dsh-agent-preset-switch`,
  provides the layout and the click trigger.
  Keep the badge a single, truncatable line that never squeezes the title or actions, with itself as the only Tab stop.
- Left and right click open the same private target, which only bridges the sidebar’s workspace menu;
  neither navigates nor changes the selected workspace.
  Use the renderer’s `useContextMenu` instead of a hand-written `onContextMenu`.
- The bridge only resolves the target, filters out deletion, and delegates the selection.
  Do not copy item labels, icons, permission checks, or dialogs.
- Filter deletion by the contribution prefix `workspace.delete/`, not by visible text or the `danger` field,
  which would misfire across languages or on future items.
- When a hook, workspace, title, `localStorage`, dictionary entry, icon module, or menu service is missing,
  stay usable or unchanged without logging errors.
- The only `@deepseek-ai/*` runtime reuse is the optional `@deepseek-ai/dsh-client-ui-primitives`
  from the module table; `require` it as optional and check its shape.
  Let `scripts/sync-types.mjs` repin all type packages together.

## Build, check, and format

- On checkout, follow the [source build steps](README.md#build-from-source), which prepare the linked packages first.
  Run `npm test`, `npm run check`, and `npm pack --dry-run --json` to verify.
- After a DSH upgrade, run `node scripts/sync-types.mjs` to repin the type packages and then `npm run check`;
  work through the [upgrade checks](docs/README.md#升级复验) in the running UI.
- Format edited Markdown with `docs/scripts/reflow md <path>`, and run `prek install` once
  after cloning, because Git does not copy hooks (in the DSH sandbox,
  commit with `PREK_HOME="${TMPDIR:?}/prek-dsh" git commit -m "..."`).
