import * as vscode from 'vscode';
import {
	toWorkspacePreviewUri,
	WorkspacePreviewProvider,
	WORKSPACE_PREVIEW_SCHEME,
} from './workspacePreviewProvider';
import { getWorkspacePreviewOpenIn } from './settings';

export class WorkspacePreviewManager {
	private didWarnPreviewDisabled = false;
	private workspacePreviewProvider: WorkspacePreviewProvider;

	constructor(
		private context: vscode.ExtensionContext,
		private output: vscode.OutputChannel,
	) {
		this.workspacePreviewProvider = new WorkspacePreviewProvider();
	}

	/**
	 * Register the workspace preview text document content provider
	 */
	registerProvider(): void {
		this.context.subscriptions.push(
			vscode.workspace.registerTextDocumentContentProvider(
				WORKSPACE_PREVIEW_SCHEME,
				this.workspacePreviewProvider,
			),
		);
	}

	/**
	 * Register the preview workspace command
	 */
	registerPreviewCommand(): vscode.Disposable {
		return vscode.commands.registerCommand(
			'yewindex.previewWorkspace',
			async (workspaceFilePath: string) => {
				if (!workspaceFilePath || typeof workspaceFilePath !== 'string') {
					return;
				}

				this.warnIfPreviewDisabled();

				const previewUri = toWorkspacePreviewUri(workspaceFilePath);
				const doc = await vscode.workspace.openTextDocument(previewUri);
				const mdDoc = await vscode.languages.setTextDocumentLanguage(doc, 'markdown');

				const openIn = getWorkspacePreviewOpenIn();
				const viewColumn =
					openIn === 'beside' ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active;

				await vscode.window.showTextDocument(mdDoc, {
					preview: true,
					viewColumn,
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
			'[workspace-preview] workbench.editor.enablePreview is disabled; VS Code will not reuse/auto-close preview tabs even when we open with preview: true.',
		);
		this.output.appendLine(
			"[workspace-preview] Tip: Enable it in Settings (Workbench > Editor: Enable Preview) to get 'preview tab' behavior.",
		);
	}
}
