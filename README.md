# YewIndex

[English](./README.md) | [简体中文](./README.zh-cn.md)

🌲 **YewIndex** is a powerful extension for Visual Studio Code that helps you centralize and browse your local Git repositories and VS Code Workspaces.

Stop digging through your file explorer. YewIndex gives you a clear, tree-based view of all your projects across multiple directories, letting you switch contexts with a single click.

---

## ✨ Features

### 🌳 Git Repository Explorer
*   **Recursive Scanning**: Configure multiple root directories (e.g., `~/Projects`, `D:\Work`) and YewIndex will recursively find all Git repositories within them.
*   **Smart Recognition**: Automatically detects `.git` folders and `.git` files (submodules/worktrees).
*   **Tree View**: Displays your repositories in a clean, hierarchical tree structure.
*   **Quick Actions**:
    *   Open repository in a new window or current window.
    *   Add repository folder to the current workspace.
    *   Open in integrated terminal.
    *   Copy repository path.
*   **Customizable**: Exclude folders (like `node_modules`) and control nested repository visibility.

### 🗂️ Workspace Explorer
*   **Workspace Discovery**: Scans your configured paths for `.code-workspace` files.
*   **Rich Preview**: Click on a workspace to see a **read-only preview** of its contents before opening.
    *   See included folders.
    *   Review workspace settings.
    *   Check recommended extensions.
*   **One-Click Switch**: Open workspaces instantly, or add their projects to your current window.

### 🕒 Recent History
*   **Track Activity**: Automatically remembers the repositories and workspaces you've accessed through YewIndex.
*   **Quick Access**: Jump back to your most frequently used projects from the "Recent" view.

---

## ⚙️ Extension Settings

YewIndex is highly configurable to match your workflow. You can access these settings via **File > Preferences > Settings** and searching for `yewindex`.

### Repository Settings
*   `yewindex.repo.roots`: List of root directories to scan for Git repositories.
*   `yewindex.repo.exclude`: Glob patterns for directories to exclude during scanning (default: `.git`, `node_modules`, `dist`, etc.).
*   `yewindex.repo.showNested`: Whether to display nested Git repositories (default: `false`).
*   `yewindex.repo.itemActivation`: Action on clicking a repo item (`singleClick` or `doubleClick`).

### Workspace Settings
*   `yewindex.workspace.roots`: List of root directories to scan for `.code-workspace` files.
*   `yewindex.workspace.exclude`: Glob patterns for directories to exclude.
*   `yewindex.workspace.itemActivation`: Action on clicking a workspace item (`preview`, `open`, or `previewOnly`).
*   `yewindex.workspace.preview.openIn`: Where to open the preview document (`active` editor or `beside`).

### General Settings
*   `yewindex.open.targetWindow`: Default behavior when opening a repo/workspace (`newWindow`, `currentWindow`, or `auto`).
*   `yewindex.recent.maxItems`: Maximum number of items to keep in the Recent history.

---

## 🚀 Getting Started

1.  Install the extension.
2.  Click the **YewIndex** icon in the Activity Bar (tree icon).
3.  Click "Add Root..." in the **Repositories** or **Workspaces** view to select your project folders.
4.  Wait for the scan to complete, and enjoy your organized project view!

---

## ⌨️ Commands

Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and type `YewIndex` to access:

*   `YewIndex: Scan Repositories`: Force a re-scan of your repository roots.
*   `YewIndex: Scan Workspaces`: Force a re-scan of your workspace roots.
*   `YewIndex: Refresh Views`: Refresh all views.
*   `YewIndex: Manage Repo Roots`: specific command to manage repository roots.
*   `YewIndex: Manage Workspace Roots`: specific command to manage workspace roots.

---

## 📝 Notes

*   This extension is designed to be a **navigation tool**, not a management tool or Git client. It focuses on finding and opening projects.

---

**Enjoy a more organized workflow with YewIndex!**

---

## ⚠️ Declaration

**This extension is in early development (v0.x).** 

*   Features and APIs are subject to change.
*   It has not been extensively tested across all environments.
*   Performance optimizations are ongoing; large directories may impact scan times.
*   Use at your own risk, though we aim for stability!

