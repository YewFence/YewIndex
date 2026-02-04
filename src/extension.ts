import * as vscode from 'vscode';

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
			const repoPath =
				typeof repoArg === 'string'
					? repoArg
					: repoArg && typeof repoArg === 'object' && 'fsPath' in repoArg
						? String((repoArg as { fsPath?: unknown }).fsPath ?? '')
						: '';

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
			const workspaceFilePath =
				typeof workspaceArg === 'string'
					? workspaceArg
					: workspaceArg && typeof workspaceArg === 'object' && 'fsPath' in workspaceArg
						? String((workspaceArg as { fsPath?: unknown }).fsPath ?? '')
						: '';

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
