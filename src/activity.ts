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
        new SyncForgeNode("Getting Started", "action", vscode.TreeItemCollapsibleState.None, "syncforge.gettingStarted", undefined, "Setup guide · 5 steps", "book-open"),
        new SyncForgeNode("Workspace", "group", vscode.TreeItemCollapsibleState.Expanded, undefined, undefined, "Connection and project-specific settings", "folder-cog"),
        new SyncForgeNode("Remote Files", "group", vscode.TreeItemCollapsibleState.Expanded, undefined, undefined, "Browse and transfer remote files", "files"),
        (() => { const node = new SyncForgeNode("Server Profiles", "group", vscode.TreeItemCollapsibleState.Collapsed, undefined, undefined, "Saved connections · reusable across projects", "server"); node.contextValue = "serverGroup"; return node; })()
      ];
    }
    if (element.label === "Workspace") {
      return [
        new SyncForgeNode("Assign Server", "action", vscode.TreeViewItemCollapsibleState.None as any, "syncforge.selectServer", undefined, "Choose which saved connection this project uses", "plug"),
        new SyncForgeNode("Workspace Settings", "action", vscode.TreeItemCollapsibleState.None, "syncforge.openWorkspaceOverrides", undefined, "Remote path and behavior overrides for this project", "sliders"),
        new SyncForgeNode("Upload Workspace", "action", vscode.TreeItemCollapsibleState.None, "syncforge.syncWorkspace", undefined, "Upload eligible project files", "cloud-upload")
      ];
    }
    if (element.label === "Remote Files") {
      return [
        new SyncForgeNode("Open Remote Directory", "action", vscode.TreeItemCollapsibleState.None, "syncforge.focusRemoteExplorer", undefined, "Browse folders and files in the Explorer view", "folder-open"),
        new SyncForgeNode("Refresh Remote Listing", "action", vscode.TreeItemCollapsibleState.None, "syncforge.remoteRefresh", undefined, "Reload remote contents", "refresh"),
        new SyncForgeNode("Upload Current File", "action", vscode.TreeItemCollapsibleState.None, "syncforge.uploadCurrentFile", undefined, "Upload the active editor file", "cloud-upload")
      ];
    }
    if (element.label === "Server Profiles") {
      const servers = await this.store.list(false);
      return servers.length
        ? [...servers.map(s => new SyncForgeNode(s.name, "server", vscode.TreeItemCollapsibleState.None, "syncforge.assignServer", s.id, `${s.protocol.toUpperCase()} · ${s.host}:${s.port}`, "server")), new SyncForgeNode("Manage Profiles…", "action", vscode.TreeItemCollapsibleState.None, "syncforge.openServers", undefined, "Add, edit, test or archive connections", "settings-gear")]
        : [new SyncForgeNode("No profiles yet · Add your first server", "action", vscode.TreeItemCollapsibleState.None, "syncforge.openServers", undefined, "Create a reusable connection profile", "plus-circle")];
    }
    return [];
  }

  dispose(): void { this.emitter.dispose(); }
}
