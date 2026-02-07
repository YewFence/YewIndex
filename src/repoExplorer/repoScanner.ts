import * as fsp from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';

import type { RepoScanConfig } from './settings';
import { fileExists, formatLog, type ScanStats } from '../common/utils';

export type ScannedRepo = {
	repoRoot: string;
	scanRoot: string;
	displayName: string;
	gitDir?: string;
};

type QueueEntry = {
	dir: string;
	scanRoot: string;
};

async function tryParseGitdirFromDotGitFile(
	dotGitFilePath: string,
	repoRoot: string,
	output: vscode.OutputChannel,
): Promise<string | undefined> {
	let raw: string;
	try {
		raw = await fsp.readFile(dotGitFilePath, 'utf8');
	} catch (e) {
		output.appendLine(formatLog('repo', `failed to read .git file: ${dotGitFilePath} (${String(e)})`));
		return undefined;
	}

	const firstLine = raw.split(/\r?\n/)[0] ?? '';
	const match = /^\s*gitdir:\s*(.+?)\s*$/i.exec(firstLine);
	if (!match) {
		output.appendLine(formatLog('repo', `unrecognized .git file format: ${dotGitFilePath}`));
		return undefined;
	}

	const gitdirRaw = match[1] ?? '';
	const resolved = path.isAbsolute(gitdirRaw)
		? gitdirRaw
		: path.resolve(repoRoot, gitdirRaw);

	if (!(await fileExists(resolved))) {
		output.appendLine(formatLog('repo', `gitdir does not exist (still treating as repo): ${resolved}`));
	}

	return resolved;
}

export async function scanRepositories(
	config: RepoScanConfig,
	output: vscode.OutputChannel,
	token: vscode.CancellationToken,
	progress: vscode.Progress<{ message?: string }>,
	stats: ScanStats,
	deadlineMs?: number,
): Promise<ScannedRepo[]> {
	const reposByRoot = new Map<string, ScannedRepo>();
	const queue: QueueEntry[] = [];

	for (const root of config.roots) {
		if (token.isCancellationRequested) {
			break;
		}
		if (!(await fileExists(root))) {
			output.appendLine(formatLog('repo', `scan root does not exist: ${root}`));
			continue;
		}
		queue.push({ dir: root, scanRoot: root });
	}

	let steps = 0;
	while (queue.length > 0) {
		if (token.isCancellationRequested) {
			output.appendLine(formatLog('repo', 'scan cancelled'));
			break;
		}

		const next = queue.shift();
		if (!next) {
			break;
		}

		steps += 1;
		stats.dirsScanned = steps;
		if (steps % 50 === 0) {
			progress.report({ message: vscode.l10n.t('Scanning... ({0} repos)', reposByRoot.size) });
			// Yield back to the extension host to avoid UI stutters.
			await new Promise((r) => setTimeout(r, 0));
			if (deadlineMs && Date.now() > deadlineMs) {
				stats.timedOut = true;
				output.appendLine(formatLog('repo', `scan timed out, returning ${reposByRoot.size} partial results`));
				break;
			}
		}

		let dirents;
		try {
			dirents = await fsp.readdir(next.dir, { withFileTypes: true });
		} catch (e) {
			stats.errorCount++;
			output.appendLine(formatLog('repo', `failed to read dir: ${next.dir} (${String(e)})`));
			continue;
		}

		const dotGit = dirents.find((d) => d.name === '.git');
		if (dotGit && (dotGit.isDirectory() || dotGit.isFile())) {
			const repoRoot = next.dir;
			const displayName = path.basename(repoRoot) || repoRoot;
			let gitDir: string | undefined;

			if (dotGit.isDirectory()) {
				gitDir = path.join(repoRoot, '.git');
			} else {
				gitDir = await tryParseGitdirFromDotGitFile(
					path.join(repoRoot, '.git'),
					repoRoot,
					output,
				);
			}

			reposByRoot.set(repoRoot, { repoRoot, scanRoot: next.scanRoot, displayName, gitDir });

			if (!config.showNested) {
				continue;
			}
		}

		for (const d of dirents) {
			if (!d.isDirectory()) {
				continue;
			}

			const name = d.name;
			if (name === '.git') {
				continue;
			}

			if (config.excludeDirNamesLower.has(name.toLowerCase())) {
				continue;
			}

			queue.push({ dir: path.join(next.dir, name), scanRoot: next.scanRoot });
		}
	}

	return Array.from(reposByRoot.values());
}
