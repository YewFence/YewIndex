import * as fsp from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';

import type { WorkspaceScanConfig } from './settings';
import { fileExists } from '../common/utils';

export type ScannedWorkspace = {
	workspaceFile: string;
	scanRoot: string;
	displayName: string;
};

type QueueEntry = {
	dir: string;
	scanRoot: string;
};

export async function scanWorkspaces(
	config: WorkspaceScanConfig,
	output: vscode.OutputChannel,
	token: vscode.CancellationToken,
	progress: vscode.Progress<{ message?: string }>,
): Promise<ScannedWorkspace[]> {
	const workspacesByFile = new Map<string, ScannedWorkspace>();
	const queue: QueueEntry[] = [];

	for (const root of config.roots) {
		if (token.isCancellationRequested) {
			break;
		}
		if (!(await fileExists(root))) {
			output.appendLine(`[workspace] scan root does not exist: ${root}`);
			continue;
		}
		queue.push({ dir: root, scanRoot: root });
	}

	let steps = 0;
	while (queue.length > 0) {
		if (token.isCancellationRequested) {
			output.appendLine('[workspace] scan cancelled');
			break;
		}

		const next = queue.shift();
		if (!next) {
			break;
		}

		steps += 1;
		if (steps % 50 === 0) {
			progress.report({ message: vscode.l10n.t('Scanning... ({0} workspaces)', workspacesByFile.size) });
			await new Promise((r) => setTimeout(r, 0));
		}

		let dirents;
		try {
			dirents = await fsp.readdir(next.dir, { withFileTypes: true });
		} catch (e) {
			output.appendLine(`[workspace] failed to read dir: ${next.dir} (${String(e)})`);
			continue;
		}

		for (const d of dirents) {
			const name = d.name;

			if (d.isFile() && name.toLowerCase().endsWith('.code-workspace')) {
				const workspaceFile = path.join(next.dir, name);
				const displayName = path.basename(name, '.code-workspace') || name;
				workspacesByFile.set(workspaceFile, {
					workspaceFile,
					scanRoot: next.scanRoot,
					displayName,
				});
				continue;
			}

			if (!d.isDirectory()) {
				continue;
			}

			if (config.excludeDirNamesLower.has(name.toLowerCase())) {
				continue;
			}

			queue.push({ dir: path.join(next.dir, name), scanRoot: next.scanRoot });
		}
	}

	return Array.from(workspacesByFile.values());
}
