import * as vscode from 'vscode';
import * as path from 'path';
import { RepoTreeDataProvider } from '../repoExplorer/repoTreeDataProvider';
import { RepoManager } from '../repoExplorer/repoManager';
import { getRepoItemActivation } from '../repoExplorer/settings';
import { WorkspaceTreeDataProvider } from '../workspaceExplorer/workspaceTreeDataProvider';
import { WorkspaceManager } from '../workspaceExplorer/workspaceManager';
import { getWorkspaceItemActivation } from '../workspaceExplorer/settings';
import { RecentTreeDataProvider } from '../recentExplorer/recentTreeDataProvider';
import { RecentManager } from '../recentExplorer/recentManager';
import type { RecentKind } from '../recentExplorer/recentTreeDataProvider';
import { OpenStrategyManager } from '../common/openStrategy';
import { ActivationHandler } from '../common/activationHandler';
import { asObject, asString, extractFsPath, formatLog, normalizeFsPath, toTerminalCwd } from '../common/utils';
import { SearchCommand } from '../search/searchCommand';

export interface CommandRegistryDependencies {
	context: vscode.ExtensionContext;
	repoTree: RepoTreeDataProvider;
	workspaceTree: WorkspaceTreeDataProvider;
	recentTree: RecentTreeDataProvider;
	repoTreeView: vscode.TreeView<vscode.TreeItem>;
	workspaceTreeView: vscode.TreeView<vscode.TreeItem>;
	recentTreeView: vscode.TreeView<vscode.TreeItem>;
	repoManager: RepoManager;
	workspaceManager: WorkspaceManager;
	recentManager: RecentManager;
	openStrategyManager: OpenStrategyManager;
	activationHandler: ActivationHandler;
	output: vscode.OutputChannel;
}

export class CommandRegistry {
	constructor(private deps: CommandRegistryDependencies) {}

	/**
	 * Register all extension commands
	 */
	registerAllCommands(): void {
		this.registerRepoCommands();
		this.registerWorkspaceCommands();
		this.registerRecentCommands();
		this.registerUtilityCommands();
		this.registerScanCommands();
		this.registerSearchCommands();
	}

	private registerRepoCommands(): void {
		// Open Repository
		const openRepository = vscode.commands.registerCommand(
			'yewindex.openRepository',
			async (repoArg: unknown) => {
				let repoPath = extractFsPath(repoArg);
				if (!repoPath) {
					const repos = this.deps.repoTree.getRepos();
					if (repos.length === 0) {
						const scanReposLabel = vscode.l10n.t('Scan Repositories');
						const action = await vscode.window.showInformationMessage(
							vscode.l10n.t('No repositories loaded. Run "YewIndex: Scan Repositories" first.'),
							scanReposLabel,
						);
						if (action === scanReposLabel) {
							await this.deps.repoManager.scan('manual');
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

				await this.deps.openStrategyManager.openFsPath('repo', repoPath, this.deps.openStrategyManager.getOpenTargetWindow());
			},
		);

		// Activate Repository Item (handles double-click)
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
					const key = this.deps.activationHandler.createRepoKey(repoPath);
					if (!this.deps.activationHandler.isDoubleClick(key)) {
						await vscode.commands.executeCommand('yewindex.previewRepository', repoPath);
						return;
					}
				}

				await vscode.commands.executeCommand('yewindex.openRepository', repoPath);
			},
		);

		// Add Repo to Workspace
		const addRepoToWorkspace = vscode.commands.registerCommand(
			'yewindex.addRepoToWorkspace',
			async (repoArg: unknown) => {
				let repoPath = extractFsPath(repoArg);
				if (!repoPath) {
					const repos = this.deps.repoTree.getRepos();
					if (repos.length === 0) {
						const scanReposLabel = vscode.l10n.t('Scan Repositories');
						const action = await vscode.window.showInformationMessage(
							vscode.l10n.t('No repositories loaded. Run "YewIndex: Scan Repositories" first.'),
							scanReposLabel,
						);
						if (action === scanReposLabel) {
							await this.deps.repoManager.scan('manual');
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

		this.deps.context.subscriptions.push(openRepository, activateRepositoryItem, addRepoToWorkspace);
	}

	private registerWorkspaceCommands(): void {
		// Open Workspace
		const openWorkspace = vscode.commands.registerCommand(
			'yewindex.openWorkspace',
			async (workspaceArg: unknown) => {
				let workspaceFilePath = extractFsPath(workspaceArg);
				if (!workspaceFilePath) {
					const workspaces = this.deps.workspaceTree.getWorkspaces();
					if (workspaces.length === 0) {
						const scanWorkspacesLabel = vscode.l10n.t('Scan Workspaces');
						const action = await vscode.window.showInformationMessage(
							vscode.l10n.t('No workspaces loaded. Run "YewIndex: Scan Workspaces" first.'),
							scanWorkspacesLabel,
						);
						if (action === scanWorkspacesLabel) {
							await this.deps.workspaceManager.scan('manual');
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

				await this.deps.openStrategyManager.openFsPath('workspace', workspaceFilePath, this.deps.openStrategyManager.getOpenTargetWindow());
			},
		);

		// Activate Workspace Item (handles preview or double-click)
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

				const key = this.deps.activationHandler.createWorkspaceKey(workspaceFilePath);
				const doubleClick = this.deps.activationHandler.isDoubleClick(key);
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

		this.deps.context.subscriptions.push(openWorkspace, activateWorkspaceItem);
	}

	private registerRecentCommands(): void {
		// Open Recent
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
						await this.deps.recentManager.removeRecent(fsPath);
					}
					return;
				}

				await this.deps.openStrategyManager.openFsPath(kind, fsPath, this.deps.openStrategyManager.getOpenTargetWindow());
			},
		);

		// Open in New Window
		const openInNewWindow = vscode.commands.registerCommand(
			'yewindex.openInNewWindow',
			async (arg: unknown) => {
				const fsPath = extractFsPath(arg);
				if (!fsPath) {
					return;
				}
				const kind = this.deps.openStrategyManager.inferKindForOpen(arg, fsPath);
				await this.deps.openStrategyManager.openFsPath(kind, fsPath, 'newWindow');
			},
		);

		// Open in Current Window
		const openInCurrentWindow = vscode.commands.registerCommand(
			'yewindex.openInCurrentWindow',
			async (arg: unknown) => {
				const fsPath = extractFsPath(arg);
				if (!fsPath) {
					return;
				}
				const kind = this.deps.openStrategyManager.inferKindForOpen(arg, fsPath);
				await this.deps.openStrategyManager.openFsPath(kind, fsPath, 'currentWindow');
			},
		);

		// Remove Recent
		const removeRecent = vscode.commands.registerCommand(
			'yewindex.removeRecent',
			async (arg: unknown) => {
				const obj = asObject(arg);
				const fsPath = asString(obj?.fsPath);
				if (!fsPath) {
					return;
				}
				await this.deps.recentManager.removeRecent(fsPath);
			},
		);

		// Clear Recents
		const clearRecents = vscode.commands.registerCommand('yewindex.clearRecents', async () => {
			await this.deps.recentManager.clearRecents();
		});

		this.deps.context.subscriptions.push(openRecent, openInNewWindow, openInCurrentWindow, removeRecent, clearRecents);
	}

	private registerUtilityCommands(): void {
		// Focus Repositories View
		const focusRepositoriesView = vscode.commands.registerCommand(
			'yewindex.focusRepositoriesView',
			async () => {
				await vscode.commands.executeCommand('workbench.view.extension.yewindex');
				await vscode.commands.executeCommand('yewindex.repoExplorer.focus');
			},
		);

		// Focus Workspaces View
		const focusWorkspacesView = vscode.commands.registerCommand(
			'yewindex.focusWorkspacesView',
			async () => {
				await vscode.commands.executeCommand('workbench.view.extension.yewindex');
				await vscode.commands.executeCommand('yewindex.workspaceExplorer.focus');
			},
		);

		// Open in Terminal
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

		// Copy Path
		const copyPath = vscode.commands.registerCommand('yewindex.copyPath', async (arg: unknown) => {
			const fsPath = extractFsPath(arg);
			if (!fsPath) {
				return;
			}
			await vscode.env.clipboard.writeText(fsPath);
			void vscode.window.setStatusBarMessage(vscode.l10n.t('YewIndex: Copied path to clipboard'), 1500);
		});

		// Refresh Views
		const refreshViews = vscode.commands.registerCommand('yewindex.refreshViews', async () => {
			await this.deps.repoManager.scan('manual');
			await this.deps.workspaceManager.scan('manual');
		});

		this.deps.context.subscriptions.push(focusRepositoriesView, focusWorkspacesView, openInTerminal, copyPath, refreshViews);
	}

	private registerScanCommands(): void {
		// Repo Scanning Commands
		const scanCommand = vscode.commands.registerCommand(
			'yewindex.scanRepositories',
			async () => await this.deps.repoManager.scan('manual'),
		);
		const refreshCommand = vscode.commands.registerCommand(
			'yewindex.refreshRepositories',
			async () => await this.deps.repoManager.scan('manual'),
		);
		const cancelRefreshCommand = vscode.commands.registerCommand(
			'yewindex.cancelRefreshRepositories',
			() => {
				this.deps.repoManager.cancelScan();
			},
		);

		// Workspace Scanning Commands
		const scanWorkspacesCommand = vscode.commands.registerCommand(
			'yewindex.scanWorkspaces',
			async () => await this.deps.workspaceManager.scan('manual'),
		);
		const refreshWorkspacesCommand = vscode.commands.registerCommand(
			'yewindex.refreshWorkspaces',
			async () => await this.deps.workspaceManager.scan('manual'),
		);
		const cancelRefreshWorkspacesCommand = vscode.commands.registerCommand(
			'yewindex.cancelRefreshWorkspaces',
			() => {
				this.deps.workspaceManager.cancelScan();
			},
		);

		this.deps.context.subscriptions.push(
			scanCommand,
			refreshCommand,
			cancelRefreshCommand,
			scanWorkspacesCommand,
			refreshWorkspacesCommand,
			cancelRefreshWorkspacesCommand,
		);
	}

	private registerSearchCommands(): void {
		const search = vscode.commands.registerCommand('yewindex.search', async () => {
			const searchCmd = new SearchCommand(
				this.deps.repoTree,
				this.deps.workspaceTree,
				this.deps.openStrategyManager,
				this.deps.output,
			);
			await searchCmd.execute();
		});

		this.deps.context.subscriptions.push(search);
	}
}
