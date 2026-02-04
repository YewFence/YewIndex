import * as path from 'path';
import * as vscode from 'vscode';

export type RepoScanConfig = {
	roots: string[];
	excludeDirNamesLower: Set<string>;
	showNested: boolean;
};

export type RepoItemActivation = 'singleClick' | 'doubleClick';

const DEFAULT_EXCLUDES = [
	'.git',
	'node_modules',
	'.venv',
	'.mypy_cache',
	'.pytest_cache',
	'dist',
	'out',
	'build',
	'target',
];

function normalizeRoot(input: string): string {
	// Prefer a stable absolute path for scanning.
	const trimmed = input.trim();
	if (trimmed.length === 0) {
		return '';
	}
	return path.resolve(trimmed);
}

export function getRepoScanConfig(): RepoScanConfig {
	const cfg = vscode.workspace.getConfiguration('yewindex');

	const roots = (cfg.get<string[]>('repo.roots', []) ?? [])
		.map(normalizeRoot)
		.filter((p) => p.length > 0);

	const exclude = cfg.get<string[]>('repo.exclude', DEFAULT_EXCLUDES) ?? DEFAULT_EXCLUDES;
	const excludeDirNamesLower = new Set(
		exclude
			.map((s) => s.trim())
			.filter((s) => s.length > 0)
			.map((s) => s.toLowerCase()),
	);

	const showNested = cfg.get<boolean>('repo.showNested', false) ?? false;

	return { roots, excludeDirNamesLower, showNested };
}

export function getRepoItemActivation(): RepoItemActivation {
	const cfg = vscode.workspace.getConfiguration('yewindex');
	const raw = cfg.get<unknown>('repo.itemActivation');
	return raw === 'doubleClick' ? 'doubleClick' : 'singleClick';
}
