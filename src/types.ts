export type Protocol = "ftp" | "ftps" | "sftp";

export interface ServerProfile {
  id: string;
  name: string;
  protocol: Protocol;
  host: string;
  port: number;
  username: string;
  remoteRoot: string;
  /** Server-level default for automatic uploads after save. */
  uploadOnSave?: boolean;
  /** Delete the matching remote file when a local file is deleted. */
  syncRemove?: boolean;
  /** Optional SSH private-key path. The key itself is never copied into SyncForge storage. */
  privateKeyPath?: string;
  /** Whether FTPS should use explicit TLS. */
  secure?: boolean;
  archivedAt?: string;
}

export interface Credentials {
  password?: string;
  passphrase?: string;
}

export interface SyncForgeServer {
  profile: ServerProfile;
  credentials: Credentials;
}

export interface TransferItem {
  localPath: string;
  relativePath: string;
  size: number;
}

export interface TransferProgress {
  completed: number;
  total: number;
  current?: string;
}
