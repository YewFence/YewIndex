import * as vscode from 'vscode';
import { asObject, asString, asNumber } from '../common/utils';
import { ScannedWorkspace, scanWorkspaces } from './workspaceScanner';
import { WorkspaceTreeDataProvider } from './workspaceTreeDataProvider';
import { getWorkspaceScanConfig } from './settings';

const WORKSPACE_CACHE_KEY = 'yewindex.cache.workspaces.v1';
const CACHE_VERSION = 1;
const MAX_CACHE_ITEMS = 1000;

export class WorkspaceManager {
	private workspaceScanCts: vscode.CancellationTokenSource | undefined;

	constructor(
		private readonly context: vscode.ExtensionContext,
		private readonly treeDataProvider: WorkspaceTreeDataProvider,
		private readonly output: vscode.OutputChannel
	) {}

	private sanitizeWorkspaceArray(value: unknown): ScannedWorkspace[] {
		if (!Array.isArray(value)) {
			return [];
		}
		const out: ScannedWorkspace[] = [];
		for (const item of value) {
			const obj = asObject(item);
			if (!obj) {
				continue;
			}
			const workspaceFile = asString(obj.workspaceFile);
			const scanRoot = asString(obj.scanRoot);
			const displayName = asString(obj.displayName);
			if (!workspaceFile || !scanRoot || !displayName) {
				continue;
			}
			out.push({ workspaceFile, scanRoot, displayName });
		}
		return out;
	}

	private workspaceConfigSignature(config: { roots: string[]; excludeDirNamesLower: Set<string> }): string {
		const roots = [...config.roots].map((r) => r.trim()).filter((r) => r.length > 0).sort();
		const exclude = Array.from(config.excludeDirNamesLower).sort();
		return JSON.stringify({ roots, exclude });
	}

	private loadCachedWorkspaces(signature: string): ScannedWorkspace[] | undefined {
		const raw = this.context.globalState.get<unknown>(WORKSPACE_CACHE_KEY);
		const obj = asObject(raw);
		if (!obj) {
			return undefined;
		}
		if (asNumber(obj.version) !== CACHE_VERSION) {
			return undefined;
		}
		if (asString(obj.signature) !== signature) {
			return undefined;
		}
		const data = asObject(obj.data);
		if (!data) {
			return undefined;
		}
		return this.sanitizeWorkspaceArray(data.workspaces);
	}

	private async saveCachedWorkspaces(signature: string, workspaces: ScannedWorkspace[]): Promise<void> {
		// 限制缓存条目数量以防止内存占用过大
		const cachedWorkspaces = workspaces.length > MAX_CACHE_ITEMS ? workspaces.slice(0, MAX_CACHE_ITEMS) : workspaces;
		await this.context.globalState.update(WORKSPACE_CACHE_KEY, {
			version: CACHE_VERSION,
			signature,
			updatedAt: Date.now(),
			data: { workspaces: cachedWorkspaces },
		});
	}

	public async syncHasRootsContext(): Promise<void> {
		const config = getWorkspaceScanConfig();
		await vscode.commands.executeCommand('setContext', 'yewindex.workspace.hasRoots', config.roots.length > 0);
	}

	public cancelScan(): void {
		this.workspaceScanCts?.cancel();
	}

	public loadFromCache(): void {
		const config = getWorkspaceScanConfig();
		if (config.roots.length === 0) {
			void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingWorkspaces', false);
			void vscode.commands.executeCommand('setContext', 'yewindex.workspace.isEmpty', true);
			this.treeDataProvider.setState({ roots: [], workspaces: [] });
			this.treeDataProvider.refresh();
			return;
		}
		const signature = this.workspaceConfigSignature(config);
		const cached = this.loadCachedWorkspaces(signature);
		if (cached) {
			this.treeDataProvider.setState({ roots: config.roots, workspaces: cached });
			void vscode.commands.executeCommand('setContext', 'yewindex.workspace.isEmpty', cached.length === 0);
		}
		this.treeDataProvider.refresh();
		void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingWorkspaces', false);
	}

	public async scan(origin: 'auto' | 'manual'): Promise<void> {
		const config = getWorkspaceScanConfig();
		if (config.roots.length === 0) {
			this.workspaceScanCts?.cancel();
			this.workspaceScanCts?.dispose();
			this.workspaceScanCts = undefined;
			void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingWorkspaces', false);
			void vscode.commands.executeCommand('setContext', 'yewindex.workspace.isEmpty', true);
			this.treeDataProvider.setState({ roots: [], workspaces: [] });
			this.treeDataProvider.refresh();
			return;
		}

		const signature = this.workspaceConfigSignature(config);
		if (origin === 'auto') {
			const cached = this.loadCachedWorkspaces(signature);
			if (cached) {
				this.treeDataProvider.setState({ roots: config.roots, workspaces: cached });
				this.treeDataProvider.refresh();
			}
		}

		this.workspaceScanCts?.cancel();
		this.workspaceScanCts?.dispose();
		this.workspaceScanCts = new vscode.CancellationTokenSource();
		const cts = this.workspaceScanCts;
		void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingWorkspaces', true);
		void vscode.commands.executeCommand('setContext', 'yewindex.workspace.isEmpty', false);
		const startedAt = Date.now();

		const workspaces = await vscode.window.withProgress(
			{
				location: { viewId: 'yewindex.workspaceExplorer' },
				title: 'YewIndex',
				cancellable: true,
			},
			async (progress, token) => {
				const d = token.onCancellationRequested(() => cts.cancel());
				try {
					progress.report({ message: vscode.l10n.t('Scanning workspaces...') });
					return await scanWorkspaces(config, this.output, cts.token, progress);
				} finally {
					d.dispose();
				}
			},
		);

		if (this.workspaceScanCts !== cts) {
			return;
		}

		if (cts.token.isCancellationRequested) {
			this.output.appendLine('[workspace] refresh cancelled (keeping previous results)');
			this.treeDataProvider.refresh();
			void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingWorkspaces', false);
			return;
		}

		this.treeDataProvider.setState({ roots: config.roots, workspaces });
		void vscode.commands.executeCommand(
			'setContext',
			'yewindex.workspace.isEmpty',
			workspaces.length === 0,
		);
		this.treeDataProvider.refresh();
		void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingWorkspaces', false);
		await this.saveCachedWorkspaces(signature, workspaces);

		this.output.appendLine(
			`[workspace] scan finished: ${workspaces.length} workspaces, ${
				Date.now() - startedAt
			}ms`,
		);
	}
}
