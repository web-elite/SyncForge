import * as vscode from "vscode";
import { ServerStore } from "./serverStore";
type NodeKind = "action" | "server";
class SyncForgeNode extends vscode.TreeItem {
  constructor(label: string, public readonly kind: NodeKind, public readonly commandId?: string, public readonly argument?: unknown, description?: string) {
    super(label, vscode.TreeItemCollapsibleState.None); this.description = description;
    if (commandId) this.command = { command: commandId, title: label, arguments: argument === undefined ? [] : [argument] };
    this.contextValue = kind;
  }
}
export class SyncForgeTreeProvider implements vscode.TreeDataProvider<SyncForgeNode> {
  private emitter = new vscode.EventEmitter<SyncForgeNode | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  constructor(private store: ServerStore) {}
  refresh(): void { this.emitter.fire(undefined); }
  getTreeItem(element: SyncForgeNode): vscode.TreeItem { return element; }
  async getChildren(): Promise<SyncForgeNode[]> {
    const servers = await this.store.list(false);
    return [
      new SyncForgeNode("Upload Current File", "action", "syncforge.uploadCurrentFile"),
      new SyncForgeNode("Upload Workspace", "action", "syncforge.syncWorkspace"),
      new SyncForgeNode("Download Remote File", "action", "syncforge.downloadRemoteFile"),
      new SyncForgeNode("Select Workspace Server", "action", "syncforge.selectServer"),
      new SyncForgeNode("Manage Global Servers", "action", "syncforge.openServers"),
      ...servers.map(s => new SyncForgeNode(s.name, "server", "syncforge.assignServer", s.id, `${s.protocol} · ${s.host}:${s.port}`))
    ];
  }
  dispose(): void { this.emitter.dispose(); }
}