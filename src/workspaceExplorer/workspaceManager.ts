import * as vscode from 'vscode';
import { asObject, asString, asNumber, formatLog, type ScanStats } from '../common/utils';
import { ScannedWorkspace, scanWorkspaces } from './workspaceScanner';
import { WorkspaceTreeDataProvider } from './workspaceTreeDataProvider';
import { getWorkspaceScanConfig } from './settings';

const WORKSPACE_CACHE_KEY = 'yewindex.cache.workspaces.v1';
const CACHE_VERSION = 1;
const MAX_CACHE_ITEMS = 1000;
const SCAN_TIMEOUT_MS = 120_000;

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
				this.output.appendLine(formatLog('workspace', `cache hit, loaded ${cached.length} workspaces`));
				this.treeDataProvider.setState({ roots: config.roots, workspaces: cached });
				this.treeDataProvider.refresh();
			} else {
				this.output.appendLine(formatLog('workspace', 'cache miss'));
			}
		}

		this.workspaceScanCts?.cancel();
		this.workspaceScanCts?.dispose();
		this.workspaceScanCts = new vscode.CancellationTokenSource();
		const cts = this.workspaceScanCts;
		void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingWorkspaces', true);
		void vscode.commands.executeCommand('setContext', 'yewindex.workspace.isEmpty', false);
		const startedAt = Date.now();
		const stats: ScanStats = { dirsScanned: 0, errorCount: 0, timedOut: false };

		this.output.appendLine(formatLog('workspace',
			`scan started (${origin}), roots: ${JSON.stringify(config.roots)}`));

		let workspaces: ScannedWorkspace[];
		try {
			workspaces = await vscode.window.withProgress(
				{
					location: { viewId: 'yewindex.workspaceExplorer' },
					title: 'YewIndex',
					cancellable: true,
				},
				async (progress, token) => {
					const d = token.onCancellationRequested(() => cts.cancel());
					try {
						progress.report({ message: vscode.l10n.t('Scanning workspaces...') });
						const deadline = Date.now() + SCAN_TIMEOUT_MS;
						return await scanWorkspaces(config, this.output, cts.token, progress, stats, deadline);
					} finally {
						d.dispose();
					}
				},
			);
		} catch (e) {
			this.output.appendLine(formatLog('workspace', `scan failed: ${String(e)}`));
			void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingWorkspaces', false);
			this.treeDataProvider.refresh();
			void vscode.window.showWarningMessage(
				vscode.l10n.t('Workspace scan failed. Check "YewIndex" output for details.')
			);
			return;
		}

		if (this.workspaceScanCts !== cts) {
			return;
		}

		if (cts.token.isCancellationRequested) {
			this.output.appendLine(formatLog('workspace', 'refresh cancelled (keeping previous results)'));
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

		const elapsed = Date.now() - startedAt;
		const parts = [`${workspaces.length} workspaces`, `${stats.dirsScanned} dirs scanned`];
		if (stats.errorCount > 0) { parts.push(`${stats.errorCount} errors`); }
		if (stats.timedOut) { parts.push('TIMED OUT'); }
		parts.push(`${elapsed}ms`);
		this.output.appendLine(formatLog('workspace', `scan finished: ${parts.join(', ')}`));

		if (stats.errorCount > 0) {
			void vscode.window.showWarningMessage(
				vscode.l10n.t('Workspace scan completed with {0} error(s). Check "YewIndex" output for details.', stats.errorCount)
			);
		}
		if (stats.timedOut) {
			void vscode.window.showWarningMessage(
				vscode.l10n.t('Workspace scan timed out. Showing partial results ({0} workspaces found).', workspaces.length)
			);
		}
	}
}
