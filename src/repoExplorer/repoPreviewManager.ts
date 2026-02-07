import * as path from 'path';
import * as vscode from 'vscode';

import { getRepoItemActivation } from './settings';

export const REPO_PREVIEW_SCHEME = 'yewindex-repo-preview';

const README_PATTERN = /^readme(\.(md|txt|rst))?$/i;

function decodeRepoPathFromUri(uri: vscode.Uri): string | undefined {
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

function toRepoPreviewUri(repoPath: string): vscode.Uri {
	return vscode.Uri.from({
		scheme: REPO_PREVIEW_SCHEME,
		path: '/preview.md',
		query: `path=${encodeURIComponent(repoPath)}`,
	});
}

async function findReadme(repoPath: string): Promise<string | undefined> {
	const dirUri = vscode.Uri.file(repoPath);
	let entries: [string, vscode.FileType][];
	try {
		entries = await vscode.workspace.fs.readDirectory(dirUri);
	} catch {
		return undefined;
	}
	for (const [name, type] of entries) {
		if (type === vscode.FileType.File && README_PATTERN.test(name)) {
			return path.join(repoPath, name);
		}
	}
	return undefined;
}

class RepoFallbackPreviewProvider implements vscode.TextDocumentContentProvider {
	private readonly onDidChangeEmitter = new vscode.EventEmitter<vscode.Uri>();
	public readonly onDidChange = this.onDidChangeEmitter.event;

	public async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
		const repoPath = decodeRepoPathFromUri(uri);
		if (!repoPath) {
			return `# ${vscode.l10n.t('Repository Preview')}\n\n${vscode.l10n.t('Missing repository path.')}`;
		}

		const repoName = path.basename(repoPath) || repoPath;

		const lines: string[] = [];
		lines.push(`# ${repoName}`);
		lines.push('');
		lines.push(vscode.l10n.t('Repository path: {0}', repoPath));
		lines.push('');
		lines.push('---');
		lines.push('');
		lines.push(vscode.l10n.t('This repository does not have a README file.'));
		lines.push('');
		lines.push(vscode.l10n.t('Open the repository to explore its contents.'));

		const activation = getRepoItemActivation();
		if (activation === 'doubleClick') {
			lines.push('');
			lines.push('---');
			lines.push('');
			lines.push(vscode.l10n.t('Tip: double-click the item in the tree to open this repository.'));
		}

		return lines.join('\n');
	}
}

export class RepoPreviewManager {
	private didWarnPreviewDisabled = false;
	private fallbackProvider: RepoFallbackPreviewProvider;

	constructor(
		private context: vscode.ExtensionContext,
		private output: vscode.OutputChannel,
	) {
		this.fallbackProvider = new RepoFallbackPreviewProvider();
	}

	registerProvider(): void {
		this.context.subscriptions.push(
			vscode.workspace.registerTextDocumentContentProvider(
				REPO_PREVIEW_SCHEME,
				this.fallbackProvider,
			),
		);
	}

	registerPreviewCommand(): vscode.Disposable {
		return vscode.commands.registerCommand(
			'yewindex.previewRepository',
			async (repoPath: string) => {
				if (!repoPath || typeof repoPath !== 'string') {
					return;
				}

				this.warnIfPreviewDisabled();

				const readmePath = await findReadme(repoPath);
				if (readmePath) {
					const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(readmePath));
					await vscode.window.showTextDocument(doc, {
						preview: true,
						viewColumn: vscode.ViewColumn.Active,
						preserveFocus: true,
					});
					return;
				}

				const previewUri = toRepoPreviewUri(repoPath);
				const doc = await vscode.workspace.openTextDocument(previewUri);
				const mdDoc = await vscode.languages.setTextDocumentLanguage(doc, 'markdown');
				await vscode.window.showTextDocument(mdDoc, {
					preview: true,
					viewColumn: vscode.ViewColumn.Active,
					preserveFocus: true,
				});
			},
		);
	}

	private warnIfPreviewDisabled(): void {
		if (this.didWarnPreviewDisabled) {
			return;
		}
		const enabled =
			vscode.workspace.getConfiguration('workbench.editor').get<boolean>('enablePreview', true) ??
			true;
		if (enabled) {
			return;
		}
		this.didWarnPreviewDisabled = true;
		this.output.appendLine(
			'[repo-preview] workbench.editor.enablePreview is disabled; VS Code will not reuse/auto-close preview tabs even when we open with preview: true.',
		);
		this.output.appendLine(
			"[repo-preview] Tip: Enable it in Settings (Workbench > Editor: Enable Preview) to get 'preview tab' behavior.",
		);
	}
}
