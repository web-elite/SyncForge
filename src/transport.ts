import * as fs from "node:fs";
import * as path from "node:path";
import { Client as FtpClient, FileType } from "basic-ftp";
import SftpClient from "ssh2-sftp-client";
import type { ConnectConfig } from "ssh2";
import { Credentials, ServerProfile, TransferItem } from "./types";

export interface RemoteEntry {
  name: string;
  type: "file" | "directory" | "other";
  size: number;
  modifiedTime?: number;
}
export interface RemoteTransport {
  connect(): Promise<void>;
  testDirectory(remoteDirectory: string): Promise<void>;
  ensureDirectory(remoteDirectory: string): Promise<void>;
  listDirectory(remoteDirectory: string): Promise<RemoteEntry[]>;
  upload(item: TransferItem, remotePath: string): Promise<void>;
  download(remotePath: string, localPath: string): Promise<void>;
  removeFile(remotePath: string): Promise<void>;
  removeDirectory(remotePath: string): Promise<void>;
  rename(oldPath: string, newPath: string): Promise<void>;
  close(): Promise<void>;
}
export async function createTransport(profile: ServerProfile, credentials: Credentials): Promise<RemoteTransport> {
  if (profile.protocol === "sftp") return new SftpTransport(profile, credentials);
  return new FtpTransport(profile, credentials);
}
class FtpTransport implements RemoteTransport {
  private client = new FtpClient(15_000);
  constructor(private profile: ServerProfile, private credentials: Credentials) { this.client.ftp.verbose = false; }
  async connect(): Promise<void> {
    await this.client.access({ host: this.profile.host, port: this.profile.port, user: this.profile.username,
      password: this.credentials.password ?? "", secure: this.profile.protocol === "ftps" || this.profile.secure === true });
  }
  async testDirectory(remoteDirectory: string): Promise<void> {
    const entries = await this.client.list(remoteDirectory);
    if (!Array.isArray(entries)) throw new Error("Remote path is not a readable directory.");
  }
  async ensureDirectory(remoteDirectory: string): Promise<void> { await this.client.ensureDir(remoteDirectory); }
  async listDirectory(remoteDirectory: string): Promise<RemoteEntry[]> {
    const entries = await this.client.list(remoteDirectory);
    return entries.filter(entry => entry.name !== "." && entry.name !== "..").map(entry => ({
      name: entry.name,
      type: entry.type === FileType.Directory ? "directory" : entry.type === FileType.File ? "file" : "other",
      size: entry.size,
      modifiedTime: entry.modifiedAt instanceof Date ? entry.modifiedAt.getTime() : undefined
    }));
  }
  async upload(item: TransferItem, remotePath: string): Promise<void> {
    await this.client.ensureDir(path.posix.dirname(remotePath));
    await this.client.uploadFrom(item.localPath, remotePath);
  }
  async download(remotePath: string, localPath: string): Promise<void> { await this.client.downloadTo(localPath, remotePath); }
  async removeFile(remotePath: string): Promise<void> { await this.client.remove(remotePath); }
  async removeDirectory(remotePath: string): Promise<void> { await this.client.removeDir(remotePath); }
  async rename(oldPath: string, newPath: string): Promise<void> { await (this.client as unknown as { rename(from: string, to: string): Promise<unknown> }).rename(oldPath, newPath); }
  async close(): Promise<void> { this.client.close(); }
}
class SftpTransport implements RemoteTransport {
  private client = new SftpClient();
  constructor(private profile: ServerProfile, private credentials: Credentials) {}
  async connect(): Promise<void> {
    const config: ConnectConfig = { host: this.profile.host, port: this.profile.port, username: this.profile.username, readyTimeout: 15_000, keepaliveInterval: 10_000 };
    if (this.profile.privateKeyPath) {
      config.privateKey = await fs.promises.readFile(this.profile.privateKeyPath);
      if (this.credentials.passphrase) config.passphrase = this.credentials.passphrase;
    } else config.password = this.credentials.password ?? "";
    await this.client.connect(config);
  }
  async testDirectory(remoteDirectory: string): Promise<void> {
    const stats = await this.client.stat(remoteDirectory);
    if ((stats.mode & 0o170000) !== 0o040000) throw new Error("Remote path exists but is not a directory.");
    await this.client.list(remoteDirectory);
  }
  async ensureDirectory(remoteDirectory: string): Promise<void> { await this.client.mkdir(remoteDirectory, true); }
  async listDirectory(remoteDirectory: string): Promise<RemoteEntry[]> {
    const entries = await this.client.list(remoteDirectory);
    return entries.filter(entry => entry.name !== "." && entry.name !== "..").map(entry => ({
      name: entry.name,
      type: entry.type === "d" ? "directory" : entry.type === "-" ? "file" : "other",
      size: entry.size,
      modifiedTime: typeof entry.modifyTime === "number" && entry.modifyTime > 0 ? entry.modifyTime : undefined
    }));
  }
  async upload(item: TransferItem, remotePath: string): Promise<void> {
    await this.ensureDirectory(path.posix.dirname(remotePath));
    await this.client.fastPut(item.localPath, remotePath, { concurrency: 2, chunkSize: 64 * 1024 });
  }
  async download(remotePath: string, localPath: string): Promise<void> {
    await fs.promises.mkdir(path.dirname(localPath), { recursive: true });
    await this.client.fastGet(remotePath, localPath, { concurrency: 2, chunkSize: 64 * 1024 });
  }
  async removeFile(remotePath: string): Promise<void> { await this.client.delete(remotePath); }
  async removeDirectory(remotePath: string): Promise<void> { await (this.client as unknown as { rmdir(path: string, recursive: boolean): Promise<unknown> }).rmdir(remotePath, true); }
  async rename(oldPath: string, newPath: string): Promise<void> { await (this.client as unknown as { rename(from: string, to: string): Promise<unknown> }).rename(oldPath, newPath); }
  async close(): Promise<void> { await this.client.end(); }
}
export function joinRemote(root: string, relative: string): string {
  const slashRoot = root.replace(/\\/g, "/").replace(/\/$/, "");
  const slashRelative = relative.split(path.sep).join("/").replace(/^\/+/, "");
  if (!slashRelative) return slashRoot || (root.startsWith("/") ? "/" : "");
  if (!slashRoot) return root.startsWith("/") ? `/${slashRelative}` : slashRelative;
  return `${slashRoot}/${slashRelative}`.replace(/\/+/g, "/");
}
