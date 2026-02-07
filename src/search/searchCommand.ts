import * as vscode from 'vscode';

import type { RepoTreeDataProvider } from '../repoExplorer/repoTreeDataProvider';
import type { WorkspaceTreeDataProvider } from '../workspaceExplorer/workspaceTreeDataProvider';
import type { OpenStrategyManager } from '../common/openStrategy';
import type { RecentKind } from '../recentExplorer/recentTreeDataProvider';
import type { MatchResult } from './types';
import { SearchService } from './searchService';
import { formatLog } from '../common/utils';

type SearchResultItem = vscode.QuickPickItem & {
	itemKind: RecentKind;
	fsPath: string;
};

export class SearchCommand {
	private debounceTimer: NodeJS.Timeout | undefined;

	constructor(
		private readonly repoTree: RepoTreeDataProvider,
		private readonly workspaceTree: WorkspaceTreeDataProvider,
		private readonly openStrategyManager: OpenStrategyManager,
		private readonly output: vscode.OutputChannel,
	) {}

	public async execute(): Promise<void> {
		const repos = this.repoTree.getRepos();
		const workspaces = this.workspaceTree.getWorkspaces();

		if (repos.length === 0 && workspaces.length === 0) {
			await this.showNoDataPrompt();
			return;
		}

		const quickPick = vscode.window.createQuickPick<SearchResultItem>();
		quickPick.placeholder = vscode.l10n.t('Search repositories and workspaces by name...');
		quickPick.title = vscode.l10n.t('YewIndex: Quick Search');
		quickPick.matchOnDescription = true;

		const searchService = new SearchService(repos, workspaces);

		quickPick.onDidChangeValue((value) => {
			this.debouncedSearch(value, searchService, quickPick);
		});

		quickPick.onDidAccept(async () => {
			const selected = quickPick.selectedItems[0];
			if (selected?.fsPath) {
				await this.openItem(selected);
				quickPick.hide();
			}
		});

		quickPick.onDidHide(() => {
			quickPick.dispose();
			if (this.debounceTimer) {
				clearTimeout(this.debounceTimer);
			}
		});

		quickPick.show();
	}

	private debouncedSearch(
		value: string,
		searchService: SearchService,
		quickPick: vscode.QuickPick<SearchResultItem>,
	): void {
		if (this.debounceTimer) {
			clearTimeout(this.debounceTimer);
		}

		this.debounceTimer = setTimeout(() => {
			try {
				const results = searchService.search(value);
				const items = results.slice(0, 50).map((r) => this.createQuickPickItem(r));

				if (items.length === 0 && value.trim().length > 0) {
					quickPick.items = [
						{
							label: vscode.l10n.t('No results found'),
							description: vscode.l10n.t('Try a different search term'),
							alwaysShow: true,
						} as SearchResultItem,
					];
				} else {
					quickPick.items = items;
				}
			} catch (e) {
				this.output.appendLine(formatLog('search', `search error: ${String(e)}`));
			}
		}, 150);
	}

	private createQuickPickItem(result: MatchResult): SearchResultItem {
		const { item } = result;
		const isRepo = item.kind === 'repo';
		return {
			itemKind: item.kind,
			fsPath: item.fsPath,
			label: `$(${isRepo ? 'repo' : 'file-code'}) ${item.displayName}`,
			description: item.fsPath,
			detail: isRepo
				? vscode.l10n.t('Repository')
				: vscode.l10n.t('Workspace'),
		};
	}

	private async openItem(item: SearchResultItem): Promise<void> {
		try {
			await vscode.workspace.fs.stat(vscode.Uri.file(item.fsPath));
			const target = this.openStrategyManager.getOpenTargetWindow();
			await this.openStrategyManager.openFsPath(item.itemKind, item.fsPath, target);
		} catch {
			void vscode.window.showWarningMessage(
				vscode.l10n.t('Item no longer exists: {0}', item.label),
			);
		}
	}

	private async showNoDataPrompt(): Promise<void> {
		const configureRepos = vscode.l10n.t('Configure Repositories');
		const configureWorkspaces = vscode.l10n.t('Configure Workspaces');

		const action = await vscode.window.showInformationMessage(
			vscode.l10n.t('No repositories or workspaces loaded. Configure scan roots first.'),
			configureRepos,
			configureWorkspaces,
		);

		if (action === configureRepos) {
			await vscode.commands.executeCommand('yewindex.repo.manageRoots');
		} else if (action === configureWorkspaces) {
			await vscode.commands.executeCommand('yewindex.workspace.manageRoots');
		}
	}
}
