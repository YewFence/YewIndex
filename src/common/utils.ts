import * as vscode from 'vscode';
import * as path from 'path';
import * as fsp from 'fs/promises';

export function asObject(value: unknown): Record<string, unknown> | undefined {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		return undefined;
	}
	return value as Record<string, unknown>;
}

export function asString(value: unknown): string | undefined {
	return typeof value === 'string' ? value : undefined;
}

export function asNumber(value: unknown): number | undefined {
	return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function extractFsPath(arg: unknown): string {
	if (typeof arg === 'string') {
		return arg;
	}
	if (arg && typeof arg === 'object' && 'fsPath' in arg) {
		return String((arg as { fsPath?: unknown }).fsPath ?? '');
	}
	return '';
}

export function normalizeFsPath(p: string): string {
	const resolved = path.resolve(p);
	return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export async function toTerminalCwd(p: string): Promise<string> {
	try {
		const stat = await vscode.workspace.fs.stat(vscode.Uri.file(p));
		if (stat.type === vscode.FileType.File) {
			return path.dirname(p);
		}
		return p;
	} catch {
		return p;
	}
}

export async function fileExists(p: string): Promise<boolean> {
	try {
		await fsp.stat(p);
		return true;
	} catch {
		return false;
	}
}

/** 格式化日志行，带时间戳和主题标签 */
export function formatLog(topic: string, msg: string): string {
	const ts = new Date().toISOString().slice(11, 23); // "HH:mm:ss.SSS"
	return `${ts} [${topic}] ${msg}`;
}

export type ScanStats = {
	dirsScanned: number;
	errorCount: number;
	timedOut: boolean;
};
