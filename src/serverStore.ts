import * as vscode from "vscode";
import { randomUUID } from "node:crypto";
import { Credentials, Protocol, ServerProfile } from "./types";

const STORE_FILE = "servers.json";
const STORE_KEY = "syncforge.serverProfiles";
const SECRET_PREFIX = "syncforge.server.";

export class ServerStore {
  constructor(private readonly context: vscode.ExtensionContext) {
    // Profile metadata follows the user's VS Code Settings Sync preferences.
    // Credentials remain in SecretStorage and are deliberately never synced.
    this.context.globalState.setKeysForSync([STORE_KEY]);
  }

  private get fileUri(): vscode.Uri {
    return vscode.Uri.joinPath(this.context.globalStorageUri, STORE_FILE);
  }

  async list(includeArchived = true): Promise<ServerProfile[]> {
    const synced = this.context.globalState.get<ServerProfile[]>(STORE_KEY);
    if (Array.isArray(synced)) return includeArchived ? synced : synced.filter(s => !s.archivedAt);

    // One-time migration from the previous JSON-backed profile store.
    try {
      const raw = await vscode.workspace.fs.readFile(this.fileUri);
      const parsed = JSON.parse(Buffer.from(raw).toString("utf8")) as ServerProfile[];
      const profiles = Array.isArray(parsed) ? parsed : [];
      await this.context.globalState.update(STORE_KEY, profiles);
      return includeArchived ? profiles : profiles.filter(s => !s.archivedAt);
    } catch {
      return [];
    }
  }

  async get(id: string): Promise<ServerProfile | undefined> {
    return (await this.list()).find(server => server.id === id);
  }

  async save(profile: Omit<ServerProfile, "id"> & { id?: string }, credentials: Credentials = {}): Promise<ServerProfile> {
    const servers = await this.list();
    const id = profile.id ?? randomUUID();
    const normalized: ServerProfile = { ...profile, id };
    const index = servers.findIndex(server => server.id === id);
    if (index >= 0) servers[index] = normalized;
    else servers.push(normalized);
    await this.context.globalState.update(STORE_KEY, servers);
    if (credentials.password !== undefined) {
      if (credentials.password) await this.context.secrets.store(this.secretKey(id, "password"), credentials.password);
      else await this.context.secrets.delete(this.secretKey(id, "password"));
    }
    if (credentials.passphrase !== undefined) {
      if (credentials.passphrase) await this.context.secrets.store(this.secretKey(id, "passphrase"), credentials.passphrase);
      else await this.context.secrets.delete(this.secretKey(id, "passphrase"));
    }
    return normalized;
  }

  async credentials(id: string): Promise<Credentials> {
    const [password, passphrase] = await Promise.all([
      this.context.secrets.get(this.secretKey(id, "password")),
      this.context.secrets.get(this.secretKey(id, "passphrase"))
    ]);
    return { password, passphrase };
  }

  async archive(id: string): Promise<void> {
    const profile = await this.get(id);
    if (!profile) return;
    await this.save({ ...profile, archivedAt: new Date().toISOString() }, await this.credentials(id));
  }

  async restore(id: string): Promise<void> {
    const profile = await this.get(id);
    if (!profile) return;
    const { archivedAt: _archivedAt, ...restored } = profile;
    await this.save(restored, await this.credentials(id));
  }

  async remove(id: string): Promise<void> {
    await this.context.globalState.update(STORE_KEY, (await this.list()).filter(server => server.id !== id));
    await Promise.all([
      this.context.secrets.delete(this.secretKey(id, "password")),
      this.context.secrets.delete(this.secretKey(id, "passphrase"))
    ]);
  }

  async importProfiles(input: unknown, mode: "merge" | "replace"): Promise<number> {
    const candidate = Array.isArray(input) ? input : (input as { profiles?: unknown })?.profiles;
    if (!Array.isArray(candidate)) throw new Error("Invalid SyncForge export: profiles array is missing.");
    const valid = candidate.map((item, index) => {
      if (!item || typeof item !== "object") throw new Error(`Invalid profile at index ${index}.`);
      const p = item as Partial<ServerProfile>;
      if (typeof p.name !== "string" || !p.name.trim() || !["ftp", "ftps", "sftp"].includes(String(p.protocol)) ||
          typeof p.host !== "string" || !p.host.trim() || typeof p.username !== "string" ||
          !Number.isInteger(p.port) || Number(p.port) < 1 || Number(p.port) > 65535 ||
          typeof p.remoteRoot !== "string") throw new Error(`Profile "${p.name ?? index}" is incomplete.`);
      return { ...p, id: typeof p.id === "string" && p.id ? p.id : randomUUID() } as ServerProfile;
    });
    const current = mode === "replace" ? [] : await this.list();
    const byId = new Map(current.map(p => [p.id, p]));
    for (const profile of valid) byId.set(profile.id, { ...byId.get(profile.id), ...profile });
    await this.context.globalState.update(STORE_KEY, [...byId.values()]);
    return valid.length;
  }

  private secretKey(id: string, field: string): string {
    return `${SECRET_PREFIX}${id}.${field}`;
  }
}

export function parseProtocol(value: string): Protocol | undefined {
  return value === "ftp" || value === "ftps" || value === "sftp" ? value : undefined;
}
