import * as vscode from "vscode";
import { randomUUID } from "node:crypto";
import { Credentials, Protocol, ServerProfile } from "./types";

const STORE_FILE = "servers.json";
const SECRET_PREFIX = "syncforge.server.";

export class ServerStore {
  constructor(private readonly context: vscode.ExtensionContext) {}

  private get fileUri(): vscode.Uri {
    return vscode.Uri.joinPath(this.context.globalStorageUri, STORE_FILE);
  }

  async list(): Promise<ServerProfile[]> {
    try {
      const raw = await vscode.workspace.fs.readFile(this.fileUri);
      const parsed = JSON.parse(Buffer.from(raw).toString("utf8")) as ServerProfile[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async get(id: string): Promise<ServerProfile | undefined> {
    return (await this.list()).find(server => server.id === id);
  }

  async save(profile: Omit<ServerProfile, "id"> & { id?: string }, credentials: Credentials): Promise<ServerProfile> {
    await vscode.workspace.fs.createDirectory(this.context.globalStorageUri);
    const servers = await this.list();
    const id = profile.id ?? randomUUID();
    const normalized: ServerProfile = { ...profile, id };
    const index = servers.findIndex(server => server.id === id);
    if (index >= 0) servers[index] = normalized;
    else servers.push(normalized);
    await vscode.workspace.fs.writeFile(this.fileUri, Buffer.from(JSON.stringify(servers, null, 2)));
    if (credentials.password !== undefined) await this.context.secrets.store(this.secretKey(id, "password"), credentials.password);
    if (credentials.passphrase !== undefined) await this.context.secrets.store(this.secretKey(id, "passphrase"), credentials.passphrase);
    return normalized;
  }

  async credentials(id: string): Promise<Credentials> {
    const [password, passphrase] = await Promise.all([
      this.context.secrets.get(this.secretKey(id, "password")),
      this.context.secrets.get(this.secretKey(id, "passphrase"))
    ]);
    return { password, passphrase };
  }

  async remove(id: string): Promise<void> {
    const servers = (await this.list()).filter(server => server.id !== id);
    await vscode.workspace.fs.writeFile(this.fileUri, Buffer.from(JSON.stringify(servers, null, 2)));
    await Promise.all([
      this.context.secrets.delete(this.secretKey(id, "password")),
      this.context.secrets.delete(this.secretKey(id, "passphrase"))
    ]);
  }

  private secretKey(id: string, field: string): string {
    return `${SECRET_PREFIX}${id}.${field}`;
  }
}

export function parseProtocol(value: string): Protocol | undefined {
  return value === "ftp" || value === "ftps" || value === "sftp" ? value : undefined;
}
