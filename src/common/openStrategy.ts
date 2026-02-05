import * as vscode from 'vscode';
import { RecentManager } from '../recentExplorer/recentManager';
import type { RecentKind } from '../recentExplorer/recentTreeDataProvider';
import { asObject, asString } from './utils';

export type OpenTargetWindow = 'auto' | 'newWindow' | 'currentWindow';

function asOpenTargetWindow(value: unknown): OpenTargetWindow | undefined {
	return value === 'auto' || value === 'newWindow' || value === 'currentWindow' ? value : undefined;
}

export class OpenStrategyManager {
	constructor(private recentManager: RecentManager) {}

	/**
	 * Get the configured target window strategy
	 */
	getOpenTargetWindow(): OpenTargetWindow {
		const cfg = vscode.workspace.getConfiguration('yewindex');
		const raw = cfg.get<unknown>('open.targetWindow');
		// Default preserves previous behavior: always open in a new window.
		return asOpenTargetWindow(raw) ?? 'newWindow';
	}

	/**
	 * Sync the open target window context for VS Code UI
	 */
	syncOpenTargetWindowContext(): void {
		void vscode.commands.executeCommand('setContext', 'yewindex.openTargetWindow', this.getOpenTargetWindow());
	}

	/**
	 * Open a folder or workspace file with the specified target window strategy
	 */
	async openFsPath(kind: RecentKind, fsPath: string, target: OpenTargetWindow): Promise<void> {
		if (!fsPath) {
			return;
		}
		await this.recentManager.recordRecent(kind, fsPath);
		const uri = vscode.Uri.file(fsPath);
		const opts = this.openFolderOptionsForTarget(target);
		if (opts) {
			await vscode.commands.executeCommand('vscode.openFolder', uri, opts);
			return;
		}
		await vscode.commands.executeCommand('vscode.openFolder', uri);
	}

	/**
	 * Infer the kind (repo or workspace) from the fsPath
	 */
	inferKindForOpen(arg: unknown, fsPath: string): RecentKind {
		const obj = asObject(arg);
		const kindVal = obj?.kind || obj?.recentKind;
		if (kindVal === 'repo' || kindVal === 'workspace') {
			return kindVal as RecentKind;
		}
		if (fsPath.toLowerCase().endsWith('.code-workspace')) {
			return 'workspace';
		}
		return 'repo';
	}

	private openFolderOptionsForTarget(target: OpenTargetWindow): { forceNewWindow?: boolean; forceReuseWindow?: boolean } | undefined {
		if (target === 'newWindow') {
			return { forceNewWindow: true };
		}
		if (target === 'currentWindow') {
			return { forceReuseWindow: true };
		}
		return undefined;
	}
}
