# YewIndex

[English](./README.md) | [简体中文](./README.zh-cn.md)

[![Visual Studio Marketplace Version](https://img.shields.io/visual-studio-marketplace/v/yewfence.yewindex)](https://marketplace.visualstudio.com/items?itemName=yewfence.yewindex)

🌲 **YewIndex** 是一个 Visual Studio Code 扩展，帮助你集中浏览本地的 Git 仓库与 VS Code 工作区 (Workspace)。

告别在文件资源管理器中反复点击查找项目的日子。YewIndex 为你在 VSCode 内部提供一个清晰的树状视图，展示所有扫描到的项目，让你不需要离开 VSCode ，只需一次点击即可快速切换项目/工作区。

---

## ✨ 核心功能

### 🌳 Git 仓库浏览器 (Repo Explorer)
*   **递归扫描**：配置多个根目录（例如 `~/Projects`, `D:\Work`），YewIndex 会递归查找其中所有的 Git 仓库。
*   **智能识别**：自动识别 `.git` 目录和 `.git` 文件（支持 submodule 和 worktree）。
*   **树状视图**：以整洁的层级树状结构展示你的仓库，支持**展开状态记忆**。
*   **仓库预览**：支持快速预览仓库README，无需完全打开项目，减少上下文切换。
*   **快捷操作**：
    *   在新窗口或当前窗口打开仓库。
    *   将仓库文件夹添加到当前工作区。
    *   在集成终端中打开。
    *   复制仓库路径。
*   **排除目录**：支持排除特定的依赖/输出文件夹（如 `node_modules`）项目已经内置排除常见的依赖/输出文件夹，你也可以视情况自行调整配置。

### 🗂️ 工作区浏览器 (Workspace Explorer)
*   **工作区发现**：在配置的路径中扫描 `.code-workspace` 文件。
*   **富文本预览**：点击工作区即可查看 **只读预览**，无需直接打开。
    *   查看包含的文件夹列表。
    *   浏览工作区设置。
    *   检查推荐的扩展列表。
*   **一键打开**：点击立即打开工作区

### 🔍 快速搜索 (Quick Search)
*   **全局搜索**：按下 `Ctrl+Alt+P` (`Cmd+Alt+P`) 即可快速搜索并打开任意仓库或工作区。

### 🕒 最近访问 (Recent History)
*   **活动追踪**：自动记录你通过 YewIndex 访问过的仓库和工作区。
*   **快速访问**：在“最近访问”视图中快速跳回你最常用的项目。
---

## 🚀 快速开始

1.  从 [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=yewfence.yewindex) 安装本扩展。
2.  点击左侧 Activity Bar 中的 **YewIndex** 图标。
3.  在 **Repositories** 与 **Workspaces** 视图中根据引导配置你的项目文件夹。
4.  等待扫描完成，享受内置在 VSCode 井井有条的项目视图！

---

## ⚙️ 扩展设置

YewIndex 高度可配置，以适应你的工作流。你可以通过 **文件 > 首选项 > 设置** 并搜索 `YewIndex` 来访问这些设置。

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
*   `yewindex.refresh.mode`: 自动刷新视图的策略（`onOpen` 启动时、`onFocus` 聚焦时、`interval` 定时、`manual` 手动）。
*   `yewindex.view.rememberExpandState`: 是否在启动时恢复树节点的展开状态（默认：`true`）。

## ⌨️ 命令

打开命令面板 (`Ctrl+Shift+P` / `Cmd+Shift+P`) 并输入 `YewIndex` 可使用以下命令：

*   `YewIndex: Search`: 快速搜索仓库和工作区 (`Ctrl+Alt+P`)。
*   `YewIndex: Scan Repositories`: 强制重新扫描仓库根目录。
*   `YewIndex: Scan Workspaces`: 强制重新扫描工作区根目录。
*   `YewIndex: Refresh Views`: 刷新所有视图。
*   `YewIndex: Manage Repo Roots`: 管理仓库扫描根目录。
*   `YewIndex: Manage Workspace Roots`: 管理工作区扫描根目录。

> YewIndex 目前没有任何编辑功能的开发计划，而是聚焦于浏览功能，我认为在 VSCode 中打开工作区后直接使用原生的编辑功能会是更好的选择，我就不重复造轮子了

## 🛠️ 自行构建

前置要求：
*   [Node.js](https://nodejs.org/) (建议 v18+)
*   [pnpm](https://pnpm.io/)

1.  克隆仓库：
    ```bash
    git clone https://github.com/YewFence/YewIndex.git
    cd YewIndex
    ```
2.  安装依赖：
    ```bash
    pnpm install
    ```
3.  编译扩展：
    ```bash
    pnpm run compile
    ```
4.  打包为 VSIX 文件：
    ```bash
    pnpm run package
    ```
    运行完成后会在根目录生成 `.vsix` 文件，你可以在 VSCode 中通过 "Install from VSIX..." 进行安装。

## License
MIT