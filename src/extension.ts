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
	toWorkspacePreviewUri,
	WorkspacePreviewProvider,
	WORKSPACE_PREVIEW_SCHEME,
} from './workspaceExplorer/workspacePreviewProvider';

export function activate(context: vscode.ExtensionContext) {
	const output = vscode.window.createOutputChannel('YewIndex');
	context.subscriptions.push(output);

	const REPO_CACHE_KEY = 'yewindex.cache.repos.v1';
	const WORKSPACE_CACHE_KEY = 'yewindex.cache.workspaces.v1';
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

	void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingRepos', false);
	void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingWorkspaces', false);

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
					const action = await vscode.window.showInformationMessage(
						'No repositories loaded. Run "YewIndex: Scan Repositories" first.',
						'Scan Repositories',
					);
					if (action === 'Scan Repositories') {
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
						placeHolder: 'Open repository...',
						matchOnDescription: true,
					},
				);
				repoPath = picked?.repoRoot ?? '';
			}

			if (!repoPath) {
				return;
			}

			await vscode.commands.executeCommand(
				'vscode.openFolder',
				vscode.Uri.file(repoPath),
				{ forceNewWindow: true },
			);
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
					const action = await vscode.window.showInformationMessage(
						'No workspaces loaded. Run "YewIndex: Scan Workspaces" first.',
						'Scan Workspaces',
					);
					if (action === 'Scan Workspaces') {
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
						placeHolder: 'Open workspace...',
						matchOnDescription: true,
					},
				);
				workspaceFilePath = picked?.workspaceFile ?? '';
			}

			if (!workspaceFilePath) {
				return;
			}

			await vscode.commands.executeCommand(
				'vscode.openFolder',
				vscode.Uri.file(workspaceFilePath),
				{ forceNewWindow: true },
			);
		},
	);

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
					const action = await vscode.window.showInformationMessage(
						'No repositories loaded. Run "YewIndex: Scan Repositories" first.',
						'Scan Repositories',
					);
					if (action === 'Scan Repositories') {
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
						placeHolder: 'Add repo to current workspace...',
						matchOnDescription: true,
					},
				);
				repoPath = picked?.repoRoot ?? '';
			}

			if (!repoPath) {
				return;
			}

			if (!vscode.workspace.workspaceFile) {
				const action = await vscode.window.showInformationMessage(
					'Current window is not a workspace. Open a workspace first to add folders.',
					'Open Workspace...',
				);
				if (action === 'Open Workspace...') {
					await vscode.commands.executeCommand('yewindex.openWorkspace');
				}
				return;
			}

			const existing = vscode.workspace.workspaceFolders ?? [];
			const repoNorm = normalizeFsPath(repoPath);
			const already = existing.some((f) => normalizeFsPath(f.uri.fsPath) === repoNorm);
			if (already) {
				void vscode.window.showInformationMessage('Repository is already in the workspace.');
				return;
			}

			const index = existing.length;
			const ok = vscode.workspace.updateWorkspaceFolders(index, 0, {
				uri: vscode.Uri.file(repoPath),
				name: path.basename(repoPath) || undefined,
			});
			if (!ok) {
				void vscode.window.showWarningMessage('Failed to add repository to workspace.');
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
		void vscode.window.setStatusBarMessage('YewIndex: Copied path to clipboard', 1500);
	});

	let repoScanCts: vscode.CancellationTokenSource | undefined;
	async function runScan(origin: 'auto' | 'manual') {
		const config = getRepoScanConfig();
		if (config.roots.length === 0) {
			repoScanCts?.cancel();
			repoScanCts?.dispose();
			repoScanCts = undefined;
			void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingRepos', false);
			repoTree.setState({ roots: [], repos: [] });
			repoTreeView.message = 'Configure yewindex.repo.roots to start scanning.';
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
		// Use native view progress (blue bar) instead of injecting a tree item message.
		repoTreeView.message = undefined;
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
					progress.report({ message: 'Scanning repositories...' });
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
			repoTreeView.message = undefined;
			repoTree.refresh();
			void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingRepos', false);
			return;
		}

		repoTree.setState({ roots: config.roots, repos });
		repoTreeView.message = repos.length === 0 ? 'No repositories found.' : undefined;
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
			workspaceTree.setState({ roots: [], workspaces: [] });
			workspaceTreeView.message =
				'Configure yewindex.workspace.roots to start scanning workspaces.';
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
		workspaceTreeView.message = undefined;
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
					progress.report({ message: 'Scanning workspaces...' });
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
			workspaceTreeView.message = undefined;
			workspaceTree.refresh();
			void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingWorkspaces', false);
			return;
		}

		workspaceTree.setState({ roots: config.roots, workspaces });
		workspaceTreeView.message =
			workspaces.length === 0 ? 'No workspaces found.' : undefined;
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

	// Light auto-load: build initial view state without scanning.
	const initialConfig = getRepoScanConfig();
	if (initialConfig.roots.length === 0) {
		repoTreeView.message = 'Configure yewindex.repo.roots to start scanning.';
	} else {
		// Optimistic load: show cached results immediately, then refresh in background.
		void runScan('auto');
	}

	const initialWorkspaceConfig = getWorkspaceScanConfig();
	if (initialWorkspaceConfig.roots.length === 0) {
		workspaceTreeView.message =
			'Configure yewindex.workspace.roots to start scanning workspaces.';
	} else {
		void runWorkspaceScan('auto');
	}
}

export function deactivate() {}
