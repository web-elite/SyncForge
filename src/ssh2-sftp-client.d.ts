declare module "ssh2-sftp-client" {
  import type { ConnectConfig } from "ssh2";
  interface TransferOptions { concurrency?: number; chunkSize?: number; }
  interface SftpStats { mode: number; size: number; uid: number; gid: number; atime: number; mtime: number; }
  interface SftpFile {
    type: string;
    name: string;
    size: number;
    modifyTime: number;
    accessTime: number;
    rights: { user: string; group: string; other: string };
    owner: number;
    group: number;
    longname: string;
  }
  class SftpClient {
    connect(config: ConnectConfig): Promise<void>;
    stat(path: string): Promise<SftpStats>;
    list(path: string): Promise<SftpFile[]>;
    mkdir(path: string, recursive?: boolean): Promise<string | void>;
    fastPut(localPath: string, remotePath: string, options?: TransferOptions): Promise<string>;
    fastGet(remotePath: string, localPath: string, options?: TransferOptions): Promise<string>;
    delete(remotePath: string): Promise<void>;
    end(): Promise<void>;
  }
  export default SftpClient;
}
