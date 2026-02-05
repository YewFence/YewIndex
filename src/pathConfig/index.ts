import * as vscode from 'vscode';
import { registerPathConfigCommands } from './pathConfigCommands';

export function initializePathConfig(context: vscode.ExtensionContext) {
    registerPathConfigCommands(context);
}