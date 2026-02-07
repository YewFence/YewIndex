import * as path from 'path';
import * as vscode from 'vscode';

export type WorkspaceScanConfig = {
	roots: string[];
	excludeDirNamesLower: Set<string>;
};

export type WorkspacePreviewOpenIn = 'active' | 'beside';

export type WorkspaceItemActivation = 'preview' | 'open' | 'previewOnly';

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
	const trimmed = input.trim();
	if (trimmed.length === 0) {
		return '';
	}
	return path.resolve(trimmed);
}

export function getWorkspaceScanConfig(): WorkspaceScanConfig {
	const cfg = vscode.workspace.getConfiguration('yewindex');

	const roots = (cfg.get<string[]>('workspace.roots', []) ?? [])
		.map(normalizeRoot)
		.filter((p) => p.length > 0);

	const exclude = cfg.get<string[]>('workspace.exclude', DEFAULT_EXCLUDES) ?? DEFAULT_EXCLUDES;
	const excludeDirNamesLower = new Set(
		exclude
			.map((s) => s.trim())
			.filter((s) => s.length > 0)
			.map((s) => s.toLowerCase()),
	);

	return { roots, excludeDirNamesLower };
}

export function getWorkspacePreviewOpenIn(): WorkspacePreviewOpenIn {
	const cfg = vscode.workspace.getConfiguration('yewindex');
	const raw = cfg.get<unknown>('workspace.preview.openIn');
	if (raw === 'beside') {
		return 'beside';
	}
	return 'active';
}

export function getWorkspaceItemActivation(): WorkspaceItemActivation {
	const cfg = vscode.workspace.getConfiguration('yewindex');
	const raw = cfg.get<unknown>('workspace.itemActivation');
	if (raw === 'open') {
		return 'open';
	}
	if (raw === 'previewOnly') {
		return 'previewOnly';
	}
	return 'preview';
}
