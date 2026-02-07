import * as vscode from 'vscode';
import { asObject, asString, asNumber, formatLog, type ScanStats } from '../common/utils';
import { ScannedRepo, scanRepositories } from './repoScanner';
import { RepoTreeDataProvider } from './repoTreeDataProvider';
import { getRepoScanConfig } from './settings';

const REPO_CACHE_KEY = 'yewindex.cache.repos.v1';
const CACHE_VERSION = 1;
const MAX_CACHE_ITEMS = 1000;
const SCAN_TIMEOUT_MS = 120_000;

export class RepoManager {
	private repoScanCts: vscode.CancellationTokenSource | undefined;

	constructor(
		private readonly context: vscode.ExtensionContext,
		private readonly treeDataProvider: RepoTreeDataProvider,
		private readonly output: vscode.OutputChannel
	) {}

	private sanitizeRepoArray(value: unknown): ScannedRepo[] {
		if (!Array.isArray(value)) {
			return [];
		}
		const out: ScannedRepo[] = [];
		for (const item of value) {
			const obj = asObject(item);
			if (!obj) {
				continue;
			}
			const repoRoot = asString(obj.repoRoot);
			const scanRoot = asString(obj.scanRoot);
			const displayName = asString(obj.displayName);
			if (!repoRoot || !scanRoot || !displayName) {
				continue;
			}
			const gitDir = asString(obj.gitDir);
			out.push({ repoRoot, scanRoot, displayName, gitDir });
		}
		return out;
	}

	private repoConfigSignature(config: { roots: string[]; showNested: boolean; excludeDirNamesLower: Set<string> }): string {
		const roots = [...config.roots].map((r) => r.trim()).filter((r) => r.length > 0).sort();
		const exclude = Array.from(config.excludeDirNamesLower).sort();
		return JSON.stringify({ roots, showNested: config.showNested, exclude });
	}

	private loadCachedRepos(signature: string): ScannedRepo[] | undefined {
		const raw = this.context.globalState.get<unknown>(REPO_CACHE_KEY);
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
		return this.sanitizeRepoArray(data.repos);
	}

	private async saveCachedRepos(signature: string, repos: ScannedRepo[]): Promise<void> {
		// 限制缓存条目数量以防止内存占用过大
		const cachedRepos = repos.length > MAX_CACHE_ITEMS ? repos.slice(0, MAX_CACHE_ITEMS) : repos;
		await this.context.globalState.update(REPO_CACHE_KEY, {
			version: CACHE_VERSION,
			signature,
			updatedAt: Date.now(),
			data: { repos: cachedRepos },
		});
	}

	public async syncHasRootsContext(): Promise<void> {
		const config = getRepoScanConfig();
		await vscode.commands.executeCommand('setContext', 'yewindex.repo.hasRoots', config.roots.length > 0);
	}

	public cancelScan(): void {
		this.repoScanCts?.cancel();
	}

	public loadFromCache(): void {
		const config = getRepoScanConfig();
		if (config.roots.length === 0) {
			void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingRepos', false);
			void vscode.commands.executeCommand('setContext', 'yewindex.repo.isEmpty', true);
			this.treeDataProvider.setState({ roots: [], repos: [] });
			this.treeDataProvider.refresh();
			return;
		}
		const signature = this.repoConfigSignature(config);
		const cached = this.loadCachedRepos(signature);
		if (cached) {
			this.treeDataProvider.setState({ roots: config.roots, repos: cached });
			void vscode.commands.executeCommand('setContext', 'yewindex.repo.isEmpty', cached.length === 0);
		}
		this.treeDataProvider.refresh();
		void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingRepos', false);
	}

	public async scan(origin: 'auto' | 'manual'): Promise<void> {
		const config = getRepoScanConfig();
		if (config.roots.length === 0) {
			this.repoScanCts?.cancel();
			this.repoScanCts?.dispose();
			this.repoScanCts = undefined;
			void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingRepos', false);
			void vscode.commands.executeCommand('setContext', 'yewindex.repo.isEmpty', true);
			this.treeDataProvider.setState({ roots: [], repos: [] });
			this.treeDataProvider.refresh();
			return;
		}

		const signature = this.repoConfigSignature(config);
		if (origin === 'auto') {
			const cached = this.loadCachedRepos(signature);
			if (cached) {
				this.output.appendLine(formatLog('repo', `cache hit, loaded ${cached.length} repos`));
				this.treeDataProvider.setState({ roots: config.roots, repos: cached });
				this.treeDataProvider.refresh();
			} else {
				this.output.appendLine(formatLog('repo', 'cache miss'));
			}
		}

		this.repoScanCts?.cancel();
		this.repoScanCts?.dispose();
		this.repoScanCts = new vscode.CancellationTokenSource();
		const cts = this.repoScanCts;
		void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingRepos', true);
		void vscode.commands.executeCommand('setContext', 'yewindex.repo.isEmpty', false);
		const startedAt = Date.now();
		const stats: ScanStats = { dirsScanned: 0, errorCount: 0, timedOut: false };

		this.output.appendLine(formatLog('repo',
			`scan started (${origin}), roots: ${JSON.stringify(config.roots)}`));

		let repos: ScannedRepo[];
		try {
			repos = await vscode.window.withProgress(
				{
					location: { viewId: 'yewindex.repoExplorer' },
					title: 'YewIndex',
					cancellable: true,
				},
				async (progress, token) => {
					const d = token.onCancellationRequested(() => cts.cancel());
					try {
						progress.report({ message: vscode.l10n.t('Scanning repositories...') });
						const deadline = Date.now() + SCAN_TIMEOUT_MS;
						return await scanRepositories(config, this.output, cts.token, progress, stats, deadline);
					} finally {
						d.dispose();
					}
				},
			);
		} catch (e) {
			this.output.appendLine(formatLog('repo', `scan failed: ${String(e)}`));
			void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingRepos', false);
			this.treeDataProvider.refresh();
			void vscode.window.showWarningMessage(
				vscode.l10n.t('Repository scan failed. Check "YewIndex" output for details.')
			);
			return;
		}

		if (this.repoScanCts !== cts) {
			return;
		}

		if (cts.token.isCancellationRequested) {
			this.output.appendLine(formatLog('repo', 'refresh cancelled (keeping previous results)'));
			this.treeDataProvider.refresh();
			void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingRepos', false);
			return;
		}

		this.treeDataProvider.setState({ roots: config.roots, repos });
		void vscode.commands.executeCommand('setContext', 'yewindex.repo.isEmpty', repos.length === 0);
		this.treeDataProvider.refresh();
		void vscode.commands.executeCommand('setContext', 'yewindex.isRefreshingRepos', false);
		await this.saveCachedRepos(signature, repos);

		const elapsed = Date.now() - startedAt;
		const parts = [`${repos.length} repos`, `${stats.dirsScanned} dirs scanned`];
		if (stats.errorCount > 0) { parts.push(`${stats.errorCount} errors`); }
		if (stats.timedOut) { parts.push('TIMED OUT'); }
		parts.push(`${elapsed}ms`);
		this.output.appendLine(formatLog('repo', `scan finished: ${parts.join(', ')}`));

		if (stats.errorCount > 0) {
			void vscode.window.showWarningMessage(
				vscode.l10n.t('Repository scan completed with {0} error(s). Check "YewIndex" output for details.', stats.errorCount)
			);
		}
		if (stats.timedOut) {
			void vscode.window.showWarningMessage(
				vscode.l10n.t('Repository scan timed out. Showing partial results ({0} repos found).', repos.length)
			);
		}
	}
}
