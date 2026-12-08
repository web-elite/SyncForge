import * as fs from "node:fs/promises";
import * as path from "node:path";
import { isExcluded } from "./excludes";
import { TransferItem } from "./types";

export async function scanWorkspace(root: string, extraExcludes: readonly string[], signal?: AbortSignal): Promise<TransferItem[]> {
  const result: TransferItem[] = [];
  const stack = [root];
  while (stack.length) {
    if (signal?.aborted) throw new Error("Operation cancelled");
    const directory = stack.pop()!;
    let entries;
    try { entries = await fs.readdir(directory, { withFileTypes: true }); }
    catch (error) { throw new Error(`Cannot read directory ${directory}: ${String(error)}`); }
    for (const entry of entries) {
      const absolute = path.join(directory, entry.name);
      const relative = path.relative(root, absolute);
      if (isExcluded(relative, extraExcludes)) continue;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) stack.push(absolute);
      else if (entry.isFile()) {
        const stat = await fs.stat(absolute);
        result.push({ localPath: absolute, relativePath: relative, size: stat.size });
      }
    }
  }
  return result;
}
