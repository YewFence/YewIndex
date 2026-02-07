import type { ScannedRepo } from '../repoExplorer/repoScanner';
import type { ScannedWorkspace } from '../workspaceExplorer/workspaceScanner';

export type SearchableItem = {
	kind: 'repo' | 'workspace';
	displayName: string;
	fsPath: string;
	scanRoot: string;
};

export type MatchType = 'exact' | 'prefix' | 'contains' | 'fuzzy';

export type MatchResult = {
	item: SearchableItem;
	score: number;
	matchType: MatchType;
};

export function repoToSearchable(repo: ScannedRepo): SearchableItem {
	return {
		kind: 'repo',
		displayName: repo.displayName,
		fsPath: repo.repoRoot,
		scanRoot: repo.scanRoot,
	};
}

export function workspaceToSearchable(workspace: ScannedWorkspace): SearchableItem {
	return {
		kind: 'workspace',
		displayName: workspace.displayName,
		fsPath: workspace.workspaceFile,
		scanRoot: workspace.scanRoot,
	};
}
