# 项目文档

- [产品设计](../DESIGN.md)：用户问题、交互体验、降级边界与成功标准。
- [英文说明](../README.md) · [中文说明](../README.zh.md)：使用范围与安装方式。
- [工作区菜单的桥接设计](workspace-menu.md)：`workspace` 目标族桥接、
  `workspace.delete/` 过滤与 `useContextMenu` 退化边界。
- [实现约束与验证步骤](../AGENTS.local.md)

## 分组和归档筛选

浏览器保存偏好失败时，侧栏仍能切换分组和归档筛选。
为跟上用户看到的列表，[客户端入口](../src/client/index.ts) 通过 `@miorin/dsh-session-list/scope` 的
`createOrdinaryListSource(ctx.slots)` 订阅 `sidebar.workspaces` 中当前生效的列表。
切换提供方时释放旧订阅。这个子入口在构建时内联，只包含读取列表状态所需的代码，
许可见[共享列表许可证](../LICENSE.dsh-session-list)。

| 当前列表 | 标题标签依据 | 对外提供的归档筛选 | 本地存储检查 |
| --- | --- | --- | --- |
| 快照含有效分组 | 实时 `groupBy` | 实时 `archiveFilter` | 停止轮询并移除 `storage` 监听 |
| 旧版快照缺少有效分组 | 持久化分组 | 实时 `archiveFilter` | 每秒一次 |
| 原生侧栏、折叠后或无有效快照 | 持久化分组 | 持久化筛选 | 每秒一次，有筛选订阅者时每 250 毫秒一次 |

回退时只读 `ui-workspace` 的 `dsh.workspace.view.v5`。
两项共用一次读取，原文变化后才重新解析。其他窗口修改该键或清空存储时立即重读。
定时器和 `storage` 回调先核对当前快照，避免迟到的事件覆盖实时状态。
分组兼容直接存储和包裹在 `state` 等对象内的 `groupBy`。
缺键按默认工作区分组隐藏标签，读取受限、格式损坏或分组未知时显示标签。
归档筛选仅读顶层 `archivedFilter`，缺失或非法时使用 `default`。

本插件通过只读 Cordis 服务 `miorinWorkspaceArchiveFilter` 提供 `getSnapshot()` 和 `subscribe(listener)`，
只向外发布筛选，不订阅自身。
分组和筛选分别在值变化时通知订阅者。
停用时撤回服务，释放列表订阅、定时器与窗口监听。

`npm test` 的客户端夹具覆盖实时快照与旧存储不一致、切换提供方、折叠和恢复列表、旧版分组回退、存储不可用与卸载清理。
实机复验步骤见[项目约定](../AGENTS.local.md#升级复验)。
