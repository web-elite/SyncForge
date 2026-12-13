import * as vscode from "vscode";
import { RemoteTransport, RemoteEntry, joinRemote } from "./transport";

export interface RemoteConnection { profile: import("./types").ServerProfile; remoteRoot: string; transport: RemoteTransport; }
export interface RemoteNode extends vscode.TreeItem { remotePath: string; relativePath: string; entryType: "directory" | "file"; }

export class RemoteExplorerProvider implements vscode.TreeDataProvider<RemoteNode> {
  private emitter = new vscode.EventEmitter<RemoteNode | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  constructor(private connect: () => Promise<RemoteConnection | undefined>) {}
  refresh(): void { this.emitter.fire(undefined); }
  getTreeItem(item: RemoteNode): vscode.TreeItem { return item; }
  async getChildren(element?: RemoteNode): Promise<RemoteNode[]> {
    let connection: RemoteConnection | undefined;
    try {
      connection = await this.connect();
      if (!connection) return [this.message("No server assigned · Select “Assign Workspace Server” from the SyncForge view title.", "info")];
      const directory = element?.remotePath ?? connection.remoteRoot;
      await connection.transport.connect();
      const entries = await connection.transport.listDirectory(directory);
      return entries.filter(e => e.type !== "other").sort((a,b) => a.type === b.type ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) : a.type === "directory" ? -1 : 1).map(e => this.node(e, directory, element?.relativePath ?? ""));
    } catch (error) { return [this.message(`Remote listing failed · ${error instanceof Error ? error.message : String(error)}`, "warning")]; }
    finally { if (connection) await connection.transport.close().catch(()=>undefined); }
  }
  private node(entry: RemoteEntry, parent: string, parentRelative: string): RemoteNode {
    const directory = entry.type === "directory";
    const relativePath = parentRelative ? parentRelative + "/" + entry.name : entry.name;
    const item = new vscode.TreeItem(entry.name, directory ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None) as RemoteNode;
    item.remotePath = joinRemote(parent, entry.name); item.relativePath = relativePath; item.entryType = directory ? "directory" : "file";
    item.contextValue = directory ? "syncforgeRemoteDirectory" : "syncforgeRemoteFile";
    item.description = `${directory ? "Folder" : entry.size >= 0 ? this.bytes(entry.size) : "File"} · ${parentRelative || "/"}`;
    item.tooltip = `${directory ? "Remote folder" : "Remote file"}\n${item.remotePath}\n${directory ? "Expand to browse contents" : "Click to download into the matching workspace path"}`;
    item.iconPath = new vscode.ThemeIcon(directory ? "folder" : "file");
    item.resourceUri = vscode.Uri.file("/__syncforge_remote__/" + relativePath);
    if (!directory) item.command = { command: "syncforge.remoteDownload", title: "Download", arguments: [item] };
    return item;
  }
  private message(label: string, icon: string): RemoteNode {
    const item = new vscode.TreeItem(label) as RemoteNode; item.remotePath = ""; item.relativePath = ""; item.entryType = "file"; item.contextValue = "syncforgeRemoteMessage"; item.iconPath = new vscode.ThemeIcon(icon); return item;
  }
  private bytes(size: number): string { if (size < 1024) return size + " B"; if (size < 1048576) return (size/1024).toFixed(1) + " KB"; return (size/1048576).toFixed(1) + " MB"; }
  dispose(): void { this.emitter.dispose(); }
}