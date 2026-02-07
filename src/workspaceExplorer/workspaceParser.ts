import * as fsp from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import { parse } from 'jsonc-parser';

type ParsedFolderEntry = {
	name?: string;
	path?: string;
	uri?: string;
};

export type WorkspacePreviewModel = {
	workspaceFile: string;
	folders: {
		name?: string;
		raw: string;
		resolved?: string;
		exists?: boolean;
		note?: string;
	}[];
	settings: { key: string; valuePreview: string }[];
	extensions: {
		recommendations: string[];
		unwantedRecommendations: string[];
	};
};

async function pathExists(p: string): Promise<boolean> {
	try {
		await fsp.stat(p);
		return true;
	} catch {
		return false;
	}
}

function truncate(input: string, maxLen: number): string {
	if (input.length <= maxLen) {
		return input;
	}
	return `${input.slice(0, Math.max(0, maxLen - 3))}...`;
}

function safeStringify(value: unknown): string {
	try {
		return JSON.stringify(value);
	} catch {
		return String(value);
	}
}

function asObject(value: unknown): Record<string, unknown> | undefined {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		return undefined;
	}
	return value as Record<string, unknown>;
}

function asStringArray(value: unknown): string[] {
	if (!Array.isArray(value)) {
		return [];
	}
	return value.filter((v) => typeof v === 'string') as string[];
}

function normalizeFolderEntries(foldersValue: unknown): ParsedFolderEntry[] {
	if (!Array.isArray(foldersValue)) {
		return [];
	}

	const out: ParsedFolderEntry[] = [];
	for (const f of foldersValue) {
		if (typeof f === 'string') {
			out.push({ path: f });
			continue;
		}
		const obj = asObject(f);
		if (!obj) {
			continue;
		}
		const name = typeof obj.name === 'string' ? obj.name : undefined;
		const p = typeof obj.path === 'string' ? obj.path : undefined;
		const uri = typeof obj.uri === 'string' ? obj.uri : undefined;
		if (!p && !uri) {
			continue;
		}
		out.push({ name, path: p, uri });
	}
	return out;
}

export async function buildWorkspacePreviewModel(
	workspaceFile: string,
): Promise<WorkspacePreviewModel> {
	const raw = await fsp.readFile(workspaceFile, 'utf8');
	const errors: { error: number; offset: number; length: number }[] = [];

	const data = parse(raw, errors, { allowTrailingComma: true, disallowComments: false }) as unknown;
	const obj = asObject(data) ?? {};

	const workspaceDir = path.dirname(workspaceFile);

	const folderEntries = normalizeFolderEntries(obj.folders);
	const folders: WorkspacePreviewModel['folders'] = [];
	for (const f of folderEntries) {
		if (f.uri) {
			let note: string | undefined;
			let resolved: string | undefined;
			let exists: boolean | undefined;
			try {
				const u = vscode.Uri.parse(f.uri);
				resolved = u.scheme === 'file' ? u.fsPath : undefined;
				if (resolved) {
					exists = await pathExists(resolved);
				} else {
					note = `uri scheme: ${u.scheme}`;
				}
			} catch (e) {
				note = `invalid uri (${String(e)})`;
			}

			folders.push({
				name: f.name,
				raw: f.uri,
				resolved,
				exists,
				note,
			});
			continue;
		}

		const p = f.path ?? '';
		const resolved = path.isAbsolute(p) ? p : path.resolve(workspaceDir, p);
		folders.push({
			name: f.name,
			raw: p,
			resolved,
			exists: await pathExists(resolved),
		});
	}

	const settingsObj = asObject(obj.settings) ?? {};
	const settingsKeys = Object.keys(settingsObj).sort((a, b) => a.localeCompare(b));
	const settings: WorkspacePreviewModel['settings'] = settingsKeys.map((key) => ({
		key,
		valuePreview: truncate(safeStringify(settingsObj[key]), 160),
	}));

	const extObj = asObject(obj.extensions) ?? {};
	const recommendations = asStringArray(extObj.recommendations).sort((a, b) => a.localeCompare(b));
	const unwantedRecommendations = asStringArray(extObj.unwantedRecommendations).sort(
		(a, b) => a.localeCompare(b),
	);

	const model: WorkspacePreviewModel = {
		workspaceFile,
		folders,
		settings,
		extensions: { recommendations, unwantedRecommendations },
	};

	if (errors.length > 0) {
		// Surface a light hint in the preview without breaking usage.
		model.settings.unshift({
			key: '$parseWarning',
			valuePreview: `jsonc-parser reported ${errors.length} issue(s) while parsing`,
		});
	}

	return model;
}
