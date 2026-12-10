import * as path from "node:path";
import { createTransport, joinRemote } from "./transport";
import { Credentials, ServerProfile, TransferItem, TransferProgress } from "./types";

export interface SyncOptions {
  workspaceRoot: string;
  remoteRoot: string;
  concurrency?: number;
  signal?: AbortSignal;
  onProgress?: (progress: TransferProgress) => void;
  directories?: readonly string[];
}

export async function uploadItems(profile: ServerProfile, credentials: Credentials, items: readonly TransferItem[], options: SyncOptions): Promise<void> {
  const transport = await createTransport(profile, credentials);
  // FTP clients maintain mutable working-directory state; serialize FTP transfers. 
  const concurrency = profile.protocol === "sftp" ? Math.max(1, Math.min(3, options.concurrency ?? 2)) : 1;
  let cursor = 0;
  let completed = 0;
  let firstError: unknown;
  const abort = () => options.signal?.aborted === true;

  try {
    await transport.connect();
    for (const directory of options.directories ?? []) {
      if (abort()) throw new Error("Operation cancelled");
      await transport.ensureDirectory(joinRemote(options.remoteRoot, directory));
    }
    const workers = Array.from({ length: Math.min(concurrency, Math.max(items.length, 1)) }, async () => {
      while (!abort() && !firstError) {
        const index = cursor++;
        if (index >= items.length) return;
        const item = items[index];
        try {
          const remoteFile = joinRemote(options.remoteRoot, item.relativePath);
          await transport.ensureDirectory(path.posix.dirname(remoteFile));
          await transport.upload(item, remoteFile);
          completed++;
          options.onProgress?.({ completed, total: items.length, current: item.relativePath });
        } catch (error) {
          firstError = error;
          return;
        }
      }
    });
    await Promise.all(workers);
    if (abort()) throw new Error("Operation cancelled");
    if (firstError) throw firstError;
  } finally {
    await transport.close().catch(() => undefined);
  }
}
