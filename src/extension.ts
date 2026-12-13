import * as vscode from "vscode";
import * as path from "node:path";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import { ServerStore } from "./serverStore";
import { ServerProfile, TransferItem } from "./types";
import { scanWorkspace } from "./scanner";
import { uploadItems } from "./engine";
import { createTransport, joinRemote, RemoteEntry } from "./transport";
import { isExcluded } from "./excludes";
import { SyncForgeTreeProvider } from "./activity";
import { ServerManager } from "./serverManager";
import { RemoteExplorerProvider, RemoteNode, RemoteConnection } from "./remoteExplorer";
import { WorkspaceOverrideManager } from "./workspaceOverrideManager";

interface AutoUploadPath { path: string; recursive: boolean; }
interface WorkspaceServerOverrides { remoteRoot?: string; uploadOnSave?: boolean; syncRemove?: boolean; }
let store: ServerStore;
let tree: SyncForgeTreeProvider;
let status: vscode.StatusBarItem;
let serverManager: ServerManager;
let workspaceOverrideManager: WorkspaceOverrideManager;
let active = new Set<string>();
let remoteActivityTree: RemoteExplorerProvider | undefined;
let remoteExplorerTree: RemoteExplorerProvider | undefined;

function cfg(root?: string) { const folder = root ? workspaceFor(root) : undefined; return vscode.workspace.getConfiguration("syncforge", folder?.uri); }
function enabled(root?: string): boolean { return cfg(root).get<boolean>("enabled", true); }
function workspaceOverrides(serverId: string, root?: string): WorkspaceServerOverrides {
  const all = cfg(root).get<Record<string, WorkspaceServerOverrides>>("serverOverrides", {});
  return all[serverId] ?? {};
}
async function updateWorkspaceOverrides(serverId: string, value: WorkspaceServerOverrides, root: string): Promise<void> {
  const config = cfg(root);
  const all = config.get<Record<string, WorkspaceServerOverrides>>("serverOverrides", {});
  if (Object.keys(value).length) all[serverId] = value; else delete all[serverId];
  await config.update("serverOverrides", all, vscode.ConfigurationTarget.Workspace);
}
function workspaceFor(targetPath?: string): vscode.WorkspaceFolder | undefined {
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (!targetPath) return folders[0];
  return folders
    .filter(folder => {
      const relative = path.relative(folder.uri.fsPath, targetPath);
      return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
    })
    .sort((a, b) => b.uri.fsPath.length - a.uri.fsPath.length)[0];
}
function workspaceRoot(targetPath?: string): string | undefined { return workspaceFor(targetPath)?.uri.fsPath; }
function relativePath(root: string, target: string): string {
  const relative = path.relative(root, target);
  if (!relative || relative === ".") return "";
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("Selected resource is outside the workspace.");
  return relative;
}
function selectedPath(uri?: vscode.Uri): string | undefined {
  const target = uri?.scheme === "file" ? uri.fsPath : vscode.window.activeTextEditor?.document.uri.scheme === "file" ? vscode.window.activeTextEditor.document.uri.fsPath : undefined;
  return target;
}
async function chooseServer(): Promise<ServerProfile | undefined> {
  const servers = await store.list(false);
  if (!servers.length) { void vscode.window.showInformationMessage("No global servers configured. Run SyncForge: Manage Global Servers."); return; }
  const picked = await vscode.window.showQuickPick(servers.map(s => ({ label: s.name, description: `${s.protocol} · ${s.username}@${s.host}:${s.port}`, server: s })), { placeHolder: "Choose a global SyncForge server" });
  return picked?.server;
}
async function manageServers(): Promise<void> { await serverManager.open(); }

async function remoteConnection(): Promise<RemoteConnection | undefined> {
  const root=workspaceRoot(); if(!root)return;
  const id=cfg(root).get<string>("serverId","");
  const profile=id?await store.get(id):undefined; if(!profile)return;
  const overrides=workspaceOverrides(profile.id,root);
  const remoteRoot=(overrides.remoteRoot??cfg(root).get<string>("remotePath",""))||profile.remoteRoot||"/";
  const credentials=await credentialsFor(profile); if(!credentials)return;
  return {profile,remoteRoot,transport:await createTransport(profile,credentials)};
}
async function downloadRemoteNode(nodeOrNodes: RemoteNode | RemoteNode[], selected?: RemoteNode[]): Promise<void> {
  const nodes = (Array.isArray(nodeOrNodes) ? nodeOrNodes : selected?.length ? selected : [nodeOrNodes]).filter(node => node?.remotePath);
  if (nodes.length > 1) { for (const node of nodes) await downloadRemoteNode(node); return; }
  const node = nodes[0]; const root=workspaceRoot(); if(!root||!node)return; const target=path.join(root,...node.relativePath.split("/"));
  let conn:RemoteConnection|undefined;
  try {
    if(node.entryType==="file"){try{await fs.access(target);const choice=await vscode.window.showWarningMessage(`Overwrite local ${node.relativePath}?`,"Overwrite","Cancel");if(choice!=="Overwrite")return;}catch{}}
    conn=await remoteConnection();if(!conn){void vscode.window.showWarningMessage("Assign a server to this workspace first.");return;}await conn.transport.connect();
    const recursive=async(remote:string,local:string):Promise<void>=>{await fs.mkdir(local,{recursive:true});for(const e of await conn!.transport.listDirectory(remote)){if(e.type==="other")continue;const rp=joinRemote(remote,e.name),lp=path.join(local,e.name);if(e.type==="directory")await recursive(rp,lp);else{await fs.mkdir(path.dirname(lp),{recursive:true});await conn!.transport.download(rp,lp);}}};
    if(node.entryType==="directory")await recursive(node.remotePath,target);else{await fs.mkdir(path.dirname(target),{recursive:true});await conn.transport.download(node.remotePath,target);}
    void vscode.window.showInformationMessage(`Downloaded ${node.relativePath}`);
  }catch(e){void vscode.window.showErrorMessage(`Download failed: ${e instanceof Error?e.message:String(e)}`);}finally{if(conn)await conn.transport.close().catch(()=>undefined);}
}
async function uploadLocalNode(uri?:vscode.Uri):Promise<void>{
  const target=selectedPath(uri);if(!target)return;const root=workspaceRoot(target);if(!root)return;
  try{const rel=relativePath(root,target),stat=await fs.stat(target),patterns=cfg(root).get<string[]>("exclude",[]);
    const items=stat.isDirectory()?await scanWorkspace(target,patterns):[{localPath:target,relativePath:rel,size:stat.size}];
    const mapped=items.map(i=>({...i,relativePath:(stat.isDirectory()?path.posix.join(rel.split(path.sep).join("/"),i.relativePath.split(path.sep).join("/")):rel.split(path.sep).join("/"))}));
    await runUpload(mapped,target,root);
  }catch(e){void vscode.window.showErrorMessage(`Upload failed: ${e instanceof Error?e.message:String(e)}`);}
}
async function uploadRemoteNode(nodeOrNodes: RemoteNode | RemoteNode[], selected?: RemoteNode[]): Promise<void> {
  const nodes = (Array.isArray(nodeOrNodes) ? nodeOrNodes : selected?.length ? selected : [nodeOrNodes]).filter(node => node?.relativePath);
  if (nodes.length > 1) { for (const node of nodes) await uploadRemoteNode(node); return; }
  const node = nodes[0]; const root = workspaceRoot(); if (!root || !node) return;
  const localPath = path.join(root, ...node.relativePath.split("/"));
  try { await fs.access(localPath); await uploadLocalNode(vscode.Uri.file(localPath)); remoteActivityTree?.refresh(); remoteExplorerTree?.refresh(); }
  catch { void vscode.window.showWarningMessage(`No matching local item exists: ${node.relativePath}`); }
}
async function createRemoteFolder(node?: RemoteNode): Promise<void> {
  const name = await vscode.window.showInputBox({
    title: "Create Remote Folder",
    prompt: "Folder name (created on the assigned remote server)",
    placeHolder: "new-folder",
    validateInput: value => {
      const trimmed = value.trim();
      if (!trimmed) return "Folder name is required.";
      if (trimmed === "." || trimmed === ".." || /[\\/]/.test(trimmed)) return "Enter a folder name without path separators.";
      if (/[<>:"|?*\x00-\x1f]/.test(trimmed)) return "Folder name contains unsupported characters.";
      return undefined;
    }
  });
  if (!name?.trim()) return;
  let conn: RemoteConnection | undefined;
  try {
    conn = await remoteConnection();
    if (!conn) { void vscode.window.showWarningMessage("Assign a server to this workspace first."); return; }
    await conn.transport.connect();
    const parent = node?.entryType === "directory"
      ? node.remotePath
      : node?.remotePath
        ? node.remotePath.substring(0, node.remotePath.lastIndexOf("/")) || "/"
        : conn.remoteRoot;
    const target = joinRemote(parent, name.trim());
    await conn.transport.ensureDirectory(target);
    remoteActivityTree?.refresh();
    remoteExplorerTree?.refresh();
    void vscode.window.showInformationMessage(`Created remote folder: ${target}`);
  } catch (error) {
    void vscode.window.showErrorMessage(`Create folder failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    if (conn) await conn.transport.close().catch(() => undefined);
  }
}

async function createRemoteFile(node?: RemoteNode): Promise<void> {
  const name = await vscode.window.showInputBox({
    title: "Create Remote File",
    prompt: "File name (an empty file will be created on the remote server)",
    placeHolder: "index.php",
    validateInput: value => {
      const trimmed = value.trim();
      if (!trimmed) return "File name is required.";
      if (trimmed === "." || trimmed === ".." || /[\\/]/.test(trimmed)) return "Enter a file name without path separators.";
      if (/[<>:"|?*\x00-\x1f]/.test(trimmed)) return "File name contains unsupported characters.";
      return undefined;
    }
  });
  if (!name?.trim()) return;
  let conn: RemoteConnection | undefined;
  let tempDirectory: string | undefined;
  try {
    conn = await remoteConnection();
    if (!conn) { void vscode.window.showWarningMessage("Assign a server to this workspace first."); return; }
    await conn.transport.connect();
    const parent = node?.entryType === "directory"
      ? node.remotePath
      : node?.remotePath
        ? node.remotePath.substring(0, node.remotePath.lastIndexOf("/")) || "/"
        : conn.remoteRoot;
    const target = joinRemote(parent, name.trim());
    const existing = (await conn.transport.listDirectory(parent)).some(entry => entry.name === name.trim());
    if (existing) { void vscode.window.showWarningMessage(`A remote item named "${name.trim()}" already exists.`); return; }
    tempDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "syncforge-"));
    const localPath = path.join(tempDirectory, name.trim());
    await fs.writeFile(localPath, "");
    await conn.transport.upload({ localPath, relativePath: name.trim(), size: 0 }, target);
    remoteActivityTree?.refresh();
    remoteExplorerTree?.refresh();
    void vscode.window.showInformationMessage(`Created remote file: ${target}`);
  } catch (error) {
    void vscode.window.showErrorMessage(`Create file failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    if (conn) await conn.transport.close().catch(() => undefined);
    if (tempDirectory) await fs.rm(tempDirectory, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function deleteRemoteNode(nodeOrNodes: RemoteNode | RemoteNode[], selected?: RemoteNode[]): Promise<void> {
  const requested = (Array.isArray(nodeOrNodes) ? nodeOrNodes : selected?.length ? selected : [nodeOrNodes]).filter(node => node?.remotePath);
  const unique = [...new Map(requested.map(node => [node.remotePath, node])).values()];
  const nodes = unique.filter(node => !unique.some(parent => parent !== node && parent.entryType === "directory" && node.remotePath.startsWith(parent.remotePath.replace(/\/$/, "") + "/")));
  if (!nodes.length) return;
  const summary = nodes.length === 1
    ? `Permanently delete remote ${nodes[0].entryType === "directory" ? "folder" : "file"} "${nodes[0].relativePath}"?`
    : `Permanently delete ${nodes.length} selected remote items? This cannot be undone.`;
  const choice = await vscode.window.showWarningMessage(summary, { modal: true }, "Delete");
  if (choice !== "Delete") return;
  let conn: RemoteConnection | undefined;
  const failed: string[] = [];
  let deleted = 0;
  try {
    conn = await remoteConnection();
    if (!conn) { void vscode.window.showWarningMessage("Assign a server to this workspace first."); return; }
    await conn.transport.connect();
    for (const node of nodes) {
      try {
        if (node.entryType === "directory") await conn.transport.removeDirectory(node.remotePath);
        else await conn.transport.removeFile(node.remotePath);
        deleted++;
      } catch (error) {
        failed.push(`${node.relativePath}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    remoteActivityTree?.refresh();
    remoteExplorerTree?.refresh();
    if (failed.length) void vscode.window.showWarningMessage(`Deleted ${deleted} item(s); ${failed.length} failed: ${failed.slice(0, 3).join(" · ")}`);
    else void vscode.window.showInformationMessage(`Deleted ${deleted} remote item(s).`);
  } catch (error) {
    void vscode.window.showErrorMessage(`Delete failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    if (conn) await conn.transport.close().catch(() => undefined);
  }
}

async function renameRemoteNode(node:RemoteNode):Promise<void>{
  if(!node?.remotePath)return;const oldName=node.remotePath.split("/").pop()||"";
  const name=await vscode.window.showInputBox({prompt:"New remote name (same directory)",value:oldName,validateInput:v=>!v.trim()||/[\\/]/.test(v)?"Enter a valid name without path separators.":undefined});
  if(!name||name===oldName)return;let conn:RemoteConnection|undefined;
  try{conn=await remoteConnection();if(!conn)return;await conn.transport.connect();const parent=node.remotePath.substring(0,node.remotePath.lastIndexOf("/"))||"/";const newPath=joinRemote(parent,name);await conn.transport.rename(node.remotePath,newPath);
    const root=workspaceRoot();if(root){const oldLocal=path.join(root,...node.relativePath.split("/")),newLocal=path.join(path.dirname(oldLocal),name);try{await fs.access(oldLocal);await fs.rename(oldLocal,newLocal);}catch{}}
    remoteActivityTree?.refresh();remoteExplorerTree?.refresh();void vscode.window.showInformationMessage("Remote rename completed.");
  }catch(e){void vscode.window.showErrorMessage(`Rename failed: ${e instanceof Error?e.message:String(e)}`);}finally{if(conn)await conn.transport.close().catch(()=>undefined);}
}
async function moveRemoteNode(node: RemoteNode): Promise<void> {
  if (!node?.remotePath) return;
  let conn: RemoteConnection | undefined;
  try {
    conn = await remoteConnection();
    if (!conn) { void vscode.window.showWarningMessage("Assign a server to this workspace first."); return; }
    const destinationInput = await vscode.window.showInputBox({
      title: "Move Remote Item",
      prompt: "Destination directory on the same remote server",
      value: conn.remoteRoot,
      placeHolder: "/var/www/site/uploads",
      ignoreFocusOut: true,
      validateInput: value => value.trim() ? undefined : "Destination directory is required."
    });
    if (destinationInput === undefined) return;
    await conn.transport.connect();
    const destination = destinationInput.trim().replace(/\\/g, "/").replace(/\\/$/, "") || "/";
    await conn.transport.testDirectory(destination);
    const sourceParent = node.remotePath.substring(0, node.remotePath.lastIndexOf("/")) || "/";
    const name = node.remotePath.split("/").pop() || "";
    const target = joinRemote(destination, name);
    if (target === node.remotePath) return;
    if (node.entryType === "directory" && target.startsWith(node.remotePath.replace(/\\/$/, "") + "/")) {
      throw new Error("A directory cannot be moved into itself or one of its descendants.");
    }
    const exists = (await conn.transport.listDirectory(destination)).some(entry => entry.name === name);
    if (exists) throw new Error(`The destination already contains "${name}".`);
    await conn.transport.rename(node.remotePath, target);
    remoteActivityTree?.refresh();
    remoteExplorerTree?.refresh();
    void vscode.window.showInformationMessage(`Moved remote item to ${target}`);
  } catch (error) {
    void vscode.window.showErrorMessage(`Move failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    if (conn) await conn.transport.close().catch(() => undefined);
  }
}

async function syncWorkspaceBidirectional():Promise<void>{
  const root=workspaceRoot();if(!root)return;let conn:RemoteConnection|undefined;
  try{
    conn=await remoteConnection();if(!conn){void vscode.window.showWarningMessage("Assign a server to this workspace first.");return;}await conn.transport.connect();
    const local=await scanWorkspace(root,cfg(root).get<string[]>("exclude",[])),localMap=new Map<string,TransferItem&{mtime:number}>();
    for(const i of local){const st=await fs.stat(i.localPath);localMap.set(i.relativePath.split(path.sep).join("/"),{...i,mtime:st.mtimeMs});}
    const remoteMap=new Map<string,RemoteEntry&{relativePath:string;remotePath:string}>();
    const walk=async(remoteDir:string,rel:string):Promise<void>=>{for(const e of await conn!.transport.listDirectory(remoteDir)){if(e.type==="other")continue;const rp=joinRemote(remoteDir,e.name),rr=rel?rel+"/"+e.name:e.name;if(e.type==="directory")await walk(rp,rr);else remoteMap.set(rr,{...e,relativePath:rr,remotePath:rp});}};
    await walk(conn.remoteRoot,"");const keys=[...new Set([...localMap.keys(),...remoteMap.keys()])];let uploaded=0,downloaded=0,skipped=0;
    const creds=await store.credentials(conn.profile.id);
    for(const key of keys){const l=localMap.get(key),r=remoteMap.get(key);
      if(l&&!r){await uploadItems(conn.profile,creds,[l],{workspaceRoot:root,remoteRoot:conn.remoteRoot});uploaded++;continue;}
      if(r&&!l){const dest=path.join(root,...key.split("/"));await fs.mkdir(path.dirname(dest),{recursive:true});await conn.transport.download(r.remotePath,dest);downloaded++;continue;}
      if(!l||!r)continue;
      if(r.modifiedTime&&Math.abs(l.mtime-r.modifiedTime)<=2000&&l.size===r.size){skipped++;continue;}
      if(r.modifiedTime&&l.mtime>r.modifiedTime+2000){await uploadItems(conn.profile,creds,[l],{workspaceRoot:root,remoteRoot:conn.remoteRoot});uploaded++;continue;}
      if(r.modifiedTime&&r.modifiedTime>l.mtime+2000){await conn.transport.download(r.remotePath,l.localPath);downloaded++;continue;}
      if(l.size===r.size&&!r.modifiedTime){skipped++;continue;}
      const pick=await vscode.window.showQuickPick([{label:"Upload local",description:`${key} · Local wins`,value:"upload"},{label:"Download remote",description:`${key} · Remote wins`,value:"download"},{label:"Skip",value:"skip"}],{placeHolder:`Conflict: ${key} (timestamps unavailable/equal)`});
      if(pick?.value==="upload"){await uploadItems(conn.profile,creds,[l],{workspaceRoot:root,remoteRoot:conn.remoteRoot});uploaded++;}else if(pick?.value==="download"){await conn.transport.download(r.remotePath,l.localPath);downloaded++;}else skipped++;
    }
    void vscode.window.showInformationMessage(`Sync complete · Uploaded ${uploaded}, downloaded ${downloaded}, skipped ${skipped}`);
  }catch(e){void vscode.window.showErrorMessage(`Sync failed: ${e instanceof Error?e.message:String(e)}`);}finally{if(conn)await conn.transport.close().catch(()=>undefined);remoteActivityTree?.refresh();remoteExplorerTree?.refresh();}
}

async function resolveProfile(root?: string): Promise<{ profile: ServerProfile; remoteRoot: string; uploadOnSave: boolean; syncRemove: boolean } | undefined> {
  if (!root || !workspaceFor(root)) { void vscode.window.showWarningMessage("Open a workspace folder first and select a resource inside it."); return; }
  const workspaceConfig = cfg(root);
  const id = workspaceConfig.get<string>("serverId", "");
  let profile = id ? await store.get(id) : undefined;
  if (!profile) {
    profile = await chooseServer(); if (!profile) return;
    const persist = await vscode.window.showQuickPick([{ label: "Use for this workspace", value: true }, { label: "Only this operation", value: false }], { placeHolder: "Assign selected server to workspace?" });
    if (!persist) return;
    if (persist.value) await workspaceConfig.update("serverId", profile.id, vscode.ConfigurationTarget.Workspace);
  }
  const overrides = workspaceOverrides(profile.id, root);
  const legacyUpload = workspaceConfig.inspect<boolean>("uploadOnSave");
  const legacyUploadOverride = legacyUpload?.workspaceValue ?? legacyUpload?.workspaceFolderValue;
  const legacyRemotePath = workspaceConfig.get<string>("remotePath", "");
  const legacySyncRemove = workspaceConfig.inspect<boolean>("syncRemove");
  const legacySyncRemoveOverride = legacySyncRemove?.workspaceValue ?? legacySyncRemove?.workspaceFolderValue;
  return { profile, remoteRoot: overrides.remoteRoot ?? (legacyRemotePath || undefined) ?? profile.remoteRoot ?? "/", uploadOnSave: overrides.uploadOnSave ?? legacyUploadOverride ?? profile.uploadOnSave ?? false, syncRemove: overrides.syncRemove ?? legacySyncRemoveOverride ?? profile.syncRemove ?? false };
}
async function credentialsFor(profile: ServerProfile) {
  let credentials = await store.credentials(profile.id);
  if (!credentials.password && !profile.privateKeyPath) {
    const password = await vscode.window.showInputBox({ prompt: `Password for ${profile.name}`, password: true, ignoreFocusOut: true });
    if (password === undefined) return;
    await store.save(profile, { password }); credentials = await store.credentials(profile.id);
  }
  return credentials;
}
async function runUpload(items: TransferItem[], key: string, root: string, directories: string[] = []): Promise<void> {
  if (!enabled(root)) { void vscode.window.showWarningMessage("SyncForge is disabled in this workspace."); return; }
  if (!items.length && !directories.length) { void vscode.window.showInformationMessage("No eligible files or folders found."); return; }
  if (active.has(key)) { void vscode.window.showWarningMessage("A SyncForge operation is already running for this resource."); return; }
  const resolved = await resolveProfile(root); if (!resolved) return;
  const credentials = await credentialsFor(resolved.profile); if (!credentials) return;
  active.add(key); status.text = "$(cloud-upload)"; status.tooltip = "Upload in progress";
  try {
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "SyncForge upload", cancellable: true }, async (progress, token) => {
      const controller = new AbortController(); token.onCancellationRequested(() => controller.abort());
      await uploadItems(resolved.profile, credentials, items, { workspaceRoot: root, remoteRoot: resolved.remoteRoot, directories, concurrency: 2, signal: controller.signal,
        onProgress: p => { progress.report({ message: `${p.completed}/${p.total} · ${p.current ?? ""}`, increment: p.total ? 100 / p.total : 100 }); status.text = `$(cloud-upload) ${p.completed}/${p.total}`; status.tooltip = `Uploading ${p.current ?? ""}`; }
      });
    });
    void vscode.window.showInformationMessage(items.length ? `Uploaded ${items.length} file(s).` : `Created ${directories.length} remote folder(s).`);
  } catch (error) { void vscode.window.showErrorMessage(`SyncForge upload failed: ${error instanceof Error ? error.message : String(error)}`); }
  finally { active.delete(key); status.text = "$(sync)"; status.tooltip = "Upload workspace"; }
}
async function uploadSelectedResources(uri?: vscode.Uri, selectedUris?: vscode.Uri[]): Promise<void> {
  const candidates = [...new Map([...(selectedUris ?? []), ...(uri ? [uri] : [])]
    .filter(item => item?.scheme === "file")
    .map(item => [item.fsPath, item])).values()];
  if (!candidates.length) return;
  const root = workspaceRoot(candidates[0].fsPath);
  if (!root) return;
  const excludes = cfg(root).get<string[]>("exclude", []);
  const selected = candidates.filter(item => workspaceRoot(item.fsPath) === root);
  const items = new Map<string, TransferItem>();
  const directories = new Set<string>();
  const collectDirectories = async (directory: string): Promise<void> => {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const absolute = path.join(directory, entry.name);
      const relative = relativePath(root, absolute).split(path.sep).join("/");
      if (isExcluded(relative, excludes)) continue;
      if (entry.isDirectory()) {
        directories.add(relative);
        await collectDirectories(absolute);
      }
    }
  };
  try {
    for (const resource of selected) {
      const target = resource.fsPath;
      const relative = relativePath(root, target);
      if (!relative) continue;
      const stat = await fs.stat(target);
      if (stat.isDirectory()) {
        directories.add(relative.split(path.sep).join("/"));
        await collectDirectories(target);
        const scanned = await scanWorkspace(target, excludes);
        for (const item of scanned) {
          const workspaceRelative = relativePath(root, item.localPath).split(path.sep).join("/");
          if (!isExcluded(workspaceRelative, excludes)) items.set(item.localPath, { ...item, relativePath: workspaceRelative });
        }
      } else if (stat.isFile() && !isExcluded(relative, excludes)) {
        items.set(target, { localPath: target, relativePath: relative.split(path.sep).join("/"), size: stat.size });
      }
    }
    const ordered = [...items.values()].sort((a, b) => a.relativePath.localeCompare(b.relativePath));
    if (!ordered.length && !directories.size) {
      void vscode.window.showInformationMessage("No eligible files or folders found in the selected resources.");
      return;
    }
    await runUpload(ordered, selected.map(item => item.fsPath).sort().join("|"), root, [...directories].sort());
  } catch (error) {
    void vscode.window.showErrorMessage(`Upload failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
async function uploadSelectedFile(uri?: vscode.Uri): Promise<void> {
  const target = selectedPath(uri); if (!target) return;
  const root = workspaceRoot(target); if (!root) return;
  try {
    const relative = relativePath(root, target); if (!relative) return;
    const stat = await fs.stat(target); if (!stat.isFile()) { void vscode.window.showWarningMessage("Select a file to use Upload File."); return; }
    await runUpload([{ localPath: target, relativePath: relative, size: stat.size }], target, root);
  } catch (error) { void vscode.window.showErrorMessage(`SyncForge: ${error instanceof Error ? error.message : String(error)}`); }
}
async function uploadSelectedFolder(uri?: vscode.Uri): Promise<void> {
  const target = selectedPath(uri); if (!target) return;
  const root = workspaceRoot(target); if (!root) return;
  try {
    const stat = await fs.stat(target); if (!stat.isDirectory()) { void vscode.window.showWarningMessage("Select a folder to use Upload Folder."); return; }
    const excludes = cfg(root).get<string[]>("exclude", []);
    const scanned = await scanWorkspace(target, excludes);
    const items = scanned.map(item => ({ ...item, relativePath: relativePath(root, item.localPath) }))
      .filter(item => !isExcluded(item.relativePath, excludes));
    await runUpload(items, target, root);
  } catch (error) { void vscode.window.showErrorMessage(`SyncForge folder upload failed: ${error instanceof Error ? error.message : String(error)}`); }
}
async function downloadSelected(uri: vscode.Uri | undefined, expectedDirectory: boolean): Promise<void> {
  const target = selectedPath(uri); if (!target) return;
  const root = workspaceRoot(target); if (!root) return;
  if (!enabled()) return;
  let transport: Awaited<ReturnType<typeof createTransport>> | undefined;
  try {
    const relative = relativePath(root, target); if (!relative) throw new Error("Select a file or folder inside the workspace.");
    const stat = await fs.stat(target);
    if (stat.isDirectory() !== expectedDirectory) throw new Error(expectedDirectory ? "Select a folder to download." : "Select a file to download.");
    const resolved = await resolveProfile(root); if (!resolved) return;
    const credentials = await credentialsFor(resolved.profile); if (!credentials) return;
    transport = await createTransport(resolved.profile, credentials);
    const remoteTarget = joinRemote(resolved.remoteRoot, relative);
    status.text = "$(cloud-download)"; status.tooltip = `Downloading ${relative}`;
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: expectedDirectory ? "SyncForge folder download" : "SyncForge file download", cancellable: false }, async progress => {
      await transport!.connect();
      if (!expectedDirectory) {
        await fs.mkdir(path.dirname(target), { recursive: true });
        progress.report({ message: relative });
        await transport!.download(remoteTarget, target);
      } else {
        let completed = 0;
        const downloadDirectory = async (remoteDir: string, localDir: string): Promise<void> => {
          await fs.mkdir(localDir, { recursive: true });
          const entries = await transport!.listDirectory(remoteDir);
          for (const entry of entries) {
            if (entry.type === "other" || entry.name === "." || entry.name === "..") continue;
            const remoteChild = joinRemote(remoteDir, entry.name);
            const localChild = path.join(localDir, entry.name);
            if (entry.type === "directory") await downloadDirectory(remoteChild, localChild);
            else {
              await fs.mkdir(path.dirname(localChild), { recursive: true });
              await transport!.download(remoteChild, localChild);
              completed++;
              progress.report({ message: `${completed} file(s) · ${path.relative(target, localChild)}` });
            }
          }
        };
        await downloadDirectory(remoteTarget, target);
      }
    });
    void vscode.window.showInformationMessage(`SyncForge: downloaded ${relative}.`);
  } catch (error) { void vscode.window.showErrorMessage(`SyncForge download failed: ${error instanceof Error ? error.message : String(error)}`); }
  finally {
    if (transport) await transport.close().catch(() => undefined);
    status.text = "$(sync)"; status.tooltip = "Upload workspace";
  }
}
async function toggleUploadAfterSave(uri?: vscode.Uri): Promise<void> {
  const target = selectedPath(uri); if (!target) return;
  const root = workspaceRoot(target); if (!root) return;
  try {
    const relative = relativePath(root, target); if (!relative) throw new Error("Select a file or folder inside the workspace.");
    const stat = await fs.stat(target);
    const entries = contextState().get<AutoUploadPath[]>("uploadAfterSavePaths", []);
    const index = entries.findIndex(item => item.path === relative);
    if (index >= 0) entries.splice(index, 1);
    else entries.push({ path: relative, recursive: stat.isDirectory() });
    await contextState().update("uploadAfterSavePaths", entries);
    void vscode.window.showInformationMessage(index >= 0 ? `Upload After Save disabled for ${relative}.` : `Upload After Save enabled for ${relative}.`);
  } catch (error) { void vscode.window.showErrorMessage(`SyncForge: ${error instanceof Error ? error.message : String(error)}`); }
}
let extensionContext: vscode.ExtensionContext;
function contextState(): vscode.Memento { return extensionContext.workspaceState; }
async function addToExclude(uri?: vscode.Uri): Promise<void> {
  const target = selectedPath(uri); if (!target) return;
  const root = workspaceRoot(target); if (!root) return;
  try {
    const relative = relativePath(root, target); if (!relative) throw new Error("The workspace root cannot be excluded from this menu.");
    const stat = await fs.stat(target);
    const pattern = stat.isDirectory() ? `${relative.split(path.sep).join("/")}/**` : relative.split(path.sep).join("/");
    const config = cfg();
    const patterns = config.get<string[]>("exclude", []);
    if (patterns.includes(pattern)) { void vscode.window.showInformationMessage("This resource is already excluded."); return; }
    await config.update("exclude", [...patterns, pattern], vscode.ConfigurationTarget.Workspace);
    void vscode.window.showInformationMessage(`Added to SyncForge exclusions: ${pattern}`);
  } catch (error) { void vscode.window.showErrorMessage(`SyncForge: ${error instanceof Error ? error.message : String(error)}`); }
}
async function configureWorkspaceOverrides(): Promise<void> {
  const root = workspaceRoot();
  if (!root) { void vscode.window.showWarningMessage("Open a workspace before configuring overrides."); return; }
  const resolved = await resolveProfile(root);
  if (!resolved) return;
  const current = workspaceOverrides(resolved.profile.id, root);
  const field = await vscode.window.showQuickPick([
    { label: "Remote Path", description: current.remoteRoot ?? `Inherit: ${resolved.profile.remoteRoot || "/"}`, value: "remoteRoot" },
    { label: "Upload After Save", description: current.uploadOnSave === undefined ? `Inherit: ${resolved.profile.uploadOnSave ? "On" : "Off"}` : current.uploadOnSave ? "Workspace override: On" : "Workspace override: Off", value: "uploadOnSave" },
    { label: "Sync Remove", description: current.syncRemove === undefined ? `Inherit: ${resolved.profile.syncRemove ? "On" : "Off"}` : current.syncRemove ? "Workspace override: On" : "Workspace override: Off", value: "syncRemove" },
    { label: "Reset All Overrides", description: "Use this server's defaults in this workspace", value: "reset" }
  ], { placeHolder: `Workspace overrides · ${resolved.profile.name}` });
  if (!field) return;
  if (field.value === "reset") { await updateWorkspaceOverrides(resolved.profile.id, {}, root); void vscode.window.showInformationMessage("Workspace overrides cleared. Server defaults are now active."); return; }
  if (field.value === "remoteRoot") {
    const value = await vscode.window.showInputBox({ prompt: "Workspace remote path (empty to inherit server default)", value: current.remoteRoot ?? "", ignoreFocusOut: true });
    if (value === undefined) return;
    if (value.trim()) current.remoteRoot = value.trim(); else delete current.remoteRoot;
  } else {
    const key = field.value as "uploadOnSave" | "syncRemove";
    const value = await vscode.window.showQuickPick([{ label: "Inherit server default", value: "inherit" }, { label: "Enabled", value: "true" }, { label: "Disabled", value: "false" }], { placeHolder: field.label });
    if (!value) return;
    if (value.value === "inherit") delete current[key]; else current[key] = value.value === "true";
  }
  await updateWorkspaceOverrides(resolved.profile.id, current, root);
  void vscode.window.showInformationMessage(`Workspace override updated for ${resolved.profile.name}.`);
}
async function downloadRemoteFile(): Promise<void> {
  const root = workspaceRoot();
  if (!enabled(root)) return; if (!root) return;
  const resolved = await resolveProfile(root); if (!resolved) return;
  const remotePath = await vscode.window.showInputBox({ prompt: "Remote absolute file path", placeHolder: "/var/www/site/file.ext", ignoreFocusOut: true });
  if (!remotePath) return;
  const defaultName = path.posix.basename(remotePath.replace(/\\/g, "/"));
  const target = await vscode.window.showSaveDialog({ saveLabel: "Download with SyncForge", defaultUri: vscode.Uri.file(path.join(root, defaultName)) });
  if (!target) return;
  const credentials = await credentialsFor(resolved.profile); if (!credentials) return;
  const transport = await createTransport(resolved.profile, credentials);
  status.text = "$(cloud-download)"; status.tooltip = `Downloading ${remotePath}`;
  try {
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "SyncForge download", cancellable: false }, async progress => {
      progress.report({ message: defaultName });
      await transport.connect(); await transport.download(remotePath, target.fsPath);
    });
    void vscode.window.showInformationMessage(`Downloaded ${defaultName} to ${target.fsPath}`);
  } catch (error) { void vscode.window.showErrorMessage(`SyncForge download failed: ${error instanceof Error ? error.message : String(error)}`); }
  finally { await transport.close().catch(() => undefined); status.text = "$(sync)"; status.tooltip = "Upload workspace"; }
}
const deleteWatchers = new Map<string, vscode.FileSystemWatcher>();
function watchWorkspaceFolder(folder: vscode.WorkspaceFolder): void {
  const key = folder.uri.toString();
  if (deleteWatchers.has(key)) return;
  const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, "**/*"));
  watcher.onDidDelete(async uri => {
    const root = folder.uri.fsPath;
    if (!enabled(root)) return;
    let relative: string;
    try { relative = relativePath(root, uri.fsPath); } catch { return; }
    if (!relative || isExcluded(relative, cfg(root).get<string[]>("exclude", []))) return;
    // A rapid recreate/save after deletion must not delete the newly uploaded remote file.
    try { await fs.access(uri.fsPath); return; } catch { /* The local file is still absent. */ }
    const profileId = vscode.workspace.getConfiguration("syncforge", folder.uri).get<string>("serverId", "");
    if (!profileId) return;
    const profile = await store.get(profileId);
    if (!profile) return;
    const overrides = workspaceOverrides(profileId, root);
    const folderConfig = vscode.workspace.getConfiguration("syncforge", folder.uri);
    const legacySyncRemove = folderConfig.inspect<boolean>("syncRemove");
    const legacySyncRemoveOverride = legacySyncRemove?.workspaceValue ?? legacySyncRemove?.workspaceFolderValue;
    if (!(overrides.syncRemove ?? legacySyncRemoveOverride ?? profile.syncRemove ?? false)) return;
    const remoteRoot = overrides.remoteRoot ?? (folderConfig.get<string>("remotePath", "") || undefined) ?? profile.remoteRoot ?? "/";
    let transport: Awaited<ReturnType<typeof createTransport>> | undefined;
    try {
      const credentials = await credentialsFor(profile);
      if (!credentials) return;
      transport = await createTransport(profile, credentials);
      await transport.connect();
      await transport.removeFile(joinRemote(remoteRoot, relative));
      void vscode.window.showInformationMessage(`SyncForge: removed remote file ${relative}.`);
    } catch (error) {
      void vscode.window.showErrorMessage(`SyncForge remote delete failed for ${relative}: ${error instanceof Error ? error.message : String(error)}`);
    } finally { if (transport) await transport.close().catch(() => undefined); }
  });
  deleteWatchers.set(key, watcher);
  extensionContext.subscriptions.push(watcher);
}
function refreshDeleteWatchers(): void {
  const folders = vscode.workspace.workspaceFolders ?? [];
  const activeUris = new Set(folders.map(folder => folder.uri.toString()));
  for (const [key, watcher] of deleteWatchers) if (!activeUris.has(key)) { watcher.dispose(); deleteWatchers.delete(key); }
  for (const folder of folders) watchWorkspaceFolder(folder);
}
export function activate(context: vscode.ExtensionContext): void {
  extensionContext = context;
  store = new ServerStore(context);
  refreshDeleteWatchers();
  context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(() => refreshDeleteWatchers())); tree = new SyncForgeTreeProvider(store); serverManager = new ServerManager(context, store, () => { tree.refresh(); remoteActivityTree?.refresh(); remoteExplorerTree?.refresh(); }); workspaceOverrideManager = new WorkspaceOverrideManager(context, store, () => tree.refresh()); remoteActivityTree = new RemoteExplorerProvider(remoteConnection); remoteExplorerTree = new RemoteExplorerProvider(remoteConnection);
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 20); status.command = "syncforge.syncWorkspace"; status.text = "$(sync)"; status.tooltip = "Upload workspace"; status.show();
  context.subscriptions.push(status, tree, remoteActivityTree, remoteExplorerTree, vscode.window.registerTreeDataProvider("syncforge.sidebar", tree), vscode.window.createTreeView("syncforge.remoteTree", { treeDataProvider: remoteActivityTree, canSelectMany: true }), vscode.window.createTreeView("syncforge.remoteExplorer", { treeDataProvider: remoteExplorerTree, canSelectMany: true }),
    vscode.commands.registerCommand("syncforge.refresh", () => {tree.refresh();remoteActivityTree?.refresh();remoteExplorerTree?.refresh();}),
    vscode.commands.registerCommand("syncforge.remoteRefresh", () => {remoteActivityTree?.refresh();remoteExplorerTree?.refresh();}),
    vscode.commands.registerCommand("syncforge.remoteNewFolder", createRemoteFolder),
    vscode.commands.registerCommand("syncforge.remoteNewFile", createRemoteFile),
    vscode.commands.registerCommand("syncforge.remoteDownload", downloadRemoteNode),
    vscode.commands.registerCommand("syncforge.remoteRename", renameRemoteNode),\n    vscode.commands.registerCommand("syncforge.remoteMove", moveRemoteNode),
    vscode.commands.registerCommand("syncforge.remoteUpload", uploadRemoteNode),
    vscode.commands.registerCommand("syncforge.remoteDelete", deleteRemoteNode),
    vscode.commands.registerCommand("syncforge.remoteUploadLocal", uploadLocalNode),
    vscode.commands.registerCommand("syncforge.uploadSelection", uploadSelectedResources),
    vscode.commands.registerCommand("syncforge.openWorkspaceOverrides", () => workspaceOverrideManager.open()),
    vscode.commands.registerCommand("syncforge.focusRemoteExplorer", async () => { await vscode.commands.executeCommand("workbench.view.explorer"); await vscode.commands.executeCommand("workbench.views.syncforge.remoteExplorer.focus"); }),
    vscode.commands.registerCommand("syncforge.gettingStarted", async () => {
      const steps = [
        { label: "① Create / manage a server profile", description: "Reusable connection details · credentials are stored securely", command: "syncforge.openServers" },
        { label: "② Assign a server to this workspace", description: "Choose the remote environment used by this project", command: "syncforge.selectServer" },
        { label: "③ Configure this workspace", description: "Set its remote root and override server defaults", command: "syncforge.openWorkspaceOverrides" },
        { label: "④ Browse remote files", description: "Open the Remote Directory tree in Explorer", command: "syncforge.focusRemoteExplorer" },
        { label: "⑤ Upload the current file", description: "Send the active editor file to its matching remote path", command: "syncforge.uploadCurrentFile" }
      ];
      const pick = await vscode.window.showQuickPick(steps, { title: "SyncForge · Getting Started", placeHolder: "Choose a setup step. Complete them in order for the clearest first-time setup." });
      if (pick) await vscode.commands.executeCommand(pick.command);
    }),
    vscode.commands.registerCommand("syncforge.remoteSync", syncWorkspaceBidirectional),
    vscode.commands.registerCommand("syncforge.assignServer", async (id: string) => { const p = await store.get(id); if (!p) return; await cfg().update("serverId", id, vscode.ConfigurationTarget.Workspace); void vscode.window.showInformationMessage(`SyncForge server set to ${p.name}.`); tree.refresh(); }),
    vscode.commands.registerCommand("syncforge.openServers", manageServers),
    vscode.commands.registerCommand("syncforge.selectServer", async () => { const p = await chooseServer(); if (p) await cfg().update("serverId", p.id, vscode.ConfigurationTarget.Workspace); tree.refresh(); }),
    vscode.commands.registerCommand("syncforge.downloadRemoteFile", downloadRemoteFile),
    vscode.commands.registerCommand("syncforge.uploadCurrentFile", uploadSelectedFile),
    vscode.commands.registerCommand("syncforge.uploadFile", uploadSelectedFile),
    vscode.commands.registerCommand("syncforge.uploadFolder", uploadSelectedFolder),
    vscode.commands.registerCommand("syncforge.downloadFile", (uri?: vscode.Uri) => downloadSelected(uri, false)),
    vscode.commands.registerCommand("syncforge.downloadFolder", (uri?: vscode.Uri) => downloadSelected(uri, true)),
    vscode.commands.registerCommand("syncforge.toggleUploadAfterSave", toggleUploadAfterSave),
    vscode.commands.registerCommand("syncforge.addToExclude", addToExclude),
    vscode.commands.registerCommand("syncforge.configureWorkspaceOverrides", () => workspaceOverrideManager.open()),
    vscode.commands.registerCommand("syncforge.syncWorkspace", async () => {
      const folder = workspaceFor(); const root = folder?.uri.fsPath; if (!root) return;
      const patterns = cfg(root).get<string[]>("exclude", []);
      status.text = "$(sync~spin)";
      const files = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "SyncForge: scanning workspace" }, () => scanWorkspace(root, patterns));
      await runUpload(files, root, root);
    }),
    vscode.workspace.onDidSaveTextDocument(async document => {
      if (document.uri.scheme !== "file") return;
      const root = workspaceRoot(document.uri.fsPath); if (!root) return;
      const relative = relativePath(root, document.uri.fsPath);
      if (isExcluded(relative, cfg(root).get<string[]>("exclude", []))) return;
      const autoPaths = context.workspaceState.get<AutoUploadPath[]>("uploadAfterSavePaths", []);
      const selectedForAutoUpload = autoPaths.some(item => relative === item.path || (item.recursive && relative.startsWith(item.path + path.sep)));
      if (!selectedForAutoUpload && !cfg(root).get<string>("serverId", "")) return;
      const resolved = await resolveProfile(root);
      if (!resolved || (!resolved.uploadOnSave && !selectedForAutoUpload)) return;
      const stat = await fs.stat(document.uri.fsPath);
      await runUpload([{ localPath: document.uri.fsPath, relativePath: relative, size: stat.size }], document.uri.fsPath, root);
    })
  );
}
export function deactivate(): void { for (const watcher of deleteWatchers.values()) watcher.dispose(); deleteWatchers.clear(); }
