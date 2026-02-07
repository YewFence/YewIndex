# YewIndex — 开发路径规划（Roadmap）

> 目标：把 "我这台机器上有哪些项目 / workspace" 这件事，从文件管理器地狱里解放出来。
> 原则：安静、不打断、耐久、外部视角、个人优先。

---

## 0. 项目边界（先把坑堵住）

### v0.x 明确不做

- 不做 Git 客户端功能：不展示 commit/diff/branch，不做状态面板。
- 不做 repo 内文件浏览：交给 VSCode 原生 Explorer。
- 不强制用户的 workspace 放置路径和命名习惯。

### 关键约束（实现选型）

- TypeScript + VSCode Extension Host（Node.js）。
- unbundled 构建（别把链路搞复杂）。
- UI 以 TreeView + 虚拟文档预览为主（尽量不引 Webview）。
- 依赖克制：能不用就不用。

---

## 1. 里程碑总览（从能用到好用）

建议按下面的顺序推进：先打通最短路径（扫描 -> 展示 -> 打开），再补体验与可配置。

### Milestone A：Repo Explorer 最小可用（v0.1）

目标体验：我指定几个根目录，它能把里面的 Git 仓库扫描出来，并在树上点开。

- 扫描根目录（支持多个）
- 忽略常见的依赖目录(.venv/node_modules/.git目录本身等)
- 识别 Git 仓库
  - `.git/` 目录
  - `.git` 文件（worktree / submodule 场景）
- TreeView 展示（树状结构）
- 交互
  - 单击：在新窗口打开文件夹
  - 命令：手动刷新/重新扫描

验收标准（DoD）：

- 在 2-3 个常用根目录上能稳定扫描出仓库
- 识别 `.git` 文件形式的仓库不翻车
- TreeView 不空白、不卡死，操作后无异常弹窗

### Milestone B：Workspace Explorer 最小可用（v0.2）

目标体验：我能看到所有 `*.code-workspace`，点一下就能知道它包含哪些项目，并能直接打开。

- 扫描多个指定目录中的 `*.code-workspace`
- Workspace 列表/树展示
- 预览（虚拟文档）
  - 人类友好：folders / settings / extensions 三块
  - 显示每个 folder 的解析路径（相对/绝对都要说清楚）
- 操作
  - 一键打开 workspace

验收标准（DoD）：

- 预览内容可读，不是生硬 JSON 一坨
- 打开 workspace 行为稳定（符合 VSCode 预期）

### Milestone C：统一总控台体验（v0.3）

目标体验：我不离开 YewIndex 视图，就能完成 "找项目/找 workspace/打开/拼 workspace"。
在左侧主侧栏新增图标，自己占据一个完整的侧栏窗口

- 左侧视图分区
  - 上：Repo Tree
  - 下：Workspace 列表/树
- 命令面板集成（可用、好记、够直观）
  - `YewIndex: Scan Repositories`
  - `YewIndex: Refresh Views`
  - `YewIndex: Open Workspace`
  - `YewIndex: Add Repo to Workspace`
- Repo -> Workspace 的最短路径
  - Repo 点击/右键：添加到当前 workspace（如果当前就是 workspace 窗口）

验收标准（DoD）：

- Repo 与 Workspace 两条线都能独立闭环
- 从 "看到" 到 "打开" 的点击数明显少于资源管理器方式

### Milestone D：可配置与耐用性（v0.4）

目标体验：能适配每个人的机器目录习惯，而且不会越用越慢。

- 配置项落地
  - 扫描根目录（多值）
  - workspace 扫描目录（多值）
  - 排除目录规则（如 `node_modules`, `.venv`, `dist`）
  - 是否显示嵌套仓库
- 性能与稳定性
  - 扫描节流/取消（避免长时间卡死）
  - 增量刷新（能做就做，做不了也要保证全量扫描不难受）
  - 错误处理：静默记录 + 轻提示，不要狂弹窗

验收标准（DoD）：

- 扫描大型目录时 UI 不冻结
- 排除规则真的生效（并且不误伤）

---

## 2. 功能拆解（按模块列清楚要干啥）

### 2.1 Repo Explorer（Git 仓库浏览）

核心任务：

- 目录递归扫描器
  - 输入：根目录列表 + 排除规则 + 是否允许嵌套
  - 输出：仓库节点树（包含路径、显示名、子节点）
- Git 仓库识别器
  - `.git` 目录
  - `.git` 文件：解析其内容，拿到真实 gitdir（worktree/submodule）
- TreeDataProvider
  - 节点缓存策略（避免频繁重建导致闪烁）
- 命令
  - 刷新/重新扫描
  - 打开 repo（新窗口）
  - 右键：在终端打开 / 复制路径（后续补）

关键风险点：

- Windows 路径与大小写/分隔符处理要稳
- worktree `.git` 文件解析要容错（不要一行不对就全崩）

### 2.2 Workspace Explorer（workspace 管理与预览）

核心任务：

- workspace 文件扫描器（按目录 glob `*.code-workspace`）
- workspace 解析器
  - JSON 读取容错：坏文件不要炸全局
  - folders 路径解析：相对路径需要基于 workspace 文件所在目录
- 虚拟文档预览
  - 使用 `TextDocumentContentProvider` 或等价方案
  - 结构化输出（标题 + 列表），让人一眼看懂
- 命令
  - 打开 workspace
  - （可选）把 workspace folders 合并进当前窗口

关键风险点：

- 用户的 workspace JSON 可能带注释/尾逗号（如果 VSCode 允许读取但 JSON.parse 不行，需要确认）
- 路径解析要跟 VSCode 行为一致，否则预览和实际打开会对不上

### 2.3 总控台体验（把流程串起来）

核心任务：

- 视图布局与信息密度
  - 默认看起来干净：少 icon、少噪音
- 统一刷新策略
  - 一个 `Refresh Views` 同时刷新两个模块
- Repo <-> Workspace 的连接点
  - "Add Repo to Workspace" 行为定义清楚：
    - 当前窗口不是 workspace：提示/引导（但要克制）
    - 当前窗口是 workspace：直接追加 folder

---

## 3. 工程质量门槛（不卷，但要稳）

- 错误处理：任何扫描/解析错误都不能让扩展失效
- 日志：用 OutputChannel 记录关键流程（扫描开始/结束/耗时/错误摘要）
- 性能：大目录扫描必须可中断或可节流
- 配置变更：用户改配置后，刷新能立即生效

---

## 4. 版本建议（命名只是建议，重点是节奏）

- v0.1：Repo Explorer 闭环（扫描 + TreeView + 打开）
- v0.2：Workspace Explorer 闭环（扫描 + 预览 + 打开）
- v0.3：统一总控台（视图整合 + 命令齐全 + Add Repo to Workspace）
- v0.4：配置与耐用（排除规则、嵌套控制、性能、容错增强）

---

## 5. 小小的 "体验加分项"（不影响主线，按空档插）

- 最近打开的 repo/workspace（仅本地存储，别上云）
- Repo / Workspace 搜索过滤（QuickPick）
- Repo metadata（语言/大小/最近修改）先别做全，做一个 "最近修改" 就很香
