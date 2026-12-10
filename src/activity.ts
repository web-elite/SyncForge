import * as vscode from "vscode";
import { ServerStore } from "./serverStore";

type NodeKind = "group" | "action" | "server";

class SyncForgeNode extends vscode.TreeItem {
  constructor(
    label: string,
    public readonly kind: NodeKind,
    collapsible: vscode.TreeItemCollapsibleState = vscode.TreeItemCollapsibleState.None,
    public readonly commandId?: string,
    public readonly argument?: unknown,
    description?: string,
    icon?: string
  ) {
    super(label, collapsible);
    this.description = description;
    this.contextValue = kind;
    if (commandId) this.command = { command: commandId, title: label, arguments: argument === undefined ? [] : [argument] };
    if (icon) this.iconPath = new vscode.ThemeIcon(icon);
  }
}

export class SyncForgeTreeProvider implements vscode.TreeDataProvider<SyncForgeNode> {
  private emitter = new vscode.EventEmitter<SyncForgeNode | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;

  constructor(private store: ServerStore) {}
  refresh(): void { this.emitter.fire(undefined); }
  getTreeItem(element: SyncForgeNode): vscode.TreeItem { return element; }

  async getChildren(element?: SyncForgeNode): Promise<SyncForgeNode[]> {
    if (!element) {
      return [
        new SyncForgeNode("Quick Actions", "group", vscode.TreeItemCollapsibleState.Expanded, undefined, undefined, undefined, "zap"),
        (() => { const node = new SyncForgeNode("Servers", "group", vscode.TreeItemCollapsibleState.Expanded, undefined, undefined, undefined, "server"); node.contextValue = "serverGroup"; return node; })(),
        new SyncForgeNode("Workspace Override", "action", vscode.TreeItemCollapsibleState.None, "syncforge.openWorkspaceOverrides", undefined, "Edit this workspace's transfer settings", "sliders")
      ];
    }

    if (element.label === "Quick Actions") {
      return [
        new SyncForgeNode("Upload Current File", "action", vscode.TreeItemCollapsibleState.None, "syncforge.uploadCurrentFile", undefined, undefined, "cloud-upload"),
        new SyncForgeNode("Upload Workspace", "action", vscode.TreeItemCollapsibleState.None, "syncforge.syncWorkspace", undefined, undefined, "cloud-upload"),
        new SyncForgeNode("Download Remote File", "action", vscode.TreeItemCollapsibleState.None, "syncforge.downloadRemoteFile", undefined, undefined, "cloud-download"),
        new SyncForgeNode("Select Workspace Server", "action", vscode.TreeItemCollapsibleState.None, "syncforge.selectServer", undefined, undefined, "plug"),
        new SyncForgeNode("Manage Servers", "action", vscode.TreeItemCollapsibleState.None, "syncforge.openServers", undefined, undefined, "settings-gear")
      ];
    }

    if (element.label === "Servers") {
      const servers = await this.store.list(false);
      return servers.length
        ? servers.map(s => new SyncForgeNode(s.name, "server", vscode.TreeItemCollapsibleState.None, "syncforge.assignServer", s.id, `${s.protocol.toUpperCase()} · ${s.host}:${s.port}`, "server"))
        : [new SyncForgeNode("No servers configured", "action", vscode.TreeItemCollapsibleState.None, undefined, undefined, undefined, "info")];
    }

    return [];
  }

  dispose(): void { this.emitter.dispose(); }
}
