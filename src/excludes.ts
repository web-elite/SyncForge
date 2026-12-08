import { minimatch } from "minimatch";
import * as path from "node:path";

const DEFAULT_EXCLUDES = ["**/node_modules/**", "**/vendor/**", "**/.git/**", "**/.svn/**"];

export function isExcluded(relativePath: string, patterns: readonly string[]): boolean {
  const normalized = relativePath.split(path.sep).join("/");
  const candidates = [...DEFAULT_EXCLUDES, ...patterns];
  return candidates.some(pattern => minimatch(normalized, pattern, { dot: true, matchBase: true }) ||
    minimatch(normalized + "/", pattern, { dot: true, matchBase: true }));
}
