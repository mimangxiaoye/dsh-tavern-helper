# 酒馆助手 (Tavern Helper / JS-Slash-Runner)

在 DSH 左侧导航栏 **代码评审** 下方新增 **酒馆助手** 入口，提供本地脚本导入、编辑、启用/禁用管理以及内置兼容沙箱运行环境。

## 主要功能

- **侧边栏集成**：位于 `sidebar.panellist`（`order: 25`，紧邻代码评审 `order: 20` 下方）。
- **脚本导入与管理**：支持导入 `.js` / `.ts` / `.mjs` / `.json` 脚本文件，或直接新建/粘贴脚本内容，数据持久化保存在本地。
- **内置运行沙箱**：提供基础 `TavernHelper`、`triggerSlash`、`getVariables` / `setVariables`、`toastr` 等兼容接口，支持一键测试运行并查看实时日志输出。
- **仓库地址配置**：默认关联 `https://github.com/N0VI028/JS-Slash-Runner.git`，支持自定义配置与一键复制/打开。
