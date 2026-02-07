import type { ScannedRepo } from '../repoExplorer/repoScanner';
import type { ScannedWorkspace } from '../workspaceExplorer/workspaceScanner';
import type { SearchableItem, MatchResult, MatchType } from './types';
import { repoToSearchable, workspaceToSearchable } from './types';

export class SearchService {
	private readonly items: SearchableItem[];

	constructor(repos: ScannedRepo[], workspaces: ScannedWorkspace[]) {
		this.items = [
			...repos.map(repoToSearchable),
			...workspaces.map(workspaceToSearchable),
		];
	}

	public search(query: string): MatchResult[] {
		if (!query || query.trim().length === 0) {
			return [];
		}

		const results: MatchResult[] = [];
		for (const item of this.items) {
			const match = this.calculateMatch(query, item);
			if (match) {
				results.push(match);
			}
		}

		return this.sortResults(results);
	}

	private calculateMatch(query: string, item: SearchableItem): MatchResult | null {
		const queryLower = query.toLowerCase();
		const nameLower = item.displayName.toLowerCase();

		// 精确匹配
		if (nameLower === queryLower) {
			return { item, score: 1000, matchType: 'exact' };
		}

		// 开头匹配
		if (nameLower.startsWith(queryLower)) {
			return { item, score: 900, matchType: 'prefix' };
		}

		// 包含匹配
		const containsIndex = nameLower.indexOf(queryLower);
		if (containsIndex !== -1) {
			return { item, score: 800 - containsIndex, matchType: 'contains' };
		}

		// 模糊匹配
		const fuzzyScore = this.fuzzyMatch(queryLower, nameLower);
		if (fuzzyScore > 0) {
			return { item, score: fuzzyScore, matchType: 'fuzzy' };
		}

		return null;
	}

	private fuzzyMatch(query: string, text: string): number {
		let queryIdx = 0;
		let textIdx = 0;
		let matches = 0;

		while (queryIdx < query.length && textIdx < text.length) {
			if (query[queryIdx] === text[textIdx]) {
				matches++;
				queryIdx++;
			}
			textIdx++;
		}

		if (queryIdx === query.length) {
			return Math.floor((matches / text.length) * 700);
		}

		return 0;
	}

	private sortResults(results: MatchResult[]): MatchResult[] {
		return results.sort((a, b) => {
			// 1. 按匹配分数降序
			if (a.score !== b.score) {
				return b.score - a.score;
			}

			// 2. 同分数时，仓库优先于工作区
			if (a.item.kind !== b.item.kind) {
				return a.item.kind === 'repo' ? -1 : 1;
			}

			// 3. 同类型时，按字母顺序排序
			return a.item.displayName.localeCompare(b.item.displayName);
		});
	}
}
