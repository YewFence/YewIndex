import * as vscode from 'vscode';
import * as path from 'path';

import { RepoTreeDataProvider } from './repoExplorer/repoTreeDataProvider';
import { scanRepositories } from './repoExplorer/repoScanner';
import { getRepoScanConfig } from './repoExplorer/settings';
import { getWorkspaceScanConfig } from './workspaceExplorer/settings';
import { scanWorkspaces } from './workspaceExplorer/workspaceScanner';
import { WorkspaceTreeDataProvider } from './workspaceExplorer/workspaceTreeDataProvider';
import {
	toWorkspacePreviewUri,
	WorkspacePreviewProvider,
	WORKSPACE_PREVIEW_SCHEME,
} from './workspaceExplorer/workspacePreviewProvider';

export function activate(context: vscode.ExtensionContext) {
	const output = vscode.window.createOutputChannel('YewIndex');
	context.subscriptions.push(output);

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

	let lastWorkspacePreviewClick:
		| {
			file: string;
			at: number;
		}
		| undefined;
	const DOUBLE_CLICK_MS = 450;

	const previewWorkspace = vscode.commands.registerCommand(
		'yewindex.previewWorkspace',
		async (workspaceFilePath: string) => {
			if (!workspaceFilePath || typeof workspaceFilePath !== 'string') {
				return;
			}

			const now = Date.now();
			if (
				lastWorkspacePreviewClick &&
				lastWorkspacePreviewClick.file === workspaceFilePath &&
				now - lastWorkspacePreviewClick.at <= DOUBLE_CLICK_MS
			) {
				lastWorkspacePreviewClick = undefined;
				await vscode.commands.executeCommand('yewindex.openWorkspace', workspaceFilePath);
				return;
			}
			lastWorkspacePreviewClick = { file: workspaceFilePath, at: now };

			const previewUri = toWorkspacePreviewUri(workspaceFilePath);
			const doc = await vscode.workspace.openTextDocument(previewUri);
			await vscode.window.showTextDocument(doc, {
				preview: true,
				viewColumn: vscode.ViewColumn.Beside,
				preserveFocus: true,
			});
		},
	);

	const refreshViews = vscode.commands.registerCommand('yewindex.refreshViews', async () => {
		await runScan();
		await runWorkspaceScan();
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

	async function runScan() {
		const config = getRepoScanConfig();
		if (config.roots.length === 0) {
			repoTree.setState({ roots: [], repos: [] });
			repoTreeView.message = 'Configure yewindex.repo.roots to start scanning.';
			repoTree.refresh();
			return;
		}

		repoTreeView.message = 'Scanning repositories...';
		const startedAt = Date.now();

		const repos = await vscode.window.withProgress(
			{
				location: vscode.ProgressLocation.Window,
				title: 'YewIndex',
				cancellable: true,
			},
			async (progress, token) => {
				progress.report({ message: 'Scanning...' });
				return await scanRepositories(config, output, token, progress);
			},
		);

		repoTree.setState({ roots: config.roots, repos });
		repoTreeView.message = repos.length === 0 ? 'No repositories found.' : undefined;
		repoTree.refresh();

		output.appendLine(
			`[repo] scan finished: ${repos.length} repos, ${Date.now() - startedAt}ms`,
		);
	}

	async function runWorkspaceScan() {
		const config = getWorkspaceScanConfig();
		if (config.roots.length === 0) {
			workspaceTree.setState({ roots: [], workspaces: [] });
			workspaceTreeView.message =
				'Configure yewindex.workspace.roots to start scanning workspaces.';
			workspaceTree.refresh();
			return;
		}

		workspaceTreeView.message = 'Scanning workspaces...';
		const startedAt = Date.now();

		const workspaces = await vscode.window.withProgress(
			{
				location: vscode.ProgressLocation.Window,
				title: 'YewIndex',
				cancellable: true,
			},
			async (progress, token) => {
				progress.report({ message: 'Scanning workspaces...' });
				return await scanWorkspaces(config, output, token, progress);
			},
		);

		workspaceTree.setState({ roots: config.roots, workspaces });
		workspaceTreeView.message =
			workspaces.length === 0 ? 'No workspaces found.' : undefined;
		workspaceTree.refresh();

		output.appendLine(
			`[workspace] scan finished: ${workspaces.length} workspaces, ${
				Date.now() - startedAt
			}ms`,
		);
	}

	const scanCommand = vscode.commands.registerCommand(
		'yewindex.scanRepositories',
		runScan,
	);
	const refreshCommand = vscode.commands.registerCommand(
		'yewindex.refreshRepositories',
		runScan,
	);

	const scanWorkspacesCommand = vscode.commands.registerCommand(
		'yewindex.scanWorkspaces',
		runWorkspaceScan,
	);
	const refreshWorkspacesCommand = vscode.commands.registerCommand(
		'yewindex.refreshWorkspaces',
		runWorkspaceScan,
	);

	context.subscriptions.push(
		openRepository,
		openWorkspace,
		previewWorkspace,
		refreshViews,
		addRepoToWorkspace,
		focusRepositoriesView,
		focusWorkspacesView,
		openInTerminal,
		copyPath,
		scanCommand,
		refreshCommand,
		scanWorkspacesCommand,
		refreshWorkspacesCommand,
	);

	// Light auto-load: build initial view state without scanning.
	const initialConfig = getRepoScanConfig();
	if (initialConfig.roots.length === 0) {
		repoTreeView.message = 'Configure yewindex.repo.roots to start scanning.';
	} else {
		// Auto-scan when the view activates, so the tree is useful immediately.
		void runScan();
	}

	const initialWorkspaceConfig = getWorkspaceScanConfig();
	if (initialWorkspaceConfig.roots.length === 0) {
		workspaceTreeView.message =
			'Configure yewindex.workspace.roots to start scanning workspaces.';
	} else {
		void runWorkspaceScan();
	}
}

export function deactivate() {}
