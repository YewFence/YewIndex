import * as vscode from 'vscode';

interface ExpandableElement {
	readonly fsPath?: string;
}

export class ExpandStateManager<T extends ExpandableElement> implements vscode.Disposable {
	private stateMap: Record<string, boolean>;
	private readonly disposables: vscode.Disposable[] = [];

	public constructor(
		private readonly context: vscode.ExtensionContext,
		treeView: vscode.TreeView<T>,
		private readonly storageKey: string,
	) {
		this.stateMap = this.load();

		this.disposables.push(
			treeView.onDidExpandElement((e) => this.onExpand(e.element)),
			treeView.onDidCollapseElement((e) => this.onCollapse(e.element)),
		);
	}

	public resolveCollapsibleState(
		fsPath: string,
		defaultState: vscode.TreeItemCollapsibleState,
	): vscode.TreeItemCollapsibleState {
		if (!this.isEnabled()) {
			return defaultState;
		}
		if (defaultState === vscode.TreeItemCollapsibleState.None) {
			return defaultState;
		}
		const saved = this.stateMap[fsPath];
		if (saved === undefined) {
			return defaultState;
		}
		return saved
			? vscode.TreeItemCollapsibleState.Expanded
			: vscode.TreeItemCollapsibleState.Collapsed;
	}

	public prune(validPaths: Set<string>): void {
		let changed = false;
		for (const key of Object.keys(this.stateMap)) {
			if (!validPaths.has(key)) {
				delete this.stateMap[key];
				changed = true;
			}
		}
		if (changed) {
			this.save();
		}
	}

	public dispose(): void {
		for (const d of this.disposables) {
			d.dispose();
		}
	}

	private isEnabled(): boolean {
		return vscode.workspace
			.getConfiguration('yewindex.view')
			.get('rememberExpandState', true);
	}

	private onExpand(element: T): void {
		if (!this.isEnabled()) {
			return;
		}
		const key = element.fsPath;
		if (key) {
			this.stateMap[key] = true;
			this.save();
		}
	}

	private onCollapse(element: T): void {
		if (!this.isEnabled()) {
			return;
		}
		const key = element.fsPath;
		if (key) {
			this.stateMap[key] = false;
			this.save();
		}
	}

	private load(): Record<string, boolean> {
		const data = this.context.globalState.get<Record<string, boolean>>(this.storageKey);
		return data ?? {};
	}

	private save(): void {
		void this.context.globalState.update(this.storageKey, this.stateMap);
	}
}
