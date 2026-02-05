# YewIndex

[English](./README.md) | [简体中文](./README.zh-cn.md)

🌲 **YewIndex** 是一个强大的 Visual Studio Code 扩展，帮助你集中浏览本地的 Git 仓库与 VS Code 工作区 (Workspace)。

告别在文件资源管理器中反复点击查找项目的日子。YewIndex 为你提供一个清晰的树状视图，展示所有扫描到的项目，让你只需一次点击即可快速切换上下文。

---

## ✨ 核心功能

### 🌳 Git 仓库浏览器 (Repo Explorer)
*   **递归扫描**：配置多个根目录（例如 `~/Projects`, `D:\Work`），YewIndex 会递归查找其中所有的 Git 仓库。
*   **智能识别**：自动识别 `.git` 目录和 `.git` 文件（支持 submodule 和 worktree）。
*   **树状视图**：以整洁的层级树状结构展示你的仓库。
*   **快捷操作**：
    *   在新窗口或当前窗口打开仓库。
    *   将仓库文件夹添加到当前工作区。
    *   在集成终端中打开。
    *   复制仓库路径。
*   **高度可配置**：支持排除特定文件夹（如 `node_modules`）并控制是否显示嵌套仓库。

### 🗂️ 工作区浏览器 (Workspace Explorer)
*   **工作区发现**：在配置的路径中扫描 `.code-workspace` 文件。
*   **富文本预览**：点击工作区即可查看 **只读预览**，无需直接打开。
    *   查看包含的文件夹列表。
    *   浏览工作区设置。
    *   检查推荐的扩展列表。
*   **一键切换**：立即打开工作区，或者将其中的项目添加到当前窗口。

### 🕒 最近访问 (Recent History)
*   **活动追踪**：自动记录你通过 YewIndex 访问过的仓库和工作区。
*   **快速访问**：在“最近访问”视图中快速跳回你最常用的项目。

---

## ⚙️ 扩展设置

YewIndex 高度可配置，以适应你的工作流。你可以通过 **文件 > 首选项 > 设置** 并搜索 `yewindex` 来访问这些设置。

### 仓库设置 (Repository Settings)
*   `yewindex.repo.roots`: 需要扫描 Git 仓库的根目录列表。
*   `yewindex.repo.exclude`: 扫描时排除目录的 Glob 模式（默认包含 `.git`, `node_modules`, `dist` 等）。
*   `yewindex.repo.showNested`: 是否显示嵌套的 Git 仓库（默认：`false`）。
*   `yewindex.repo.itemActivation`: 点击仓库项时的行为（`singleClick` 单击或 `doubleClick` 双击）。

### 工作区设置 (Workspace Settings)
*   `yewindex.workspace.roots`: 需要扫描 `.code-workspace` 文件的根目录列表。
*   `yewindex.workspace.exclude`: 需要排除的目录 Glob 模式。
*   `yewindex.workspace.itemActivation`: 点击工作区项时的行为（`preview` 预览、`open` 直接打开或 `previewOnly` 仅预览）。
*   `yewindex.workspace.preview.openIn`: 预览文档的打开位置（`active` 当前编辑器或 `beside` 侧边栏）。

### 通用设置 (General Settings)
*   `yewindex.open.targetWindow`: 打开仓库/工作区时的默认行为（`newWindow` 新窗口、`currentWindow` 当前窗口或 `auto` 自动）。
*   `yewindex.recent.maxItems`: “最近访问”历史记录中保留的最大项目数。

---

## 🚀 快速开始

1.  安装本扩展。
2.  点击 Activity Bar 中的 **YewIndex** 图标（树形图标）。
3.  在 **Repositories** 或 **Workspaces** 视图中点击 "Add Root..."，选择你的项目文件夹。
4.  等待扫描完成，享受井井有条的项目视图！

---

## ⌨️ 命令

打开命令面板 (`Ctrl+Shift+P` / `Cmd+Shift+P`) 并输入 `YewIndex` 可使用以下命令：

*   `YewIndex: Scan Repositories`: 强制重新扫描仓库根目录。
*   `YewIndex: Scan Workspaces`: 强制重新扫描工作区根目录。
*   `YewIndex: Refresh Views`: 刷新所有视图。
*   `YewIndex: Manage Repo Roots`: 管理仓库扫描根目录。
*   `YewIndex: Manage Workspace Roots`: 管理工作区扫描根目录。

---

## 📝 注意事项

*   这是一个 **浏览工具**，而不是项目管理工具或 Git 客户端。它专注于发现和打开项目。

---

**使用 YewIndex，享受更高效的工作流！**

---

## ⚠️ 声明

**本扩展处于早期开发阶段 (v0.x)。**

*   功能和 API 可能会发生变化。
*   尚未在所有环境中进行广泛测试。
*   性能优化仍在进行中；扫描极大的目录可能会比较耗时。
*   虽然我们致力于稳定性，但请注意使用风险！

