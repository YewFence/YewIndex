import * as path from 'path';
import * as vscode from 'vscode';

import type { ScannedWorkspace } from './workspaceScanner';

type WorkspaceTreeState = {
	roots: string[];
	workspaces: ScannedWorkspace[];
};

type ItemKind = 'message' | 'root' | 'folder' | 'workspace';

class WorkspaceTreeItem extends vscode.TreeItem {
	public readonly kind: ItemKind;
	public readonly textLabel: string;
	public readonly fsPath?: string;
	private readonly _children: WorkspaceTreeItem[];

	public constructor(opts: {
		kind: ItemKind;
		label: string;
		collapsibleState: vscode.TreeItemCollapsibleState;
		fsPath?: string;
		description?: string;
		tooltip?: string;
		command?: vscode.Command;
		resourceUri?: vscode.Uri;
		children?: WorkspaceTreeItem[];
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

	public get children(): WorkspaceTreeItem[] {
		return this._children;
	}
}

function labelForRoot(root: string): string {
	const resolved = path.resolve(root);
	const base = path.basename(resolved);
	if (base && base.length > 0) {
		return base;
	}
	return resolved;
}

function getOrCreateFolder(
	parent: WorkspaceTreeItem,
	segment: string,
	folderPath: string,
	collapsibleState = vscode.TreeItemCollapsibleState.Collapsed,
): WorkspaceTreeItem {
	const existing = parent.children.find((c) => c.kind === 'folder' && c.textLabel === segment);
	if (existing) {
		return existing;
	}
	const folder = new WorkspaceTreeItem({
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

function sortChildren(items: WorkspaceTreeItem[]): void {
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

function collectCollapsiblePaths(items: WorkspaceTreeItem[], out: Set<string>): void {
	for (const item of items) {
		if ((item.kind === 'root' || item.kind === 'folder') && item.fsPath) {
			out.add(item.fsPath);
		}
		if (item.children.length > 0) {
			collectCollapsiblePaths(item.children, out);
		}
	}
}

export class WorkspaceTreeDataProvider
	implements vscode.TreeDataProvider<WorkspaceTreeItem>
{
	private readonly onDidChangeTreeDataEmitter = new vscode.EventEmitter<
		WorkspaceTreeItem | undefined
	>();
	public readonly onDidChangeTreeData = this.onDidChangeTreeDataEmitter.event;

	private state: WorkspaceTreeState = { roots: [], workspaces: [] };
	private rootItems: WorkspaceTreeItem[] = [];
	private resolveState?: (fsPath: string, defaultState: vscode.TreeItemCollapsibleState) => vscode.TreeItemCollapsibleState;
	private pruneState?: (validPaths: Set<string>) => void;

	public setExpandStateHooks(
		resolver: (fsPath: string, defaultState: vscode.TreeItemCollapsibleState) => vscode.TreeItemCollapsibleState,
		pruner: (validPaths: Set<string>) => void,
	): void {
		this.resolveState = resolver;
		this.pruneState = pruner;
	}

	public setState(next: WorkspaceTreeState): void {
		this.state = next;
		this.rootItems = this.buildItems(next);
	}

	public getWorkspaces(): ScannedWorkspace[] {
		return this.state.workspaces;
	}

	public refresh(): void {
		this.onDidChangeTreeDataEmitter.fire(undefined);
	}

	public getTreeItem(element: WorkspaceTreeItem): vscode.TreeItem {
		return element;
	}

	public async getChildren(element?: WorkspaceTreeItem): Promise<WorkspaceTreeItem[]> {
		if (!element) {
			return this.rootItems;
		}
		return element.children;
	}

	private buildItems(state: WorkspaceTreeState): WorkspaceTreeItem[] {
		// 返回空数组让 viewsWelcome 显示
		if (state.roots.length === 0) {
			return [];
		}

		if (state.workspaces.length === 0) {
			return [];
		}

		const rootMap = new Map<string, WorkspaceTreeItem>();
		for (const root of state.roots) {
			const item = new WorkspaceTreeItem({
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

		for (const ws of state.workspaces) {
			const rootItem = rootMap.get(ws.scanRoot) ?? rootMap.values().next().value;
			if (!rootItem) {
				continue;
			}

			const rel = path.relative(ws.scanRoot, ws.workspaceFile);
			const segments = rel.split(path.sep).filter((s) => s.length > 0);

			let parent = rootItem;
			if (segments.length > 1) {
				for (const seg of segments.slice(0, -1)) {
					const parentPath = parent.fsPath ?? ws.scanRoot;
					const folderPath = path.join(parentPath, seg);
					const folderState = this.resolveState?.(folderPath, vscode.TreeItemCollapsibleState.Collapsed)
						?? vscode.TreeItemCollapsibleState.Collapsed;
					parent = getOrCreateFolder(parent, seg, folderPath, folderState);
				}
			}

			const leafLabel = ws.displayName;
			const wsItem = new WorkspaceTreeItem({
				kind: 'workspace',
				label: leafLabel,
				description: segments.length > 0 ? segments.join(path.sep) : ws.workspaceFile,
				tooltip: ws.workspaceFile,
				collapsibleState: vscode.TreeItemCollapsibleState.None,
				fsPath: ws.workspaceFile,
				iconPath: new vscode.ThemeIcon('file-code'),
				command: {
					command: 'yewindex.activateWorkspaceItem',
					title: vscode.l10n.t('Activate Workspace'),
					arguments: [ws.workspaceFile],
				},
				contextValue: 'yewindex.workspace',
			});
			parent.children.push(wsItem);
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
