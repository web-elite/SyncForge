declare module "ssh2-sftp-client" {
  import type { ConnectConfig } from "ssh2";
  interface TransferOptions { concurrency?: number; chunkSize?: number; }
  class SftpClient {
    connect(config: ConnectConfig): Promise<void>;
    mkdir(path: string, recursive?: boolean): Promise<string | void>;
    fastPut(localPath: string, remotePath: string, options?: TransferOptions): Promise<string>;
    fastGet(remotePath: string, localPath: string, options?: TransferOptions): Promise<string>;
    end(): Promise<void>;
  }
  export default SftpClient;
}
