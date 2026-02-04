import * as vscode from 'vscode';

import { buildWorkspacePreviewModel } from './workspaceParser';
import { getWorkspaceItemActivation } from './settings';

export const WORKSPACE_PREVIEW_SCHEME = 'yewindex-workspace-preview';

function decodeWorkspaceFileFromUri(uri: vscode.Uri): string | undefined {
	const params = new URLSearchParams(uri.query);
	const raw = params.get('path');
	if (!raw) {
		return undefined;
	}
	try {
		return decodeURIComponent(raw);
	} catch {
		return raw;
	}
}

function formatFolderLine(input: {
	name?: string;
	raw: string;
	resolved?: string;
	exists?: boolean;
	note?: string;
}): string {
	const namePart = input.name ? `${input.name} - ` : '';
	const resolvedPart = input.resolved ? ` -> ${input.resolved}` : '';
	const existsPart =
		typeof input.exists === 'boolean' ? (input.exists ? ' (exists)' : ' (missing)') : '';
	const notePart = input.note ? ` (${input.note})` : '';
	return `- ${namePart}${input.raw}${resolvedPart}${existsPart}${notePart}`;
}

export class WorkspacePreviewProvider implements vscode.TextDocumentContentProvider {
	private readonly onDidChangeEmitter = new vscode.EventEmitter<vscode.Uri>();
	public readonly onDidChange = this.onDidChangeEmitter.event;

	public refresh(uri: vscode.Uri): void {
		this.onDidChangeEmitter.fire(uri);
	}

	public async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
		const workspaceFile = decodeWorkspaceFileFromUri(uri);
		if (!workspaceFile) {
			return '# Workspace Preview\n\nMissing workspace file path.';
		}

		let model;
		try {
			model = await buildWorkspacePreviewModel(workspaceFile);
		} catch (e) {
			return [
				'# Workspace Preview',
				'',
				`File: ${workspaceFile}`,
				'',
				'Failed to read/parse this workspace file.',
				'',
				'```',
				String(e),
				'```',
			].join('\n');
		}

		const lines: string[] = [];
		lines.push(`# ${vscode.workspace.asRelativePath(model.workspaceFile, false)}`);
		lines.push('');
		lines.push(`Workspace file: ${model.workspaceFile}`);
		lines.push('');

		lines.push(`## Folders (${model.folders.length})`);
		if (model.folders.length === 0) {
			lines.push('');
			lines.push('- (none)');
		} else {
			lines.push('');
			for (const f of model.folders) {
				lines.push(formatFolderLine(f));
			}
		}

		lines.push('');
		lines.push(`## Settings (${model.settings.length})`);
		if (model.settings.length === 0) {
			lines.push('');
			lines.push('- (none)');
		} else {
			lines.push('');
			for (const s of model.settings) {
				lines.push(`- ${s.key}: ${s.valuePreview}`);
			}
		}

		lines.push('');
		lines.push('## Extensions');
		lines.push('');
		lines.push(`### Recommendations (${model.extensions.recommendations.length})`);
		lines.push('');
		if (model.extensions.recommendations.length === 0) {
			lines.push('- (none)');
		} else {
			for (const id of model.extensions.recommendations) {
				lines.push(`- ${id}`);
			}
		}

		lines.push('');
		lines.push(`### Unwanted Recommendations (${model.extensions.unwantedRecommendations.length})`);
		lines.push('');
		if (model.extensions.unwantedRecommendations.length === 0) {
			lines.push('- (none)');
		} else {
			for (const id of model.extensions.unwantedRecommendations) {
				lines.push(`- ${id}`);
			}
		}

		lines.push('');
		lines.push('---');
		lines.push('');
		const activation = getWorkspaceItemActivation();
		if (activation === 'open') {
			lines.push('Tip: click the item in the tree to open this workspace.');
		} else if (activation === 'previewOnly') {
			lines.push('Tip: use the tree item context menu to open this workspace.');
		} else {
			lines.push('Tip: click the item in the tree to preview; double-click to open.');
		}

		return lines.join('\n');
	}
}

export function toWorkspacePreviewUri(workspaceFile: string): vscode.Uri {
	return vscode.Uri.from({
		scheme: WORKSPACE_PREVIEW_SCHEME,
		// Give the virtual document a .md-ish path so VS Code can infer Markdown,
		// and so the tab/association feels like a Markdown preview note.
		path: '/preview.md',
		query: `path=${encodeURIComponent(workspaceFile)}`,
	});
}
