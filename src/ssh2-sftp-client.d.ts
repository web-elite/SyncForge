declare module "ssh2-sftp-client" {
  import type { ConnectConfig } from "ssh2";

  interface FastPutOptions {
    concurrency?: number;
    chunkSize?: number;
  }

  class SftpClient {
    connect(config: ConnectConfig): Promise<void>;
    mkdir(path: string, recursive?: boolean): Promise<string | void>;
    fastPut(localPath: string, remotePath: string, options?: FastPutOptions): Promise<string>;
    end(): Promise<void>;
  }

  export default SftpClient;
}
