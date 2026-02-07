import * as vscode from 'vscode';

export type RefreshMode = 'onOpen' | 'manual' | 'interval' | 'onFocus';

export class RefreshScheduler implements vscode.Disposable {
	private intervalTimer: ReturnType<typeof setInterval> | undefined;
	private lastScanTime = 0;
	private readonly disposables: vscode.Disposable[] = [];

	private static readonly FOCUS_DEBOUNCE_MS = 5_000;

	constructor(
		private readonly scanAll: () => void,
		private readonly loadCacheAll: () => void,
	) {}

	start(): void {
		const mode = this.getMode();
		this.applyMode(mode);

		this.disposables.push(
			vscode.workspace.onDidChangeConfiguration((e) => {
				if (e.affectsConfiguration('yewindex.refresh')) {
					this.restart();
				}
			}),
		);
	}

	private applyMode(mode: RefreshMode): void {
		switch (mode) {
			case 'onOpen':
				this.scanAll();
				this.lastScanTime = Date.now();
				break;

			case 'manual':
				this.loadCacheAll();
				break;

			case 'interval': {
				this.scanAll();
				this.lastScanTime = Date.now();
				const minutes = this.getIntervalMinutes();
				this.intervalTimer = setInterval(() => {
					this.scanAll();
					this.lastScanTime = Date.now();
				}, minutes * 60_000);
				break;
			}

			case 'onFocus': {
				this.scanAll();
				this.lastScanTime = Date.now();
				const focusListener = vscode.window.onDidChangeWindowState((state) => {
					if (state.focused && Date.now() - this.lastScanTime >= RefreshScheduler.FOCUS_DEBOUNCE_MS) {
						this.scanAll();
						this.lastScanTime = Date.now();
					}
				});
				this.disposables.push(focusListener);
				break;
			}
		}
	}

	private stop(): void {
		if (this.intervalTimer !== undefined) {
			clearInterval(this.intervalTimer);
			this.intervalTimer = undefined;
		}
		// 只清理模式相关的 listener，保留配置监听
		// 配置监听器始终是第一个 disposable，模式相关的从索引 1 开始
		while (this.disposables.length > 1) {
			this.disposables.pop()!.dispose();
		}
	}

	private restart(): void {
		this.stop();
		const mode = this.getMode();
		this.applyMode(mode);
	}

	private getMode(): RefreshMode {
		const cfg = vscode.workspace.getConfiguration('yewindex.refresh');
		return (cfg.get<string>('mode') as RefreshMode | undefined) ?? 'onOpen';
	}

	private getIntervalMinutes(): number {
		const cfg = vscode.workspace.getConfiguration('yewindex.refresh');
		return cfg.get<number>('intervalMinutes') ?? 30;
	}

	dispose(): void {
		if (this.intervalTimer !== undefined) {
			clearInterval(this.intervalTimer);
			this.intervalTimer = undefined;
		}
		for (const d of this.disposables) {
			d.dispose();
		}
		this.disposables.length = 0;
	}
}
