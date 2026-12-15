# 酒馆助手 (Tavern Helper / JS-Slash-Runner)

在 DSH 左侧导航栏 **代码评审** 下方新增 **酒馆助手** 入口，提供本地脚本导入、编辑、启用/禁用管理以及内置兼容沙箱运行环境。

## 主要功能

- **侧边栏集成**：位于 `sidebar.panellist`（`order: 25`，紧邻代码评审 `order: 20` 下方）。
- **脚本导入与管理**：支持导入 `.js` / `.ts` / `.mjs` / `.json` 脚本文件，或直接新建/粘贴脚本内容，数据持久化保存在本地。
- **内置运行沙箱**：提供基础 `TavernHelper`、`triggerSlash`、`getVariables` / `setVariables`、`toastr` 等兼容接口，支持一键测试运行并查看实时日志输出。
- **仓库地址配置**：默认关联 `https://github.com/N0VI028/JS-Slash-Runner.git`，支持自定义配置与一键复制/打开。
- **正文直采（不依赖模型调用工具）**：DSH Host 直接从真实的 `llm/stream` 文本块捕获助手最终正文并同步到双马尾运行日志，不再向模型注入 `twintail_delivery` 强制调用指令。`twintail_delivery` 仅保留兼容性注册；上游实际调用时仍可无损改写为普通正文。
- **生成状态与悬浮球**：Host 以 `ctx.agents.list()` 的实时状态（并用稳定 id 跟踪事件作为回退）计算 `generating`；取消、异常或消费者提前关闭流时会立即收尾，条目不会永久停在 `running`。Client 只在生成期间驱动双马尾原生旋转光环，结束后回到 `idle`。
- **总开关是真正卸载**：关闭“酒馆助手”总开关会停止 Host 轮询、通知 Host 关闭桥接，并调用双马尾公开的 `dispose()`，移除悬浮球、面板与注入样式；重新开启会再次加载已启用的脚本并恢复同步。
- **模型识别跟随 DSH 真实状态**：Host 优先读取最近活动的会话 Agent 的 `model.current()`，以 `AgentDefaultModel.currentSelection()` 和最近一次真实 `llm/stream` 请求为回退；通过 `llm.listModels(provider)` 把模型 id 映射为实时目录中的显示名与推理等级（例如 `deepseek-flash` → `DeepSeek-V4.1-Flash · High`）。Client 把这些信息写入 `SillyTavern.chatCompletionSettings` 供双马尾识别为非 Gemini 模型；旧 Host 下的界面兜底只接受可识别的模型名，不再把按钮前缀数字 `1214` 当成模型。
