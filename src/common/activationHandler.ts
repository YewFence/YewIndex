import * as vscode from 'vscode';
import { normalizeFsPath } from './utils';

export class ActivationHandler {
	private lastTreeActivationClick?: { key: string; at: number };

	/**
	 * Get the double click threshold from configuration
	 */
	getDoubleClickMs(): number {
		const cfg = vscode.workspace.getConfiguration('yewindex');
		const raw = cfg.get<unknown>('interaction.doubleClickMs');
		if (typeof raw === 'number' && Number.isFinite(raw)) {
			const ms = Math.floor(raw);
			if (ms >= 150 && ms <= 1000) {
				return ms;
			}
		}
		return 450;
	}

	/**
	 * Check if the current click is a double click based on the key and time threshold
	 */
	isDoubleClick(key: string): boolean {
		const now = Date.now();
		const ms = this.getDoubleClickMs();
		if (this.lastTreeActivationClick && this.lastTreeActivationClick.key === key) {
			if (now - this.lastTreeActivationClick.at <= ms) {
				this.lastTreeActivationClick = undefined;
				return true;
			}
		}
		this.lastTreeActivationClick = { key, at: now };
		return false;
	}

	/**
	 * Create a normalized key for tracking clicks on repository items
	 */
	createRepoKey(repoPath: string): string {
		return `repo:${normalizeFsPath(repoPath)}`;
	}

	/**
	 * Create a normalized key for tracking clicks on workspace items
	 */
	createWorkspaceKey(workspacePath: string): string {
		return `workspace:${normalizeFsPath(workspacePath)}`;
	}
}
