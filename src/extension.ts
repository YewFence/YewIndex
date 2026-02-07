import * as vscode from 'vscode';

import { RepoTreeDataProvider } from './repoExplorer/repoTreeDataProvider';
import { RepoManager } from './repoExplorer/repoManager';

import { WorkspaceTreeDataProvider } from './workspaceExplorer/workspaceTreeDataProvider';
import { WorkspaceManager } from './workspaceExplorer/workspaceManager';
import { WorkspacePreviewManager } from './workspaceExplorer/workspacePreviewManager';
import { RepoPreviewManager } from './repoExplorer/repoPreviewManager';

import { RecentTreeDataProvider } from './recentExplorer/recentTreeDataProvider';
import { RecentManager } from './recentExplorer/recentManager';

import { initializePathConfig } from './pathConfig';
import { OpenStrategyManager } from './common/openStrategy';
import { ActivationHandler } from './common/activationHandler';
import { CommandRegistry } from './commands/commandRegistry';
import { RefreshScheduler } from './common/refreshScheduler';
import { ExpandStateManager } from './common/expandStateManager';

export async function activate(context: vscode.ExtensionContext) {
	const output = vscode.window.createOutputChannel('YewIndex');
	context.subscriptions.push(output);

	// --- 1. Initialize Tree Data Providers & Views ---

	const repoTree = new RepoTreeDataProvider();
	const repoTreeView = vscode.window.createTreeView('yewindex.repoExplorer', {
		treeDataProvider: repoTree,
	});
	context.subscriptions.push(repoTreeView);

	const repoExpandState = new ExpandStateManager(context, repoTreeView, 'yewindex.expandState.repos.v1');
	context.subscriptions.push(repoExpandState);
	repoTree.setExpandStateHooks(
		(fsPath, def) => repoExpandState.resolveCollapsibleState(fsPath, def),
		(validPaths) => repoExpandState.prune(validPaths),
	);

	const workspaceTree = new WorkspaceTreeDataProvider();
	const workspaceTreeView = vscode.window.createTreeView('yewindex.workspaceExplorer', {
		treeDataProvider: workspaceTree,
	});
	context.subscriptions.push(workspaceTreeView);

	const wsExpandState = new ExpandStateManager(context, workspaceTreeView, 'yewindex.expandState.workspaces.v1');
	context.subscriptions.push(wsExpandState);
	workspaceTree.setExpandStateHooks(
		(fsPath, def) => wsExpandState.resolveCollapsibleState(fsPath, def),
		(validPaths) => wsExpandState.prune(validPaths),
	);

	const recentTree = new RecentTreeDataProvider();
	const recentTreeView = vscode.window.createTreeView('yewindex.recentExplorer', {
		treeDataProvider: recentTree,
	});
	context.subscriptions.push(recentTreeView);

	// --- 2. Initialize Managers ---

	const repoManager = new RepoManager(context, repoTree, output);
	const workspaceManager = new WorkspaceManager(context, workspaceTree, output);
	const recentManager = new RecentManager(context, recentTree, recentTreeView);

	// --- 3. Initialize Helper Modules ---

	const openStrategyManager = new OpenStrategyManager(recentManager);
	const activationHandler = new ActivationHandler();
	const workspacePreviewManager = new WorkspacePreviewManager(context, output);
	const repoPreviewManager = new RepoPreviewManager(context, output);

	// --- 4. Initial Context Setup ---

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

	// Sync Open Target Context
	openStrategyManager.syncOpenTargetWindowContext();

	// --- 5. Register Configuration Listeners ---

	context.subscriptions.push(
		vscode.workspace.onDidChangeConfiguration((e) => {
			if (e.affectsConfiguration('yewindex.open.targetWindow')) {
				openStrategyManager.syncOpenTargetWindowContext();
			}
			if (e.affectsConfiguration('yewindex.repo.roots')) {
				void repoManager.syncHasRootsContext();
			}
			if (e.affectsConfiguration('yewindex.workspace.roots')) {
				void workspaceManager.syncHasRootsContext();
			}
		}),
	);

	// --- 6. Register Preview Providers ---

	workspacePreviewManager.registerProvider();
	context.subscriptions.push(workspacePreviewManager.registerPreviewCommand());

	repoPreviewManager.registerProvider();
	context.subscriptions.push(repoPreviewManager.registerPreviewCommand());

	// --- 7. Register All Commands ---

	const commandRegistry = new CommandRegistry({
		context,
		repoTree,
		workspaceTree,
		recentTree,
		repoTreeView,
		workspaceTreeView,
		recentTreeView,
		repoManager,
		workspaceManager,
		recentManager,
		openStrategyManager,
		activationHandler,
		output,
	});
	commandRegistry.registerAllCommands();

	// --- 8. Initial Load ---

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
	const refreshScheduler = new RefreshScheduler(
		() => {
			void repoManager.scan('auto');
			void workspaceManager.scan('auto');
		},
		() => {
			repoManager.loadFromCache();
			workspaceManager.loadFromCache();
		},
	);
	refreshScheduler.start();
	context.subscriptions.push(refreshScheduler);
}

export function deactivate() {}
