# 项目文档

- [产品设计](../DESIGN.md)：用户问题、交互体验、降级边界与成功标准。
- [英文说明](../README.md) · [中文说明](../README.zh.md)：使用范围与安装方式。
- [工作区菜单的桥接设计](workspace-menu.md)：`workspace` 目标族桥接、
  `workspace.delete/` 过滤与 `useContextMenu` 退化边界。
- [实现约束与验证步骤](../AGENTS.local.md)

## 分组读取边界

插件每秒检查一次 `ui-workspace` 的 `dsh.workspace.view.v5`，其他窗口修改该键或清空存储时立即重读。
原文变化后才重新解析 `groupBy`。缺键时按默认工作区分组隐藏标签，读取受限、格式损坏或分组未知时继续显示标签。

可选的 Cordis 服务 `miorinWorkspaceArchiveFilter` 通过 `getSnapshot()` 和 `subscribe(listener)` 提供顶层归档筛选。
会话列表需要回退到持久化偏好时，标签与列表共用一个 250 毫秒定时器。
最后一个订阅者退出后恢复每秒检查一次。
两个字段分别通知订阅者，服务随插件停用而撤回。
