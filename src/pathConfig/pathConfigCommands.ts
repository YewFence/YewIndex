import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';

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
    const scopeName = scope === 'repo' ? '仓库' : '工作区';

    // 构建选项列表
    const items: vscode.QuickPickItem[] = [
        { label: '$(add) 添加新目录...', description: '打开文件夹选择器' },
        { label: '$(edit) 手动输入路径...', description: '直接输入路径' },
    ];

    // 添加当前目录列表或提示信息
    if (currentRoots.length === 0) {
        items.push(
            { kind: vscode.QuickPickItemKind.Separator, label: '当前配置' },
            { label: '$(info) 暂无配置目录', description: '请选择上方选项添加目录' }
        );
    } else {
        items.push(
            { kind: vscode.QuickPickItemKind.Separator, label: `当前配置（${currentRoots.length}个）` },
            ...currentRoots.map(root => ({
                label: `$(folder) ${root}`,
                description: '点击移除',
                detail: root,
            }))
        );
    }

    const selected = await vscode.window.showQuickPick(items, {
        title: `管理${scopeName}扫描目录`,
        placeHolder: '选择操作或点击路径移除',
    });

    if (!selected) {return;}

    if (selected.label.includes('添加新目录')) {
        await addRootWithPicker(scope);
    } else if (selected.label.includes('手动输入')) {
        await addRootManually(scope);
    } else if (selected.detail) {
        await removeRoot(scope, selected.detail);
    }
}

async function addRootWithPicker(scope: ConfigScope) {
    const folders = await vscode.window.showOpenDialog({
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: true,
        openLabel: '选择扫描目录',
        title: `添加${scope === 'repo' ? '仓库' : '工作区'}扫描目录`,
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
        const message = `以下目录已存在:\n${duplicates.join('\n')}`;
        vscode.window.showInformationMessage(message);
        // 只添加不重复的
        const uniqueNewPaths = normalizedNewPaths.filter(p => !currentRoots.includes(p));
        if (uniqueNewPaths.length === 0) {return;}
        newPaths.length = 0;
        newPaths.push(...uniqueNewPaths);
    }

    const merged = [...currentRoots, ...newPaths];
    await updateRoots(scope, merged);

    vscode.window.showInformationMessage(`已添加 ${newPaths.length} 个目录`);
}

async function addRootManually(scope: ConfigScope) {
    const input = await vscode.window.showInputBox({
        prompt: '输入目录路径（支持多个，用分号或逗号分隔）',
        placeHolder: 'D:\\Projects; C:\\Work\\Repos',
        validateInput: (value) => {
            if (!value.trim()) {return '请输入路径';}

            const paths = value.split(/[;,]/).map(p => p.trim()).filter(Boolean);
            if (paths.length === 0) {return '请输入有效路径';}

            return undefined;
        }
    });

    if (!input) {return;}

    const paths = input.split(/[;,]/).map(p => p.trim()).filter(Boolean);
    const currentRoots = getCurrentRoots(scope);

    // 检查路径是否存在
    const nonExistentPaths: string[] = [];
    const normalizedPaths = paths.map(p => {
        const normalized = normalizeRoot(p);
        try {
            if (!fs.existsSync(normalized)) {
                nonExistentPaths.push(p);
            }
        } catch {
            nonExistentPaths.push(p);
        }
        return normalized;
    });

    // 检查重复
    const duplicates = normalizedPaths.filter(p =>
        currentRoots.some(r => r === p)
    );

    if (duplicates.length > 0) {
        const message = `以下目录已存在:\n${duplicates.join('\n')}`;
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
        const warning = `以下路径不存在，扫描时将跳过:\n${nonExistentPaths.join('\n')}`;
        vscode.window.showWarningMessage(warning);
    }

    vscode.window.showInformationMessage(`已添加 ${normalizedPaths.length} 个目录`);
}

async function removeRootInteractive(scope: ConfigScope) {
    const currentRoots = getCurrentRoots(scope);

    if (currentRoots.length === 0) {
        vscode.window.showInformationMessage(`当前没有配置${scope === 'repo' ? '仓库' : '工作区'}扫描目录`);
        return;
    }

    const items: vscode.QuickPickItem[] = currentRoots.map(root => ({
        label: `$(folder) ${root}`,
        description: '点击移除',
        detail: root,
    }));

    const selected = await vscode.window.showQuickPick(items, {
        title: `移除${scope === 'repo' ? '仓库' : '工作区'}扫描目录`,
        placeHolder: '选择要移除的目录',
    });

    if (!selected || !selected.detail) {return;}

    await removeRoot(scope, selected.detail);
}

async function removeRoot(scope: ConfigScope, pathToRemove: string) {
    const currentRoots = getCurrentRoots(scope);
    const filtered = currentRoots.filter(r => r !== normalizeRoot(pathToRemove));

    if (filtered.length === currentRoots.length) {
        vscode.window.showWarningMessage(`未找到目录: ${pathToRemove}`);
        return;
    }

    await updateRoots(scope, filtered);
    vscode.window.showInformationMessage(`已移除: ${pathToRemove}`);
}