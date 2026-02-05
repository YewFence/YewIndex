import * as vscode from 'vscode';
import * as path from 'path';
import { asObject, asString, asNumber, normalizeFsPath } from '../common/utils';
import { RecentTreeDataProvider, RecentEntry, RecentKind } from './recentTreeDataProvider';

const RECENT_CACHE_KEY = 'yewindex.recents.v1';
const CACHE_VERSION = 1;

export class RecentManager {
	constructor(
		private readonly context: vscode.ExtensionContext,
		private readonly treeDataProvider: RecentTreeDataProvider,
		private readonly treeView: vscode.TreeView<vscode.TreeItem>
	) {}

	private asRecentKind(value: unknown): RecentKind | undefined {
		return value === 'repo' || value === 'workspace' ? value : undefined;
	}

	private sanitizeRecentArray(value: unknown): RecentEntry[] {
		if (!Array.isArray(value)) {
			return [];
		}
		const out: RecentEntry[] = [];
		for (const item of value) {
			const obj = asObject(item);
			if (!obj) {
				continue;
			}
			const kind = this.asRecentKind(obj.kind);
			const fsPath = asString(obj.fsPath);
			const displayName = asString(obj.displayName);
			const lastOpenedAt = asNumber(obj.lastOpenedAt);
			if (!kind || !fsPath || !displayName || !lastOpenedAt) {
				continue;
			}
			out.push({ kind, fsPath, displayName, lastOpenedAt });
		}
		return out;
	}

	private getRecentMaxItems(): number {
		const cfg = vscode.workspace.getConfiguration('yewindex');
		const raw = cfg.get<unknown>('recent.maxItems');
		if (typeof raw === 'number' && Number.isFinite(raw)) {
			const n = Math.floor(raw);
			if (n >= 1 && n <= 200) {
				return n;
			}
		}
		return 30;
	}

	public loadRecents(): RecentEntry[] {
		const raw = this.context.globalState.get<unknown>(RECENT_CACHE_KEY);
		const obj = asObject(raw);
		if (!obj) {
			return [];
		}
		if (asNumber(obj.version) !== CACHE_VERSION) {
			return [];
		}
		const data = asObject(obj.data);
		if (!data) {
			return [];
		}
		const entries = this.sanitizeRecentArray(data.entries);
		entries.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
		return entries;
	}

	private async saveRecents(entries: RecentEntry[]): Promise<void> {
		await this.context.globalState.update(RECENT_CACHE_KEY, {
			version: CACHE_VERSION,
			updatedAt: Date.now(),
			data: { entries },
		});
	}

	private toDisplayName(kind: RecentKind, fsPath: string): string {
		const base = path.basename(fsPath);
		if (kind === 'workspace') {
			if (base.toLowerCase().endsWith('.code-workspace')) {
				return base.slice(0, -'.code-workspace'.length) || base;
			}
			return base || fsPath;
		}
		return base || fsPath;
	}

	public async recordRecent(kind: RecentKind, fsPath: string): Promise<void> {
		if (!fsPath) {
			return;
		}
		const now = Date.now();
		const norm = normalizeFsPath(fsPath);
		const maxItems = this.getRecentMaxItems();
		const current = this.treeDataProvider.getEntries();
		const kept = current.filter((e) => normalizeFsPath(e.fsPath) !== norm);
		const next: RecentEntry[] = [
			{
				kind,
				fsPath,
				displayName: this.toDisplayName(kind, fsPath),
				lastOpenedAt: now,
			},
			...kept,
		].slice(0, maxItems);
		
		this.updateTree(next);
		await this.saveRecents(next);
	}

	public async removeRecent(fsPath: string): Promise<void> {
		const norm = normalizeFsPath(fsPath);
		const next = this.treeDataProvider.getEntries().filter((e) => normalizeFsPath(e.fsPath) !== norm);
		this.updateTree(next);
		await this.saveRecents(next);
	}

	public async clearRecents(): Promise<void> {
		this.updateTree([]);
		await this.saveRecents([]);
	}

	private updateTree(entries: RecentEntry[]) {
		this.treeDataProvider.setEntries(entries);
		this.treeView.message = entries.length === 0 ? vscode.l10n.t('No recent entries yet.') : undefined;
		this.treeDataProvider.refresh();
	}
}
