import * as path from 'path';
import * as vscode from 'vscode';

export type RecentKind = 'repo' | 'workspace';

export type RecentEntry = {
	kind: RecentKind;
	fsPath: string;
	displayName: string;
	lastOpenedAt: number;
};

type ItemKind = 'message' | 'recent';

class RecentTreeItem extends vscode.TreeItem {
	public readonly kind: ItemKind;
	public readonly recentKind?: RecentKind;
	public readonly fsPath?: string;
	private readonly _children: RecentTreeItem[];

	public constructor(opts: {
		kind: ItemKind;
		label: string;
		collapsibleState: vscode.TreeItemCollapsibleState;
		recentKind?: RecentKind;
		fsPath?: string;
		description?: string;
		tooltip?: string;
		command?: vscode.Command;
		resourceUri?: vscode.Uri;
		children?: RecentTreeItem[];
		contextValue?: string;
		iconPath?: vscode.ThemeIcon;
	}) {
		super(opts.label, opts.collapsibleState);
		this.kind = opts.kind;
		this.recentKind = opts.recentKind;
		this.fsPath = opts.fsPath;
		this.description = opts.description;
		this.tooltip = opts.tooltip;
		this.command = opts.command;
		this.resourceUri = opts.resourceUri;
		this.contextValue = opts.contextValue;
		this.iconPath = opts.iconPath;
		this._children = opts.children ?? [];
	}

	public get children(): RecentTreeItem[] {
		return this._children;
	}
}

function formatDescription(entry: RecentEntry): string {
	// Keep it compact but still searchable.
	return entry.fsPath;
}

function toLabel(entry: RecentEntry): string {
	if (entry.displayName && entry.displayName.trim().length > 0) {
		return entry.displayName;
	}
	return path.basename(entry.fsPath) || entry.fsPath;
}

function iconForKind(kind: RecentKind): vscode.ThemeIcon {
	return kind === 'repo' ? new vscode.ThemeIcon('folder') : new vscode.ThemeIcon('file-code');
}

export class RecentTreeDataProvider implements vscode.TreeDataProvider<RecentTreeItem> {
	private readonly onDidChangeTreeDataEmitter = new vscode.EventEmitter<RecentTreeItem | undefined>();
	public readonly onDidChangeTreeData = this.onDidChangeTreeDataEmitter.event;

	private entries: RecentEntry[] = [];
	private rootItems: RecentTreeItem[] = [
		new RecentTreeItem({
			kind: 'message',
			label: vscode.l10n.t('No recent entries yet.'),
			collapsibleState: vscode.TreeItemCollapsibleState.None,
		}),
	];

	public setEntries(entries: RecentEntry[]): void {
		this.entries = entries;
		this.rootItems = this.buildItems(entries);
	}

	public getEntries(): RecentEntry[] {
		return this.entries;
	}

	public refresh(): void {
		this.onDidChangeTreeDataEmitter.fire(undefined);
	}

	public getTreeItem(element: RecentTreeItem): vscode.TreeItem {
		return element;
	}

	public async getChildren(element?: RecentTreeItem): Promise<RecentTreeItem[]> {
		if (!element) {
			return this.rootItems;
		}
		return element.children;
	}

	private buildItems(entries: RecentEntry[]): RecentTreeItem[] {
		if (entries.length === 0) {
			return [
				new RecentTreeItem({
					kind: 'message',
					label: vscode.l10n.t('No recent entries yet.'),
					collapsibleState: vscode.TreeItemCollapsibleState.None,
				}),
			];
		}

		return entries.map((e) => {
			const uri = vscode.Uri.file(e.fsPath);
			return new RecentTreeItem({
				kind: 'recent',
				recentKind: e.kind,
				label: toLabel(e),
				description: formatDescription(e),
				tooltip: e.fsPath,
				collapsibleState: vscode.TreeItemCollapsibleState.None,
				fsPath: e.fsPath,
				resourceUri: uri,
				iconPath: iconForKind(e.kind),
				command: {
					command: 'yewindex.openRecent',
					title: vscode.l10n.t('Open Recent'),
					arguments: [{ kind: e.kind, fsPath: e.fsPath }],
				},
				contextValue: 'yewindex.recent',
			});
		});
	}
}
