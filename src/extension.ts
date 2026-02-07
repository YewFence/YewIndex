import * as vscode from 'vscode';
import * as path from 'path';

import { RepoTreeDataProvider } from './repoExplorer/repoTreeDataProvider';
import { getRepoItemActivation } from './repoExplorer/settings';
import { RepoManager } from './repoExplorer/repoManager';

import {
	getWorkspaceItemActivation,
	getWorkspacePreviewOpenIn,
} from './workspaceExplorer/settings';
import { WorkspaceTreeDataProvider } from './workspaceExplorer/workspaceTreeDataProvider';
import { WorkspaceManager } from './workspaceExplorer/workspaceManager';
import {
	toWorkspacePreviewUri,
	WorkspacePreviewProvider,
	WORKSPACE_PREVIEW_SCHEME,
} from './workspaceExplorer/workspacePreviewProvider';

import {
	RecentTreeDataProvider,
	type RecentKind,
} from './recentExplorer/recentTreeDataProvider';
import { RecentManager } from './recentExplorer/recentManager';

import { initializePathConfig } from './pathConfig';
import { 
	asObject, 
	asString, 
	extractFsPath, 
	normalizeFsPath, 
	toTerminalCwd 
} from './common/utils';

export async function activate(context: vscode.ExtensionContext) {
	const output = vscode.window.createOutputChannel('YewIndex');
	context.subscriptions.push(output);

	// --- 1. Initialize Tree Data Providers & Views ---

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

	// --- 2. Initialize Managers ---

	const repoManager = new RepoManager(context, repoTree, output);
	const workspaceManager = new WorkspaceManager(context, workspaceTree, output);
	const recentManager = new RecentManager(context, recentTree, recentTreeView);

	// --- 3. Initial Context Setup ---

	// 在创建 TreeView 之前等待所有 context 设置完成，避免 viewsWelcome 闪烁
	await Promise.all([
		repoManager.syncHasRootsContext(),
		workspaceManager.syncHasRootsContext(),
		// 设置 isRefreshing = true，显示"正在扫描"提示
		vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingRepos', true),
		vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingWorkspaces', true),
		// 标记初始化完成，让 viewsWelcome 开始显示
		vscode.commands.executeCommand('setContext', 'yewindex.initialized', true),
	]);

	// Initialize Path Config
	initializePathConfig(context);

	// Initialize Empty States
	void vscode.commands.executeCommand('setContext', 'yewindex.repo.isEmpty', false);
	void vscode.commands.executeCommand('setContext', 'yewindex.workspace.isEmpty', false);


	// --- 4. Open Strategy Helpers ---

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

	function inferKindForOpen(arg: unknown, fsPath: string): RecentKind {
		const obj = asObject(arg);
		const kindVal = obj?.kind || obj?.recentKind;
		if (kindVal === 'repo' || kindVal === 'workspace') {
			return kindVal as RecentKind;
		}
		if (fsPath.toLowerCase().endsWith('.code-workspace')) {
			return 'workspace';
		}
		return 'repo';
	}

	async function openFsPath(kind: RecentKind, fsPath: string, target: OpenTargetWindow): Promise<void> {
		if (!fsPath) {
			return;
		}
		await recentManager.recordRecent(kind, fsPath);
		const uri = vscode.Uri.file(fsPath);
		const opts = openFolderOptionsForTarget(target);
		if (opts) {
			await vscode.commands.executeCommand('vscode.openFolder', uri, opts);
			return;
		}
		await vscode.commands.executeCommand('vscode.openFolder', uri);
	}

	// Sync Open Target Context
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
				void repoManager.syncHasRootsContext();
			}
			if (e.affectsConfiguration('yewindex.workspace.roots')) {
				void workspaceManager.syncHasRootsContext();
			}
		}),
	);


	// --- 5. Workspace Preview Provider ---

	const workspacePreviewProvider = new WorkspacePreviewProvider();
	context.subscriptions.push(
		vscode.workspace.registerTextDocumentContentProvider(
			WORKSPACE_PREVIEW_SCHEME,
			workspacePreviewProvider,
		),
	);


	// --- 6. Command Registrations ---

	// Repositories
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
						await repoManager.scan('manual');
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

	// Activation Logic (Double Click)
	let lastTreeActivationClick: { key: string; at: number } | undefined;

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

	// Workspaces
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
						await workspaceManager.scan('manual');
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

	// Recent
	const openRecent = vscode.commands.registerCommand(
		'yewindex.openRecent',
		async (arg: unknown) => {
			const obj = asObject(arg);
			const kindVal = obj?.kind || obj?.recentKind;
			const kind = (kindVal === 'repo' || kindVal === 'workspace') ? kindVal as RecentKind : undefined;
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
					await recentManager.removeRecent(fsPath);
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
			await recentManager.removeRecent(fsPath);
		},
	);

	const clearRecents = vscode.commands.registerCommand('yewindex.clearRecents', async () => {
		await recentManager.clearRecents();
	});


	// Workspace Preview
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
		await repoManager.scan('manual');
		await workspaceManager.scan('manual');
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
						await repoManager.scan('manual');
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

	// Repo Scanning Commands
	const scanCommand = vscode.commands.registerCommand(
		'yewindex.scanRepositories',
		async () => await repoManager.scan('manual'),
	);
	const refreshCommand = vscode.commands.registerCommand(
		'yewindex.refreshRepositories',
		async () => await repoManager.scan('manual'),
	);
	const cancelRefreshCommand = vscode.commands.registerCommand(
		'yewindex.cancelRefreshRepositories',
		() => {
			repoManager.cancelScan();
		},
	);

	// Workspace Scanning Commands
	const scanWorkspacesCommand = vscode.commands.registerCommand(
		'yewindex.scanWorkspaces',
		async () => await workspaceManager.scan('manual'),
	);
	const refreshWorkspacesCommand = vscode.commands.registerCommand(
		'yewindex.refreshWorkspaces',
		async () => await workspaceManager.scan('manual'),
	);
	const cancelRefreshWorkspacesCommand = vscode.commands.registerCommand(
		'yewindex.cancelRefreshWorkspaces',
		() => {
			workspaceManager.cancelScan();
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


	// --- 7. Initial Load ---

	// Load recent entries
	const entries = recentManager.loadRecents();
	recentTree.setEntries(entries);
	recentTreeView.message = entries.length === 0 ? vscode.l10n.t('No recent entries yet.') : undefined;
	recentTree.refresh();

	// Record active window
	void (async () => {
		try {
			if (vscode.workspace.workspaceFile) {
				await recentManager.recordRecent('workspace', vscode.workspace.workspaceFile.fsPath);
				return;
			}
			const first = vscode.workspace.workspaceFolders?.[0];
			if (first) {
				await recentManager.recordRecent('repo', first.uri.fsPath);
			}
		} catch (e) {
			output.appendLine(`[recent] failed to record active window: ${String(e)}`);
		}
	})();

	// Auto-scans
	void repoManager.scan('auto');
	void workspaceManager.scan('auto');
}

export function deactivate() {}
