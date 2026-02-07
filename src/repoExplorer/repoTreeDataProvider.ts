import * as path from 'path';
import * as vscode from 'vscode';

import type { ScannedRepo } from './repoScanner';

type RepoTreeState = {
	roots: string[];
	repos: ScannedRepo[];
};

type ItemKind = 'message' | 'root' | 'folder' | 'repo';

class RepoTreeItem extends vscode.TreeItem {
	public readonly kind: ItemKind;
	public readonly textLabel: string;
	public readonly fsPath?: string;
	private readonly _children: RepoTreeItem[];

	public constructor(opts: {
		kind: ItemKind;
		label: string;
		collapsibleState: vscode.TreeItemCollapsibleState;
		fsPath?: string;
		description?: string;
		tooltip?: string;
		command?: vscode.Command;
		resourceUri?: vscode.Uri;
		children?: RepoTreeItem[];
		contextValue?: string;
		iconPath?: vscode.ThemeIcon;
	}) {
		super(opts.label, opts.collapsibleState);
		this.kind = opts.kind;
		this.textLabel = opts.label;
		this.fsPath = opts.fsPath;
		this.description = opts.description;
		this.tooltip = opts.tooltip;
		this.command = opts.command;
		this.resourceUri = opts.resourceUri;
		this.contextValue = opts.contextValue;
		this.iconPath = opts.iconPath;
		this._children = opts.children ?? [];
	}

	public get children(): RepoTreeItem[] {
		return this._children;
	}
}

function labelForRoot(root: string): string {
	const resolved = path.resolve(root);
	const base = path.basename(resolved);
	if (base && base.length > 0) {
		return base;
	}
	// Drive roots like C:\ can end up with an empty basename.
	return resolved;
}

function getOrCreateFolder(
	parent: RepoTreeItem,
	segment: string,
	folderPath: string,
	collapsibleState = vscode.TreeItemCollapsibleState.Collapsed,
): RepoTreeItem {
	const existing = parent.children.find((c) => c.kind === 'folder' && c.textLabel === segment);
	if (existing) {
		return existing;
	}
	const folder = new RepoTreeItem({
		kind: 'folder',
		label: segment,
		collapsibleState,
		fsPath: folderPath,
		contextValue: 'yewindex.folder',
		children: [],
	});
	parent.children.push(folder);
	return folder;
}

function sortChildren(items: RepoTreeItem[]): void {
	items.sort((a, b) => {
		const aIsFolder = a.kind === 'root' || a.kind === 'folder';
		const bIsFolder = b.kind === 'root' || b.kind === 'folder';
		if (aIsFolder !== bIsFolder) {
			return aIsFolder ? -1 : 1;
		}
		return a.textLabel.localeCompare(b.textLabel);
	});

	for (const item of items) {
		if (item.children.length > 0) {
			sortChildren(item.children);
		}
	}
}

function collectCollapsiblePaths(items: RepoTreeItem[], out: Set<string>): void {
	for (const item of items) {
		if ((item.kind === 'root' || item.kind === 'folder') && item.fsPath) {
			out.add(item.fsPath);
		}
		if (item.children.length > 0) {
			collectCollapsiblePaths(item.children, out);
		}
	}
}

export class RepoTreeDataProvider implements vscode.TreeDataProvider<RepoTreeItem> {
	private readonly onDidChangeTreeDataEmitter = new vscode.EventEmitter<RepoTreeItem | undefined>();
	public readonly onDidChangeTreeData = this.onDidChangeTreeDataEmitter.event;

	private state: RepoTreeState = { roots: [], repos: [] };
	private rootItems: RepoTreeItem[] = [];
	private resolveState?: (fsPath: string, defaultState: vscode.TreeItemCollapsibleState) => vscode.TreeItemCollapsibleState;
	private pruneState?: (validPaths: Set<string>) => void;

	public setExpandStateHooks(
		resolver: (fsPath: string, defaultState: vscode.TreeItemCollapsibleState) => vscode.TreeItemCollapsibleState,
		pruner: (validPaths: Set<string>) => void,
	): void {
		this.resolveState = resolver;
		this.pruneState = pruner;
	}

	public setState(next: RepoTreeState): void {
		this.state = next;
		this.rootItems = this.buildItems(next);
	}

	public getRepos(): ScannedRepo[] {
		return this.state.repos;
	}

	public refresh(): void {
		this.onDidChangeTreeDataEmitter.fire(undefined);
	}

	public getTreeItem(element: RepoTreeItem): vscode.TreeItem {
		return element;
	}

	public async getChildren(element?: RepoTreeItem): Promise<RepoTreeItem[]> {
		if (!element) {
			return this.rootItems;
		}
		return element.children;
	}

	private buildItems(state: RepoTreeState): RepoTreeItem[] {
		// 返回空数组让 viewsWelcome 显示
		if (state.roots.length === 0) {
			return [];
		}

		if (state.repos.length === 0) {
			return [];
		}

		const rootMap = new Map<string, RepoTreeItem>();
		for (const root of state.roots) {
			const item = new RepoTreeItem({
				kind: 'root',
				label: labelForRoot(root),
				description: root,
				tooltip: root,
				collapsibleState: this.resolveState?.(root, vscode.TreeItemCollapsibleState.Expanded) ?? vscode.TreeItemCollapsibleState.Expanded,
				fsPath: root,
				children: [],
				contextValue: 'yewindex.root',
			});
			rootMap.set(root, item);
		}

		for (const repo of state.repos) {
			const rootItem = rootMap.get(repo.scanRoot) ?? rootMap.values().next().value;
			if (!rootItem) {
				continue;
			}

			const rel = path.relative(repo.scanRoot, repo.repoRoot);
			const segments = rel.split(path.sep).filter((s) => s.length > 0);

			let parent = rootItem;
			if (segments.length > 1) {
				for (const seg of segments.slice(0, -1)) {
					const parentPath = parent.fsPath ?? repo.scanRoot;
					const folderPath = path.join(parentPath, seg);
					const folderState = this.resolveState?.(folderPath, vscode.TreeItemCollapsibleState.Collapsed)
						?? vscode.TreeItemCollapsibleState.Collapsed;
					parent = getOrCreateFolder(parent, seg, folderPath, folderState);
				}
			}

			const leafLabel = path.basename(repo.repoRoot) || repo.displayName;
			const repoItem = new RepoTreeItem({
				kind: 'repo',
				label: leafLabel,
				description: segments.length > 0 ? segments.join(path.sep) : repo.repoRoot,
				tooltip: repo.repoRoot,
				collapsibleState: vscode.TreeItemCollapsibleState.None,
				fsPath: repo.repoRoot,
				iconPath: new vscode.ThemeIcon('repo'),
				command: {
					command: 'yewindex.activateRepositoryItem',
					title: vscode.l10n.t('Activate Repository'),
					arguments: [repo.repoRoot],
				},
				contextValue: 'yewindex.repo',
			});
			parent.children.push(repoItem);
		}

		const rootItems = Array.from(rootMap.values());
		sortChildren(rootItems);

		if (this.pruneState) {
			const validPaths = new Set<string>();
			collectCollapsiblePaths(rootItems, validPaths);
			this.pruneState(validPaths);
		}

		return rootItems;
	}
}
