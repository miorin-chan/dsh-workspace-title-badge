# Changelog

## 0.1.9 — 2026-12-30

- Support DSH 0.4.1 and align the installation range and build dependencies with this release line.

## 0.1.8 — 2026-12-28

- Minify the client script and check for missing translations across all eight languages at build time.

## 0.1.7 — 2026-12-26

- Support the DSH 0.4.0 release line.
- Switch to `@miorin/dsh-header-badge`'s default direct-click mode: clicking
  or right-clicking the workspace badge directly opens (and re-clicking toggles closed) the bridged workspace menu
  without sliding out a trailing ellipsis button on hover.

## 0.1.6 — 2026-12-22

- Adopt shared `HEADER_BADGE_CSS` and the `12em` default text cap from `@miorin/dsh-header-badge`
  so the session title keeps its width ahead of header actions, hover-reveal does not shift the title,
  and `prefers-reduced-motion: reduce` disables transitions.
- Tighten the workspace name cap on narrow rows (`8em` at `<= 540px`, `6em` at `<= 420px`) via `@container`.
- Scope the `-8px` leading pull-back to when the workspace badge is the first rendered item in `header.actions`.
- Follow the active session list for workspace grouping and archive filters, expose the native switch to Atlas,
  shorten the detail page, and align localized copy.

## 0.1.5 — 2026-12-17

- Share the header badge layout, slide-out action slot, and hover/focus state machine via `@miorin/dsh-header-badge`,
  excluding ring-suppressed `data-dsh-automatic-focus` from holding the button open after menu dismissal.

## 0.1.4 — 2026-12-15

- Support the DSH 0.3.0 release line.
