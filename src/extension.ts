import * as vscode from "vscode";
import * as path from "node:path";
import { ServerStore, parseProtocol } from "./serverStore";
import { ServerProfile } from "./types";
import { scanWorkspace } from "./scanner";
import { uploadItems } from "./engine";
import { isExcluded } from "./excludes";
import { SyncForgeTreeProvider } from "./activity";

let store: ServerStore;
let tree: SyncForgeTreeProvider;
let status: vscode.StatusBarItem;
let active = new Set<string>();

function workspaceRoot(): string | undefined { return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath; }
function cfg() { return vscode.workspace.getConfiguration("syncforge"); }
function enabled(): boolean { return cfg().get<boolean>("enabled", true); }

async function chooseServer(): Promise<ServerProfile | undefined> {
  const servers = await store.list();
  if (!servers.length) { void vscode.window.showInformationMessage("No global servers configured. Run SyncForge: Manage Global Servers."); return; }
  const picked = await vscode.window.showQuickPick(servers.map(s => ({ label: s.name, description: `${s.protocol} · ${s.username}@${s.host}:${s.port}`, server: s })), { placeHolder: "Choose a global SyncForge server" });
  return picked?.server;
}
async function manageServers(): Promise<void> {
  const action = await vscode.window.showQuickPick(["Add server", "Edit server", "Remove server", "List servers"], { placeHolder: "Manage global server profiles" });
  if (!action) return;
  if (action === "Add server") {
    const protocolText = await vscode.window.showQuickPick(["sftp", "ftp", "ftps"], { placeHolder: "Protocol" });
    if (!protocolText) return;
    const protocol = parseProtocol(protocolText)!;
    const name = await vscode.window.showInputBox({ prompt: "Friendly server name", ignoreFocusOut: true });
    const host = await vscode.window.showInputBox({ prompt: "Hostname or IP", ignoreFocusOut: true });
    const username = await vscode.window.showInputBox({ prompt: "Username", ignoreFocusOut: true });
    const password = await vscode.window.showInputBox({ prompt: protocol === "sftp" ? "Password (leave blank for private key)" : "Password", password: true, ignoreFocusOut: true });
    if (!name || !host || !username) return;
    const portText = await vscode.window.showInputBox({ prompt: "Port", value: protocol === "sftp" ? "22" : "21", validateInput: v => /^\d+$/.test(v) && +v > 0 && +v < 65536 ? null : "Enter a valid TCP port" });
    if (!portText) return;
    let privateKeyPath: string | undefined;
    if (protocol === "sftp" && !password) {
      const selected = await vscode.window.showOpenDialog({ canSelectMany: false, openLabel: "Select private key" });
      privateKeyPath = selected?.[0]?.fsPath;
      if (!privateKeyPath) return;
    }
    const remoteRoot = await vscode.window.showInputBox({ prompt: "Default remote root", value: "/" });
    if (remoteRoot === undefined) return;
    await store.save({ name, protocol, host, port: +portText, username, remoteRoot, privateKeyPath }, { password: password || undefined });
    tree.refresh(); vscode.window.showInformationMessage(`Saved global server "${name}".`); return;
  }
  const servers = await store.list();
  const selected = await vscode.window.showQuickPick(servers.map(s => ({ label: s.name, description: `${s.protocol} · ${s.host}`, server: s })));
  if (!selected) return;
  if (action === "Remove server") {
    const confirm = await vscode.window.showWarningMessage(`Delete server profile "${selected.server.name}"?`, { modal: true }, "Delete");
    if (confirm === "Delete") { await store.remove(selected.server.id); tree.refresh(); }
  } else if (action === "Edit server") {
    const remoteRoot = await vscode.window.showInputBox({ prompt: "Remote root", value: selected.server.remoteRoot });
    if (remoteRoot === undefined) return;
    await store.save({ ...selected.server, remoteRoot }, await store.credentials(selected.server.id));
    tree.refresh(); vscode.window.showInformationMessage("Server profile updated.");
  } else {
    vscode.window.showInformationMessage(servers.map(s => `${s.name} — ${s.protocol}://${s.host}:${s.port}`).join("\n"));
  }
}
async function resolveProfile(): Promise<{ profile: ServerProfile; remoteRoot: string } | undefined> {
  const root = workspaceRoot();
  if (!root) { void vscode.window.showWarningMessage("Open a workspace folder first."); return; }
  let id = cfg().get<string>("serverId", "");
  let profile = id ? await store.get(id) : undefined;
  if (!profile) {
    profile = await chooseServer(); if (!profile) return;
    const persist = await vscode.window.showQuickPick([{ label: "Use for this workspace", value: true }, { label: "Only this operation", value: false }], { placeHolder: "Assign selected server to workspace?" });
    if (!persist) return;
    if (persist.value) await cfg().update("serverId", profile.id, vscode.ConfigurationTarget.Workspace);
  }
  return { profile, remoteRoot: cfg().get<string>("remotePath", "") || profile.remoteRoot || "/" };
}
async function runUpload(items: { localPath: string; relativePath: string; size: number }[], key: string): Promise<void> {
  if (!enabled()) { void vscode.window.showWarningMessage("SyncForge is disabled in this workspace."); return; }
  if (active.has(key)) { void vscode.window.showWarningMessage("A SyncForge operation is already running for this workspace."); return; }
  const resolved = await resolveProfile(); if (!resolved) return;
  const credentials = await store.credentials(resolved.profile.id);
  if (!credentials.password && !resolved.profile.privateKeyPath) {
    const password = await vscode.window.showInputBox({ prompt: "Server password", password: true, ignoreFocusOut: true });
    if (password === undefined) return; await store.save(resolved.profile, { password });
  }
  const freshCredentials = await store.credentials(resolved.profile.id);
  active.add(key); status.text = "$(cloud-upload) SyncForge: starting"; status.tooltip = "SyncForge upload in progress";
  try {
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "SyncForge upload", cancellable: true }, async (progress, token) => {
      const controller = new AbortController(); token.onCancellationRequested(() => controller.abort());
      await uploadItems(resolved.profile, freshCredentials, items, {
        workspaceRoot: workspaceRoot()!, remoteRoot: resolved.remoteRoot, concurrency: 2, signal: controller.signal,
        onProgress: p => {
          progress.report({ message: `${p.completed}/${p.total} · ${p.current ?? ""}`, increment: p.total ? 100 / p.total : 100 });
          status.text = `$(cloud-upload) SyncForge ${p.completed}/${p.total}`;
          status.tooltip = `Uploading ${p.current ?? ""}`;
        }
      });
    });
    vscode.window.showInformationMessage(`SyncForge: uploaded ${items.length} file(s).`);
  } catch (error) { vscode.window.showErrorMessage(`SyncForge upload failed: ${error instanceof Error ? error.message : String(error)}`); }
  finally { active.delete(key); status.text = "$(cloud-sync) SyncForge"; status.tooltip = "SyncForge · Click to upload workspace"; }
}
export function activate(context: vscode.ExtensionContext): void {
  store = new ServerStore(context);
  tree = new SyncForgeTreeProvider(store);
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 20);
  status.command = "syncforge.syncWorkspace"; status.text = "$(cloud-sync) SyncForge"; status.tooltip = "SyncForge · Click to upload workspace"; status.show();
  context.subscriptions.push(status, tree, vscode.window.registerTreeDataProvider("syncforge.sidebar", tree),
    vscode.commands.registerCommand("syncforge.refresh", () => tree.refresh()),
    vscode.commands.registerCommand("syncforge.assignServer", async (id: string) => {
      const profile = await store.get(id); if (!profile) return;
      await cfg().update("serverId", id, vscode.ConfigurationTarget.Workspace);
      vscode.window.showInformationMessage(`SyncForge server set to ${profile.name}.`); tree.refresh();
    }),
    vscode.commands.registerCommand("syncforge.openServers", manageServers),
    vscode.commands.registerCommand("syncforge.selectServer", async () => {
      const profile = await chooseServer(); if (profile) await cfg().update("serverId", profile.id, vscode.ConfigurationTarget.Workspace); tree.refresh();
    }),
    vscode.commands.registerCommand("syncforge.uploadCurrentFile", async () => {
      const root = workspaceRoot(), doc = vscode.window.activeTextEditor?.document;
      if (!root || !doc || doc.isUntitled || doc.uri.scheme !== "file") return;
      const relative = path.relative(root, doc.uri.fsPath);
      if (relative.startsWith("..") || path.isAbsolute(relative)) { void vscode.window.showWarningMessage("File is outside the workspace."); return; }
      await runUpload([{ localPath: doc.uri.fsPath, relativePath: relative, size: Buffer.byteLength(doc.getText()) }], root);
    }),
    vscode.commands.registerCommand("syncforge.syncWorkspace", async () => {
      const root = workspaceRoot(); if (!root) return;
      const patterns = cfg().get<string[]>("exclude", []);
      status.text = "$(sync~spin) SyncForge: scanning";
      const files = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "SyncForge: scanning workspace" }, () => scanWorkspace(root, patterns));
      if (!files.length) { status.text = "$(cloud-sync) SyncForge"; void vscode.window.showInformationMessage("SyncForge: no eligible files found."); return; }
      await runUpload(files, root);
    }),
    vscode.workspace.onDidSaveTextDocument(async document => {
      if (!enabled() || !cfg().get<boolean>("uploadOnSave", false)) return;
      const root = workspaceRoot(); if (!root || document.uri.scheme !== "file") return;
      const relative = path.relative(root, document.uri.fsPath);
      if (relative.startsWith("..") || path.isAbsolute(relative)) return;
      if (isExcluded(relative, cfg().get<string[]>("exclude", []))) return;
      await runUpload([{ localPath: document.uri.fsPath, relativePath: relative, size: Buffer.byteLength(document.getText()) }], root);
    })
  );
}
export function deactivate(): void {}
