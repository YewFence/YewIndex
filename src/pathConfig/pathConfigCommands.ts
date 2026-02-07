import * as vscode from 'vscode';
import * as path from 'path';
import { fileExists } from '../common/utils';

type ConfigScope = 'repo' | 'workspace';

export function registerPathConfigCommands(context: vscode.ExtensionContext) {
    // 注册管理命令
    context.subscriptions.push(
        vscode.commands.registerCommand('yewindex.repo.manageRoots', () => manageRoots('repo')),
        vscode.commands.registerCommand('yewindex.workspace.manageRoots', () => manageRoots('workspace')),
        vscode.commands.registerCommand('yewindex.repo.addRoot', () => addRootWithPicker('repo')),
        vscode.commands.registerCommand('yewindex.workspace.addRoot', () => addRootWithPicker('workspace')),
        vscode.commands.registerCommand('yewindex.repo.removeRoot', async () => await removeRootInteractive('repo')),
        vscode.commands.registerCommand('yewindex.workspace.removeRoot', async () => await removeRootInteractive('workspace')),
    );
}

function normalizeRoot(input: string): string {
    const trimmed = input.trim();
    if (trimmed.length === 0) {
        return '';
    }
    return path.resolve(trimmed);
}

function getCurrentRoots(scope: ConfigScope): string[] {
    const configKey = `yewindex.${scope}.roots`;
    const config = vscode.workspace.getConfiguration();
    const currentRoots: string[] = config.get(configKey) || [];
    return currentRoots.map(normalizeRoot).filter(p => p.length > 0);
}

async function updateRoots(scope: ConfigScope, roots: string[]) {
    const configKey = `yewindex.${scope}.roots`;
    const config = vscode.workspace.getConfiguration();
    const normalized = roots.map(normalizeRoot).filter(p => p.length > 0);
    const unique = [...new Set(normalized)];
    await config.update(configKey, unique, vscode.ConfigurationTarget.Global);

    // 自动触发扫描
    if (scope === 'repo') {
        await vscode.commands.executeCommand('yewindex.scanRepositories');
    } else {
        await vscode.commands.executeCommand('yewindex.scanWorkspaces');
    }

    return unique;
}

async function manageRoots(scope: ConfigScope) {
	const currentRoots = getCurrentRoots(scope);
	const scopeName = scope === 'repo' ? vscode.l10n.t('Repositories') : vscode.l10n.t('Workspaces');

	// 构建选项列表
	const addLabel = vscode.l10n.t('$(add) Add new directory...');
	const manualLabel = vscode.l10n.t('$(edit) Enter path manually...');
	const items: vscode.QuickPickItem[] = [
		{ label: addLabel, description: vscode.l10n.t('Open folder picker') },
		{ label: manualLabel, description: vscode.l10n.t('Enter path directly') },
	];

	// 添加当前目录列表或提示信息
	if (currentRoots.length === 0) {
		items.push(
			{ kind: vscode.QuickPickItemKind.Separator, label: vscode.l10n.t('Current configuration') },
			{ label: vscode.l10n.t('$(info) No directories configured'), description: vscode.l10n.t('Select an option above to add directories') }
		);
	} else {
		items.push(
			{ kind: vscode.QuickPickItemKind.Separator, label: vscode.l10n.t('Current configuration ({0})', currentRoots.length) },
			...currentRoots.map(root => ({
				label: `$(folder) ${root}`,
				description: vscode.l10n.t('Click to remove'),
				detail: root,
			}))
		);
	}

	const selected = await vscode.window.showQuickPick(items, {
		title: vscode.l10n.t('Manage {0} scan directories', scopeName),
		placeHolder: vscode.l10n.t('Select an action or click a path to remove'),
	});

	if (!selected) {return;}

	if (selected.label === addLabel) {
		await addRootWithPicker(scope);
	} else if (selected.label === manualLabel) {
		await addRootManually(scope);
	} else if (selected.detail) {
		await removeRoot(scope, selected.detail);
	}
}

async function addRootWithPicker(scope: ConfigScope) {
	const scopeName = scope === 'repo' ? vscode.l10n.t('Repositories') : vscode.l10n.t('Workspaces');
	const folders = await vscode.window.showOpenDialog({
		canSelectFiles: false,
		canSelectFolders: true,
		canSelectMany: true,
		openLabel: vscode.l10n.t('Select scan directory'),
		title: vscode.l10n.t('Add {0} scan directory', scopeName),
	});

	if (!folders?.length) {return;}

	const currentRoots = getCurrentRoots(scope);
	const newPaths = folders.map(f => f.fsPath);

	// 检查重复
	const normalizedNewPaths = newPaths.map(normalizeRoot);
	const duplicates = normalizedNewPaths.filter(p =>
		currentRoots.some(r => r === p)
	);

	if (duplicates.length > 0) {
		const message = vscode.l10n.t('The following directories already exist:\n{0}', duplicates.join('\n'));
		vscode.window.showInformationMessage(message);
		// 只添加不重复的
		const uniqueNewPaths = normalizedNewPaths.filter(p => !currentRoots.includes(p));
		if (uniqueNewPaths.length === 0) {return;}
		newPaths.length = 0;
		newPaths.push(...uniqueNewPaths);
	}

	const merged = [...currentRoots, ...newPaths];
	await updateRoots(scope, merged);

	vscode.window.showInformationMessage(vscode.l10n.t('Added {0} directories', newPaths.length));
}

async function addRootManually(scope: ConfigScope) {
	const input = await vscode.window.showInputBox({
		prompt: vscode.l10n.t('Enter directory paths (separate multiple with semicolons or commas)'),
		placeHolder: 'D:\\Projects; C:\\Work\\Repos',
		validateInput: (value) => {
			if (!value.trim()) {return vscode.l10n.t('Please enter a path');}

			const paths = value.split(/[;,]/).map(p => p.trim()).filter(Boolean);
			if (paths.length === 0) {return vscode.l10n.t('Please enter a valid path');}

			return undefined;
		}
	});

	if (!input) {return;}

	const paths = input.split(/[;,]/).map(p => p.trim()).filter(Boolean);
	const currentRoots = getCurrentRoots(scope);

	// 规范化路径并异步检查是否存在
	const normalizedPaths = paths.map(normalizeRoot);
	const nonExistentPaths: string[] = [];

	await Promise.all(
		normalizedPaths.map(async (normalized, index) => {
			const exists = await fileExists(normalized);
			if (!exists) {
				nonExistentPaths.push(paths[index]);
			}
		})
	);

	// 检查重复
	const duplicates = normalizedPaths.filter(p =>
		currentRoots.some(r => r === p)
	);

	if (duplicates.length > 0) {
		const message = vscode.l10n.t('The following directories already exist:\n{0}', duplicates.join('\n'));
		vscode.window.showInformationMessage(message);
		// 只添加不重复的
		const uniquePaths = normalizedPaths.filter(p => !currentRoots.includes(p));
		if (uniquePaths.length === 0) {return;}
		normalizedPaths.length = 0;
		normalizedPaths.push(...uniquePaths);
	}

	const merged = [...currentRoots, ...normalizedPaths];
	await updateRoots(scope, merged);

	// 显示警告（如果有不存在的路径）
	if (nonExistentPaths.length > 0) {
		const warning = vscode.l10n.t('The following paths do not exist and will be skipped during scanning:\n{0}', nonExistentPaths.join('\n'));
		vscode.window.showWarningMessage(warning);
	}

	vscode.window.showInformationMessage(vscode.l10n.t('Added {0} directories', normalizedPaths.length));
}

async function removeRootInteractive(scope: ConfigScope) {
	const scopeName = scope === 'repo' ? vscode.l10n.t('Repositories') : vscode.l10n.t('Workspaces');
	const currentRoots = getCurrentRoots(scope);

	if (currentRoots.length === 0) {
		vscode.window.showInformationMessage(vscode.l10n.t('No {0} scan directories configured', scopeName));
		return;
	}

	const items: vscode.QuickPickItem[] = currentRoots.map(root => ({
		label: `$(folder) ${root}`,
		description: vscode.l10n.t('Click to remove'),
		detail: root,
	}));

	const selected = await vscode.window.showQuickPick(items, {
		title: vscode.l10n.t('Remove {0} scan directory', scopeName),
		placeHolder: vscode.l10n.t('Select directory to remove'),
	});

	if (!selected || !selected.detail) {return;}

	await removeRoot(scope, selected.detail);
}

async function removeRoot(scope: ConfigScope, pathToRemove: string) {
	const currentRoots = getCurrentRoots(scope);
	const filtered = currentRoots.filter(r => r !== normalizeRoot(pathToRemove));

	if (filtered.length === currentRoots.length) {
		vscode.window.showWarningMessage(vscode.l10n.t('Directory not found: {0}', pathToRemove));
		return;
	}

	await updateRoots(scope, filtered);
	vscode.window.showInformationMessage(vscode.l10n.t('Removed: {0}', pathToRemove));
}