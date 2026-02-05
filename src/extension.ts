import * as vscode from 'vscode';
import * as path from 'path';

import { RepoTreeDataProvider } from './repoExplorer/repoTreeDataProvider';
import { scanRepositories, type ScannedRepo } from './repoExplorer/repoScanner';
import { getRepoItemActivation, getRepoScanConfig } from './repoExplorer/settings';
import {
	getWorkspaceItemActivation,
	getWorkspacePreviewOpenIn,
	getWorkspaceScanConfig,
} from './workspaceExplorer/settings';
import { scanWorkspaces, type ScannedWorkspace } from './workspaceExplorer/workspaceScanner';
import { WorkspaceTreeDataProvider } from './workspaceExplorer/workspaceTreeDataProvider';
import {
	RecentTreeDataProvider,
	type RecentEntry,
	type RecentKind,
} from './recentExplorer/recentTreeDataProvider';
import {
	toWorkspacePreviewUri,
	WorkspacePreviewProvider,
	WORKSPACE_PREVIEW_SCHEME,
} from './workspaceExplorer/workspacePreviewProvider';
import { initializePathConfig } from './pathConfig';

export async function activate(context: vscode.ExtensionContext) {
	const output = vscode.window.createOutputChannel('YewIndex');
	context.subscriptions.push(output);

	const REPO_CACHE_KEY = 'yewindex.cache.repos.v1';
	const WORKSPACE_CACHE_KEY = 'yewindex.cache.workspaces.v1';
	const RECENT_CACHE_KEY = 'yewindex.recents.v1';
	const CACHE_VERSION = 1;

	function asObject(value: unknown): Record<string, unknown> | undefined {
		if (!value || typeof value !== 'object' || Array.isArray(value)) {
			return undefined;
		}
		return value as Record<string, unknown>;
	}

	function asString(value: unknown): string | undefined {
		return typeof value === 'string' ? value : undefined;
	}

	function asNumber(value: unknown): number | undefined {
		return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
	}

	function asRecentKind(value: unknown): RecentKind | undefined {
		return value === 'repo' || value === 'workspace' ? value : undefined;
	}

	type OpenTargetWindow = 'auto' | 'newWindow' | 'currentWindow';

	function asOpenTargetWindow(value: unknown): OpenTargetWindow | undefined {
		return value === 'auto' || value === 'newWindow' || value === 'currentWindow' ? value : undefined;
	}

	function getOpenTargetWindow(): OpenTargetWindow {
		const cfg = vscode.workspace.getConfiguration('yewindex');
		const raw = cfg.get<unknown>('open.targetWindow');
		// Default preserves previous behavior: always open in a new window.
		return asOpenTargetWindow(raw) ?? 'newWindow';
	}

	function openFolderOptionsForTarget(target: OpenTargetWindow): { forceNewWindow?: boolean; forceReuseWindow?: boolean } | undefined {
		if (target === 'newWindow') {
			return { forceNewWindow: true };
		}
		if (target === 'currentWindow') {
			return { forceReuseWindow: true };
		}
		return undefined;
	}

	async function openFsPath(kind: RecentKind, fsPath: string, target: OpenTargetWindow): Promise<void> {
		if (!fsPath) {
			return;
		}
		await recordRecent(kind, fsPath);
		const uri = vscode.Uri.file(fsPath);
		const opts = openFolderOptionsForTarget(target);
		if (opts) {
			await vscode.commands.executeCommand('vscode.openFolder', uri, opts);
			return;
		}
		await vscode.commands.executeCommand('vscode.openFolder', uri);
	}

	function inferKindForOpen(arg: unknown, fsPath: string): RecentKind {
		const obj = asObject(arg);
		const byRecentKind = asRecentKind(obj?.recentKind);
		if (byRecentKind) {
			return byRecentKind;
		}
		const byKind = asRecentKind(obj?.kind);
		if (byKind) {
			return byKind;
		}
		if (fsPath.toLowerCase().endsWith('.code-workspace')) {
			return 'workspace';
		}
		return 'repo';
	}

	function sanitizeRecentArray(value: unknown): RecentEntry[] {
		if (!Array.isArray(value)) {
			return [];
		}
		const out: RecentEntry[] = [];
		for (const item of value) {
			const obj = asObject(item);
			if (!obj) {
				continue;
			}
			const kind = asRecentKind(obj.kind);
			const fsPath = asString(obj.fsPath);
			const displayName = asString(obj.displayName);
			const lastOpenedAt = asNumber(obj.lastOpenedAt);
			if (!kind || !fsPath || !displayName || !lastOpenedAt) {
				continue;
			}
			out.push({ kind, fsPath, displayName, lastOpenedAt });
		}
		return out;
	}

	function repoConfigSignature(config: { roots: string[]; showNested: boolean; excludeDirNamesLower: Set<string> }): string {
		const roots = [...config.roots].map((r) => r.trim()).filter((r) => r.length > 0).sort();
		const exclude = Array.from(config.excludeDirNamesLower).sort();
		return JSON.stringify({ roots, showNested: config.showNested, exclude });
	}

	function workspaceConfigSignature(config: { roots: string[]; excludeDirNamesLower: Set<string> }): string {
		const roots = [...config.roots].map((r) => r.trim()).filter((r) => r.length > 0).sort();
		const exclude = Array.from(config.excludeDirNamesLower).sort();
		return JSON.stringify({ roots, exclude });
	}

	function sanitizeRepoArray(value: unknown): ScannedRepo[] {
		if (!Array.isArray(value)) {
			return [];
		}
		const out: ScannedRepo[] = [];
		for (const item of value) {
			const obj = asObject(item);
			if (!obj) {
				continue;
			}
			const repoRoot = asString(obj.repoRoot);
			const scanRoot = asString(obj.scanRoot);
			const displayName = asString(obj.displayName);
			if (!repoRoot || !scanRoot || !displayName) {
				continue;
			}
			const gitDir = asString(obj.gitDir);
			out.push({ repoRoot, scanRoot, displayName, gitDir });
		}
		return out;
	}

	function sanitizeWorkspaceArray(value: unknown): ScannedWorkspace[] {
		if (!Array.isArray(value)) {
			return [];
		}
		const out: ScannedWorkspace[] = [];
		for (const item of value) {
			const obj = asObject(item);
			if (!obj) {
				continue;
			}
			const workspaceFile = asString(obj.workspaceFile);
			const scanRoot = asString(obj.scanRoot);
			const displayName = asString(obj.displayName);
			if (!workspaceFile || !scanRoot || !displayName) {
				continue;
			}
			out.push({ workspaceFile, scanRoot, displayName });
		}
		return out;
	}

	function loadCachedRepos(signature: string): ScannedRepo[] | undefined {
		const raw = context.globalState.get<unknown>(REPO_CACHE_KEY);
		const obj = asObject(raw);
		if (!obj) {
			return undefined;
		}
		if (asNumber(obj.version) !== CACHE_VERSION) {
			return undefined;
		}
		if (asString(obj.signature) !== signature) {
			return undefined;
		}
		const data = asObject(obj.data);
		if (!data) {
			return undefined;
		}
		return sanitizeRepoArray(data.repos);
	}

	async function saveCachedRepos(signature: string, repos: ScannedRepo[]): Promise<void> {
		await context.globalState.update(REPO_CACHE_KEY, {
			version: CACHE_VERSION,
			signature,
			updatedAt: Date.now(),
			data: { repos },
		});
	}

	function loadCachedWorkspaces(signature: string): ScannedWorkspace[] | undefined {
		const raw = context.globalState.get<unknown>(WORKSPACE_CACHE_KEY);
		const obj = asObject(raw);
		if (!obj) {
			return undefined;
		}
		if (asNumber(obj.version) !== CACHE_VERSION) {
			return undefined;
		}
		if (asString(obj.signature) !== signature) {
			return undefined;
		}
		const data = asObject(obj.data);
		if (!data) {
			return undefined;
		}
		return sanitizeWorkspaceArray(data.workspaces);
	}

	async function saveCachedWorkspaces(signature: string, workspaces: ScannedWorkspace[]): Promise<void> {
		await context.globalState.update(WORKSPACE_CACHE_KEY, {
			version: CACHE_VERSION,
			signature,
			updatedAt: Date.now(),
			data: { workspaces },
		});
	}

	function extractFsPath(arg: unknown): string {
		if (typeof arg === 'string') {
			return arg;
		}
		if (arg && typeof arg === 'object' && 'fsPath' in arg) {
			return String((arg as { fsPath?: unknown }).fsPath ?? '');
		}
		return '';
	}

	function normalizeFsPath(p: string): string {
		const resolved = path.resolve(p);
		return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
	}

	function getRecentMaxItems(): number {
		const cfg = vscode.workspace.getConfiguration('yewindex');
		const raw = cfg.get<unknown>('recent.maxItems');
		if (typeof raw === 'number' && Number.isFinite(raw)) {
			const n = Math.floor(raw);
			if (n >= 1 && n <= 200) {
				return n;
			}
		}
		return 30;
	}

	function loadRecents(): RecentEntry[] {
		const raw = context.globalState.get<unknown>(RECENT_CACHE_KEY);
		const obj = asObject(raw);
		if (!obj) {
			return [];
		}
		if (asNumber(obj.version) !== CACHE_VERSION) {
			return [];
		}
		const data = asObject(obj.data);
		if (!data) {
			return [];
		}
		const entries = sanitizeRecentArray(data.entries);
		entries.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
		return entries;
	}

	async function saveRecents(entries: RecentEntry[]): Promise<void> {
		await context.globalState.update(RECENT_CACHE_KEY, {
			version: CACHE_VERSION,
			updatedAt: Date.now(),
			data: { entries },
		});
	}

	function toDisplayName(kind: RecentKind, fsPath: string): string {
		const base = path.basename(fsPath);
		if (kind === 'workspace') {
			if (base.toLowerCase().endsWith('.code-workspace')) {
				return base.slice(0, -'.code-workspace'.length) || base;
			}
			return base || fsPath;
		}
		return base || fsPath;
	}

	async function recordRecent(kind: RecentKind, fsPath: string): Promise<void> {
		if (!fsPath) {
			return;
		}
		const now = Date.now();
		const norm = normalizeFsPath(fsPath);
		const maxItems = getRecentMaxItems();
		const current = recentTree.getEntries();
		const kept = current.filter((e) => normalizeFsPath(e.fsPath) !== norm);
		const next: RecentEntry[] = [
			{
				kind,
				fsPath,
				displayName: toDisplayName(kind, fsPath),
				lastOpenedAt: now,
			},
			...kept,
		].slice(0, maxItems);
		recentTree.setEntries(next);
		recentTreeView.message = next.length === 0 ? vscode.l10n.t('No recent entries yet.') : undefined;
		recentTree.refresh();
		await saveRecents(next);
	}

	async function toTerminalCwd(p: string): Promise<string> {
		try {
			const stat = await vscode.workspace.fs.stat(vscode.Uri.file(p));
			if (stat.type === vscode.FileType.File) {
				return path.dirname(p);
			}
			return p;
		} catch {
			return p;
		}
	}

	// 定义 hasRoots context 同步函数（需要在 TreeView 创建之前调用）
	async function syncRepoHasRootsContext(): Promise<void> {
		const config = getRepoScanConfig();
		await vscode.commands.executeCommand('setContext', 'yewindex.repo.hasRoots', config.roots.length > 0);
	}

	async function syncWorkspaceHasRootsContext(): Promise<void> {
		const config = getWorkspaceScanConfig();
		await vscode.commands.executeCommand('setContext', 'yewindex.workspace.hasRoots', config.roots.length > 0);
	}

	// 在创建 TreeView 之前等待所有 context 设置完成，避免 viewsWelcome 闪烁
	await Promise.all([
		syncRepoHasRootsContext(),
		syncWorkspaceHasRootsContext(),
		// 设置 isRefreshing = true，显示"正在扫描"提示
		vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingRepos', true),
		vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingWorkspaces', true),
		// 标记初始化完成，让 viewsWelcome 开始显示
		vscode.commands.executeCommand('setContext', 'yewindex.initialized', true),
	]);

	const repoTree = new RepoTreeDataProvider();
	const repoTreeView = vscode.window.createTreeView('yewindex.repoExplorer', {
		treeDataProvider: repoTree,
	});
	context.subscriptions.push(repoTreeView);

	const workspaceTree = new WorkspaceTreeDataProvider();
	const workspaceTreeView = vscode.window.createTreeView('yewindex.workspaceExplorer', {
		treeDataProvider: workspaceTree,
	});
	context.subscriptions.push(workspaceTreeView);

	const recentTree = new RecentTreeDataProvider();
	const recentTreeView = vscode.window.createTreeView('yewindex.recentExplorer', {
		treeDataProvider: recentTree,
	});
	context.subscriptions.push(recentTreeView);

	// 初始化路径配置模块
	initializePathConfig(context);

	// isEmpty 初始为 false，扫描完成后会根据结果更新
	void vscode.commands.executeCommand('setContext', 'yewindex.repo.isEmpty', false);
	void vscode.commands.executeCommand('setContext', 'yewindex.workspace.isEmpty', false);

	function syncOpenTargetWindowContext(): void {
		void vscode.commands.executeCommand('setContext', 'yewindex.openTargetWindow', getOpenTargetWindow());
	}

	syncOpenTargetWindowContext();
	context.subscriptions.push(
		vscode.workspace.onDidChangeConfiguration((e) => {
			if (e.affectsConfiguration('yewindex.open.targetWindow')) {
				syncOpenTargetWindowContext();
			}
			if (e.affectsConfiguration('yewindex.repo.roots')) {
				void syncRepoHasRootsContext();
			}
			if (e.affectsConfiguration('yewindex.workspace.roots')) {
				void syncWorkspaceHasRootsContext();
			}
		}),
	);

	const workspacePreviewProvider = new WorkspacePreviewProvider();
	context.subscriptions.push(
		vscode.workspace.registerTextDocumentContentProvider(
			WORKSPACE_PREVIEW_SCHEME,
			workspacePreviewProvider,
		),
	);

	const openRepository = vscode.commands.registerCommand(
		'yewindex.openRepository',
		async (repoArg: unknown) => {
			let repoPath = extractFsPath(repoArg);
			if (!repoPath) {
				const repos = repoTree.getRepos();
				if (repos.length === 0) {
					const scanReposLabel = vscode.l10n.t('Scan Repositories');
					const action = await vscode.window.showInformationMessage(
						vscode.l10n.t('No repositories loaded. Run "YewIndex: Scan Repositories" first.'),
						scanReposLabel,
					);
					if (action === scanReposLabel) {
						await vscode.commands.executeCommand('yewindex.scanRepositories');
					}
					return;
				}

				const picked = await vscode.window.showQuickPick(
					repos.map((r) => ({
						label: r.displayName,
						description: r.repoRoot,
						repoRoot: r.repoRoot,
					})),
					{
						placeHolder: vscode.l10n.t('Open repository...'),
						matchOnDescription: true,
					},
				);
				repoPath = picked?.repoRoot ?? '';
			}

			if (!repoPath) {
				return;
			}

			await openFsPath('repo', repoPath, getOpenTargetWindow());
		},
	);

	let lastTreeActivationClick:
		| {
			key: string;
			at: number;
		}
		| undefined;

	function getDoubleClickMs(): number {
		const cfg = vscode.workspace.getConfiguration('yewindex');
		const raw = cfg.get<unknown>('interaction.doubleClickMs');
		if (typeof raw === 'number' && Number.isFinite(raw)) {
			const ms = Math.floor(raw);
			if (ms >= 150 && ms <= 1000) {
				return ms;
			}
		}
		return 450;
	}

	function isDoubleClick(key: string): boolean {
		const now = Date.now();
		const ms = getDoubleClickMs();
		if (lastTreeActivationClick && lastTreeActivationClick.key === key) {
			if (now - lastTreeActivationClick.at <= ms) {
				lastTreeActivationClick = undefined;
				return true;
			}
		}
		lastTreeActivationClick = { key, at: now };
		return false;
	}

	const activateRepositoryItem = vscode.commands.registerCommand(
		'yewindex.activateRepositoryItem',
		async (repoArg: unknown) => {
			const repoPath = extractFsPath(repoArg);
			if (!repoPath) {
				await vscode.commands.executeCommand('yewindex.openRepository');
				return;
			}

			const activation = getRepoItemActivation();
			if (activation === 'doubleClick') {
				const key = `repo:${normalizeFsPath(repoPath)}`;
				if (!isDoubleClick(key)) {
					return;
				}
			}

			await vscode.commands.executeCommand('yewindex.openRepository', repoPath);
		},
	);

	const openWorkspace = vscode.commands.registerCommand(
		'yewindex.openWorkspace',
		async (workspaceArg: unknown) => {
			let workspaceFilePath = extractFsPath(workspaceArg);
			if (!workspaceFilePath) {
				const workspaces = workspaceTree.getWorkspaces();
				if (workspaces.length === 0) {
					const scanWorkspacesLabel = vscode.l10n.t('Scan Workspaces');
					const action = await vscode.window.showInformationMessage(
						vscode.l10n.t('No workspaces loaded. Run "YewIndex: Scan Workspaces" first.'),
						scanWorkspacesLabel,
					);
					if (action === scanWorkspacesLabel) {
						await vscode.commands.executeCommand('yewindex.scanWorkspaces');
					}
					return;
				}

				const picked = await vscode.window.showQuickPick(
					workspaces.map((w) => ({
						label: w.displayName,
						description: w.workspaceFile,
						workspaceFile: w.workspaceFile,
					})),
					{
						placeHolder: vscode.l10n.t('Open workspace...'),
						matchOnDescription: true,
					},
				);
				workspaceFilePath = picked?.workspaceFile ?? '';
			}

			if (!workspaceFilePath) {
				return;
			}

			await openFsPath('workspace', workspaceFilePath, getOpenTargetWindow());
		},
	);

	const openRecent = vscode.commands.registerCommand(
		'yewindex.openRecent',
		async (arg: unknown) => {
			const obj = asObject(arg);
			const kind = asRecentKind(obj?.kind);
			const fsPath = asString(obj?.fsPath);
			if (!kind || !fsPath) {
				return;
			}
			const uri = vscode.Uri.file(fsPath);
			try {
				await vscode.workspace.fs.stat(uri);
			} catch {
				const removeLabel = vscode.l10n.t('Remove from Recents');
				const action = await vscode.window.showWarningMessage(
					vscode.l10n.t('Recent item no longer exists on disk.'),
					removeLabel,
				);
				if (action === removeLabel) {
					await vscode.commands.executeCommand('yewindex.removeRecent', { kind, fsPath });
				}
				return;
			}

			await openFsPath(kind, fsPath, getOpenTargetWindow());
		},
	);

	const openInNewWindow = vscode.commands.registerCommand(
		'yewindex.openInNewWindow',
		async (arg: unknown) => {
			const fsPath = extractFsPath(arg);
			if (!fsPath) {
				return;
			}
			const kind = inferKindForOpen(arg, fsPath);
			await openFsPath(kind, fsPath, 'newWindow');
		},
	);

	const openInCurrentWindow = vscode.commands.registerCommand(
		'yewindex.openInCurrentWindow',
		async (arg: unknown) => {
			const fsPath = extractFsPath(arg);
			if (!fsPath) {
				return;
			}
			const kind = inferKindForOpen(arg, fsPath);
			await openFsPath(kind, fsPath, 'currentWindow');
		},
	);

	const removeRecent = vscode.commands.registerCommand(
		'yewindex.removeRecent',
		async (arg: unknown) => {
			const obj = asObject(arg);
			const fsPath = asString(obj?.fsPath);
			if (!fsPath) {
				return;
			}
			const norm = normalizeFsPath(fsPath);
			const next = recentTree.getEntries().filter((e) => normalizeFsPath(e.fsPath) !== norm);
			recentTree.setEntries(next);
			recentTreeView.message = next.length === 0 ? vscode.l10n.t('No recent entries yet.') : undefined;
			recentTree.refresh();
			await saveRecents(next);
		},
	);

	const clearRecents = vscode.commands.registerCommand('yewindex.clearRecents', async () => {
		recentTree.setEntries([]);
		recentTreeView.message = vscode.l10n.t('No recent entries yet.');
		recentTree.refresh();
		await saveRecents([]);
	});

	let didWarnPreviewDisabled = false;

	function warnIfPreviewDisabled(): void {
		if (didWarnPreviewDisabled) {
			return;
		}
		const enabled =
			vscode.workspace.getConfiguration('workbench.editor').get<boolean>('enablePreview', true) ??
			true;
		if (enabled) {
			return;
		}
		didWarnPreviewDisabled = true;
		output.appendLine(
			'[workspace-preview] workbench.editor.enablePreview is disabled; VS Code will not reuse/auto-close preview tabs even when we open with preview: true.',
		);
		output.appendLine(
			"[workspace-preview] Tip: Enable it in Settings (Workbench > Editor: Enable Preview) to get 'preview tab' behavior.",
		);
	}

	const previewWorkspace = vscode.commands.registerCommand(
		'yewindex.previewWorkspace',
		async (workspaceFilePath: string) => {
			if (!workspaceFilePath || typeof workspaceFilePath !== 'string') {
				return;
			}

			warnIfPreviewDisabled();

			const previewUri = toWorkspacePreviewUri(workspaceFilePath);
			const doc = await vscode.workspace.openTextDocument(previewUri);
			const mdDoc = await vscode.languages.setTextDocumentLanguage(doc, 'markdown');

			const openIn = getWorkspacePreviewOpenIn();
			const viewColumn =
				openIn === 'beside' ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active;

			await vscode.window.showTextDocument(mdDoc, {
				preview: true,
				viewColumn,
				preserveFocus: true,
			});
		},
	);

	const activateWorkspaceItem = vscode.commands.registerCommand(
		'yewindex.activateWorkspaceItem',
		async (workspaceArg: unknown) => {
			const workspaceFilePath = extractFsPath(workspaceArg);
			if (!workspaceFilePath) {
				await vscode.commands.executeCommand('yewindex.openWorkspace');
				return;
			}

			const activation = getWorkspaceItemActivation();
			if (activation === 'open') {
				await vscode.commands.executeCommand('yewindex.openWorkspace', workspaceFilePath);
				return;
			}

			const key = `workspace:${normalizeFsPath(workspaceFilePath)}`;
			const doubleClick = isDoubleClick(key);
			if (activation === 'previewOnly') {
				await vscode.commands.executeCommand('yewindex.previewWorkspace', workspaceFilePath);
				return;
			}

			if (doubleClick) {
				await vscode.commands.executeCommand('yewindex.openWorkspace', workspaceFilePath);
				return;
			}
			await vscode.commands.executeCommand('yewindex.previewWorkspace', workspaceFilePath);
		},
	);

	const refreshViews = vscode.commands.registerCommand('yewindex.refreshViews', async () => {
		await runScan('manual');
		await runWorkspaceScan('manual');
	});

	const addRepoToWorkspace = vscode.commands.registerCommand(
		'yewindex.addRepoToWorkspace',
		async (repoArg: unknown) => {
			let repoPath = extractFsPath(repoArg);
			if (!repoPath) {
				const repos = repoTree.getRepos();
				if (repos.length === 0) {
					const scanReposLabel = vscode.l10n.t('Scan Repositories');
					const action = await vscode.window.showInformationMessage(
						vscode.l10n.t('No repositories loaded. Run "YewIndex: Scan Repositories" first.'),
						scanReposLabel,
					);
					if (action === scanReposLabel) {
						await vscode.commands.executeCommand('yewindex.scanRepositories');
					}
					return;
				}

				const picked = await vscode.window.showQuickPick(
					repos.map((r) => ({
						label: r.displayName,
						description: r.repoRoot,
						repoRoot: r.repoRoot,
					})),
					{
						placeHolder: vscode.l10n.t('Add repo to current workspace...'),
						matchOnDescription: true,
					},
				);
				repoPath = picked?.repoRoot ?? '';
			}

			if (!repoPath) {
				return;
			}

			if (!vscode.workspace.workspaceFile) {
				const openWsLabel = vscode.l10n.t('Open Workspace...');
				const action = await vscode.window.showInformationMessage(
					vscode.l10n.t('Current window is not a workspace. Open a workspace first to add folders.'),
					openWsLabel,
				);
				if (action === openWsLabel) {
					await vscode.commands.executeCommand('yewindex.openWorkspace');
				}
				return;
			}

			const existing = vscode.workspace.workspaceFolders ?? [];
			const repoNorm = normalizeFsPath(repoPath);
			const already = existing.some((f) => normalizeFsPath(f.uri.fsPath) === repoNorm);
			if (already) {
				void vscode.window.showInformationMessage(vscode.l10n.t('Repository is already in the workspace.'));
				return;
			}

			const index = existing.length;
			const ok = vscode.workspace.updateWorkspaceFolders(index, 0, {
				uri: vscode.Uri.file(repoPath),
				name: path.basename(repoPath) || undefined,
			});
			if (!ok) {
				void vscode.window.showWarningMessage(vscode.l10n.t('Failed to add repository to workspace.'));
			}
		},
	);

	const focusRepositoriesView = vscode.commands.registerCommand(
		'yewindex.focusRepositoriesView',
		async () => {
			await vscode.commands.executeCommand('workbench.view.extension.yewindex');
			await vscode.commands.executeCommand('yewindex.repoExplorer.focus');
		},
	);

	const focusWorkspacesView = vscode.commands.registerCommand(
		'yewindex.focusWorkspacesView',
		async () => {
			await vscode.commands.executeCommand('workbench.view.extension.yewindex');
			await vscode.commands.executeCommand('yewindex.workspaceExplorer.focus');
		},
	);

	const openInTerminal = vscode.commands.registerCommand(
		'yewindex.openInTerminal',
		async (arg: unknown) => {
			const fsPath = extractFsPath(arg);
			if (!fsPath) {
				return;
			}
			const cwd = await toTerminalCwd(fsPath);
			const terminal = vscode.window.createTerminal({
				name: `YewIndex: ${path.basename(cwd) || cwd}`,
				cwd,
			});
			terminal.show();
		},
	);

	const copyPath = vscode.commands.registerCommand('yewindex.copyPath', async (arg: unknown) => {
		const fsPath = extractFsPath(arg);
		if (!fsPath) {
			return;
		}
		await vscode.env.clipboard.writeText(fsPath);
		void vscode.window.setStatusBarMessage(vscode.l10n.t('YewIndex: Copied path to clipboard'), 1500);
	});

	let repoScanCts: vscode.CancellationTokenSource | undefined;
	async function runScan(origin: 'auto' | 'manual') {
		const config = getRepoScanConfig();
		if (config.roots.length === 0) {
			repoScanCts?.cancel();
			repoScanCts?.dispose();
			repoScanCts = undefined;
			void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingRepos', false);
			void vscode.commands.executeCommand('setContext', 'yewindex.repo.isEmpty', true);
			repoTree.setState({ roots: [], repos: [] });
			repoTree.refresh();
			return;
		}

		const signature = repoConfigSignature(config);
		if (origin === 'auto') {
			const cached = loadCachedRepos(signature);
			if (cached) {
				repoTree.setState({ roots: config.roots, repos: cached });
				repoTree.refresh();
			}
		}

		repoScanCts?.cancel();
		repoScanCts?.dispose();
		repoScanCts = new vscode.CancellationTokenSource();
		const cts = repoScanCts;
		void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingRepos', true);
		// 设置 isEmpty 为 false，这样在扫描期间 viewsWelcome 不会显示
		void vscode.commands.executeCommand('setContext', 'yewindex.repo.isEmpty', false);
		const startedAt = Date.now();

		const repos = await vscode.window.withProgress(
			{
				location: { viewId: 'yewindex.repoExplorer' },
				title: 'YewIndex',
				cancellable: true,
			},
			async (progress, token) => {
				const d = token.onCancellationRequested(() => cts.cancel());
				try {
					progress.report({ message: vscode.l10n.t('Scanning repositories...') });
					return await scanRepositories(config, output, cts.token, progress);
				} finally {
					d.dispose();
				}
			},
		);

		if (repoScanCts !== cts) {
			// A newer refresh superseded this one.
			return;
		}

		if (cts.token.isCancellationRequested) {
			output.appendLine('[repo] refresh cancelled (keeping previous results)');
			repoTree.refresh();
			void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingRepos', false);
			return;
		}

		repoTree.setState({ roots: config.roots, repos });
		void vscode.commands.executeCommand('setContext', 'yewindex.repo.isEmpty', repos.length === 0);
		repoTree.refresh();
		void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingRepos', false);
		await saveCachedRepos(signature, repos);

		output.appendLine(
			`[repo] scan finished: ${repos.length} repos, ${Date.now() - startedAt}ms`,
		);
	}

	let workspaceScanCts: vscode.CancellationTokenSource | undefined;
	async function runWorkspaceScan(origin: 'auto' | 'manual') {
		const config = getWorkspaceScanConfig();
		if (config.roots.length === 0) {
			workspaceScanCts?.cancel();
			workspaceScanCts?.dispose();
			workspaceScanCts = undefined;
			void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingWorkspaces', false);
			void vscode.commands.executeCommand('setContext', 'yewindex.workspace.isEmpty', true);
			workspaceTree.setState({ roots: [], workspaces: [] });
			workspaceTree.refresh();
			return;
		}

		const signature = workspaceConfigSignature(config);
		if (origin === 'auto') {
			const cached = loadCachedWorkspaces(signature);
			if (cached) {
				workspaceTree.setState({ roots: config.roots, workspaces: cached });
				workspaceTree.refresh();
			}
		}

		workspaceScanCts?.cancel();
		workspaceScanCts?.dispose();
		workspaceScanCts = new vscode.CancellationTokenSource();
		const cts = workspaceScanCts;
		void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingWorkspaces', true);
		// 设置 isEmpty 为 false，这样在扫描期间 viewsWelcome 不会显示
		void vscode.commands.executeCommand('setContext', 'yewindex.workspace.isEmpty', false);
		const startedAt = Date.now();

		const workspaces = await vscode.window.withProgress(
			{
				location: { viewId: 'yewindex.workspaceExplorer' },
				title: 'YewIndex',
				cancellable: true,
			},
			async (progress, token) => {
				const d = token.onCancellationRequested(() => cts.cancel());
				try {
					progress.report({ message: vscode.l10n.t('Scanning workspaces...') });
					return await scanWorkspaces(config, output, cts.token, progress);
				} finally {
					d.dispose();
				}
			},
		);

		if (workspaceScanCts !== cts) {
			return;
		}

		if (cts.token.isCancellationRequested) {
			output.appendLine('[workspace] refresh cancelled (keeping previous results)');
			workspaceTree.refresh();
			void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingWorkspaces', false);
			return;
		}

		workspaceTree.setState({ roots: config.roots, workspaces });
		void vscode.commands.executeCommand(
			'setContext',
			'yewindex.workspace.isEmpty',
			workspaces.length === 0,
		);
		workspaceTree.refresh();
		void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingWorkspaces', false);
		await saveCachedWorkspaces(signature, workspaces);

		output.appendLine(
			`[workspace] scan finished: ${workspaces.length} workspaces, ${
				Date.now() - startedAt
			}ms`,
		);
	}

	const scanCommand = vscode.commands.registerCommand(
		'yewindex.scanRepositories',
		async () => await runScan('manual'),
	);
	const refreshCommand = vscode.commands.registerCommand(
		'yewindex.refreshRepositories',
		async () => await runScan('manual'),
	);
	const cancelRefreshCommand = vscode.commands.registerCommand(
		'yewindex.cancelRefreshRepositories',
		() => {
			repoScanCts?.cancel();
		},
	);

	const scanWorkspacesCommand = vscode.commands.registerCommand(
		'yewindex.scanWorkspaces',
		async () => await runWorkspaceScan('manual'),
	);
	const refreshWorkspacesCommand = vscode.commands.registerCommand(
		'yewindex.refreshWorkspaces',
		async () => await runWorkspaceScan('manual'),
	);
	const cancelRefreshWorkspacesCommand = vscode.commands.registerCommand(
		'yewindex.cancelRefreshWorkspaces',
		() => {
			workspaceScanCts?.cancel();
		},
	);

	context.subscriptions.push(
		openRepository,
		activateRepositoryItem,
		openWorkspace,
		previewWorkspace,
		activateWorkspaceItem,
		openRecent,
		openInNewWindow,
		openInCurrentWindow,
		removeRecent,
		clearRecents,
		refreshViews,
		addRepoToWorkspace,
		focusRepositoriesView,
		focusWorkspacesView,
		openInTerminal,
		copyPath,
		scanCommand,
		refreshCommand,
		cancelRefreshCommand,
		scanWorkspacesCommand,
		refreshWorkspacesCommand,
		cancelRefreshWorkspacesCommand,
	);

	// Load recent entries early so the view is useful immediately.
	recentTree.setEntries(loadRecents());
	recentTreeView.message = recentTree.getEntries().length === 0 ? vscode.l10n.t('No recent entries yet.') : undefined;
	recentTree.refresh();

	// Record the current window's project/workspace once the extension is activated.
	// This makes "Recent" useful even if the item wasn't opened via YewIndex.
	void (async () => {
		try {
			if (vscode.workspace.workspaceFile) {
				await recordRecent('workspace', vscode.workspace.workspaceFile.fsPath);
				return;
			}
			const first = vscode.workspace.workspaceFolders?.[0];
			if (first) {
				await recordRecent('repo', first.uri.fsPath);
			}
		} catch (e) {
			output.appendLine(`[recent] failed to record active window: ${String(e)}`);
		}
	})();

	// Light auto-load: build initial view state without scanning.
	const initialConfig = getRepoScanConfig();
	if (initialConfig.roots.length === 0) {
		void vscode.commands.executeCommand('setContext', 'yewindex.repo.isEmpty', true);
	} else {
		// Optimistic load: show cached results immediately, then refresh in background.
		void runScan('auto');
	}

	const initialWorkspaceConfig = getWorkspaceScanConfig();
	if (initialWorkspaceConfig.roots.length === 0) {
		void vscode.commands.executeCommand('setContext', 'yewindex.workspace.isEmpty', true);
	} else {
		void runWorkspaceScan('auto');
	}
}

export function deactivate() {}
