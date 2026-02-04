import * as vscode from 'vscode';

import { RepoTreeDataProvider } from './repoExplorer/repoTreeDataProvider';
import { scanRepositories } from './repoExplorer/repoScanner';
import { getRepoScanConfig } from './repoExplorer/settings';

export function activate(context: vscode.ExtensionContext) {
	const output = vscode.window.createOutputChannel('YewIndex');
	context.subscriptions.push(output);

	const repoTree = new RepoTreeDataProvider();
	const repoTreeView = vscode.window.createTreeView('yewindex.repoExplorer', {
		treeDataProvider: repoTree,
	});
	context.subscriptions.push(repoTreeView);

	const openRepository = vscode.commands.registerCommand(
		'yewindex.openRepository',
		async (repoPath: string) => {
			if (!repoPath || typeof repoPath !== 'string') {
				return;
			}

			await vscode.commands.executeCommand(
				'vscode.openFolder',
				vscode.Uri.file(repoPath),
				{ forceNewWindow: true },
			);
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

	const scanCommand = vscode.commands.registerCommand(
		'yewindex.scanRepositories',
		runScan,
	);
	const refreshCommand = vscode.commands.registerCommand(
		'yewindex.refreshRepositories',
		runScan,
	);

	context.subscriptions.push(openRepository, scanCommand, refreshCommand);

	// Light auto-load: build initial view state without scanning.
	const initialConfig = getRepoScanConfig();
	if (initialConfig.roots.length === 0) {
		repoTreeView.message = 'Configure yewindex.repo.roots to start scanning.';
	} else {
		// Auto-scan when the view activates, so the tree is useful immediately.
		void runScan();
	}
}

export function deactivate() {}
