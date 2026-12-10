import * as vscode from "vscode";
import { ServerStore } from "./serverStore";

interface Overrides {
  remoteRoot?: string;
  uploadOnSave?: boolean;
  syncRemove?: boolean;
}

export class WorkspaceOverrideManager {
  private panel?: vscode.WebviewPanel;

  constructor(private readonly context: vscode.ExtensionContext, private readonly store: ServerStore, private readonly changed: () => void) {}

  async open(): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) {
      void vscode.window.showWarningMessage("Open a workspace before editing its overrides.");
      return;
    }
    const config = vscode.workspace.getConfiguration("syncforge", folder.uri);
    const serverId = config.get<string>("serverId", "");
    const profile = serverId ? await this.store.get(serverId) : undefined;
    if (!profile) {
      void vscode.window.showWarningMessage("Assign a server to this workspace before configuring overrides.");
      return;
    }
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.Active);
    } else {
      this.panel = vscode.window.createWebviewPanel("syncforge.workspaceOverrides", "Workspace Override", vscode.ViewColumn.Active, {
        enableScripts: true,
        retainContextWhenHidden: true
      });
      this.panel.iconPath = new vscode.ThemeIcon("sliders");
      this.panel.onDidDispose(() => { this.panel = undefined; });
      this.panel.webview.onDidReceiveMessage(message => this.handle(message));
    }
    const all = config.get<Record<string, Overrides>>("serverOverrides", {});
    const current = all[profile.id] ?? {};
    this.panel.title = `Workspace Override · ${profile.name}`;
    this.panel.webview.html = this.html(profile.name, profile.remoteRoot || "/", profile.uploadOnSave === true, profile.syncRemove === true, current);
  }

  private async handle(message: any): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) return;
    const config = vscode.workspace.getConfiguration("syncforge", folder.uri);
    const serverId = config.get<string>("serverId", "");
    if (!serverId) return;
    const all = config.get<Record<string, Overrides>>("serverOverrides", {});
    if (message.type === "load") {
      const profile = await this.store.get(serverId);
      if (profile) await this.open();
      return;
    }
    if (message.type !== "save" && message.type !== "reset") return;
    if (message.type === "reset") {
      delete all[serverId];
    } else {
      const remoteRoot = String(message.remoteRoot ?? "").trim();
      const upload = message.uploadOnSave;
      const remove = message.syncRemove;
      const next: Overrides = {};
      if (remoteRoot) next.remoteRoot = remoteRoot;
      if (upload === "enabled") next.uploadOnSave = true;
      if (upload === "disabled") next.uploadOnSave = false;
      if (remove === "enabled") next.syncRemove = true;
      if (remove === "disabled") next.syncRemove = false;
      if (Object.keys(next).length) all[serverId] = next;
      else delete all[serverId];
    }
    await config.update("serverOverrides", all, vscode.ConfigurationTarget.Workspace);
    this.changed();
    const profile = await this.store.get(serverId);
    if (profile) {
      const current = all[serverId] ?? {};
      this.panel?.webview.postMessage({ type: "saved", current: {
        remoteRoot: current.remoteRoot ?? "",
        uploadOnSave: current.uploadOnSave === undefined ? "inherit" : current.uploadOnSave ? "enabled" : "disabled",
        syncRemove: current.syncRemove === undefined ? "inherit" : current.syncRemove ? "enabled" : "disabled"
      }});
    }
    void vscode.window.showInformationMessage(message.type === "reset" ? "Workspace overrides reset to server defaults." : "Workspace overrides saved.");
  }

  private html(serverName: string, serverRoot: string, serverUpload: boolean, serverRemove: boolean, current: Overrides): string {
    const nonce = [...Array(32)].map(() => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 62)]).join("");
    const upload = current.uploadOnSave === undefined ? "inherit" : current.uploadOnSave ? "enabled" : "disabled";
    const remove = current.syncRemove === undefined ? "inherit" : current.syncRemove ? "enabled" : "disabled";
    const esc = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
    return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';"><title>Workspace Override</title>
<style>
*{box-sizing:border-box}body{max-width:760px;margin:0 auto;padding:28px 24px;color:var(--vscode-foreground);font:13px var(--vscode-font-family)}h1{font-size:21px;margin:0 0 6px}.muted{color:var(--vscode-descriptionForeground)}.intro{margin-bottom:22px;line-height:1.6}.card{border:1px solid var(--vscode-panel-border);border-radius:8px;padding:18px;margin:14px 0;background:var(--vscode-sideBar-background)}.field{margin:0 0 18px}.field:last-child{margin:0}label{display:block;font-weight:600;margin-bottom:7px}.hint{font-size:11px;color:var(--vscode-descriptionForeground);margin-top:6px;line-height:1.5}input,select{width:100%;padding:9px;border:1px solid var(--vscode-input-border,var(--vscode-panel-border));border-radius:4px;background:var(--vscode-input-background);color:var(--vscode-input-foreground);font:inherit}.actions{display:flex;gap:8px;justify-content:flex-end;margin-top:18px}button{padding:8px 13px;border-radius:4px;border:1px solid var(--vscode-button-border,transparent);background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);cursor:pointer}button.primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}.inherit{font-size:11px;color:var(--vscode-descriptionForeground);margin-top:5px}
</style></head><body>
<h1>Workspace Override</h1><div class="intro muted">Customize how this workspace connects and transfers files. Values are saved directly to <code>.vscode/settings.json</code> and take precedence over the server profile.</div>
<div class="card"><div class="field"><label>Assigned server</label><div>${esc(serverName)}</div><div class="hint">Server defaults: Remote Path <code>${esc(serverRoot)}</code> · Upload After Save ${serverUpload ? "On" : "Off"} · Sync Remove ${serverRemove ? "On" : "Off"}</div></div>
<div class="field"><label for="remoteRoot">Remote root path</label><input id="remoteRoot" placeholder="Leave empty to inherit server default" value="${esc(current.remoteRoot ?? "")}"><div class="hint">Example: /var/www/site/public_html</div></div>
<div class="field"><label for="uploadOnSave">Upload After Save</label><select id="uploadOnSave"><option value="inherit" ${upload === "inherit" ? "selected" : ""}>Inherit server default (${serverUpload ? "Enabled" : "Disabled"})</option><option value="enabled" ${upload === "enabled" ? "selected" : ""}>Enabled</option><option value="disabled" ${upload === "disabled" ? "selected" : ""}>Disabled</option></select></div>
<div class="field"><label for="syncRemove">Sync Remove</label><select id="syncRemove"><option value="inherit" ${remove === "inherit" ? "selected" : ""}>Inherit server default (${serverRemove ? "Enabled" : "Disabled"})</option><option value="enabled" ${remove === "enabled" ? "selected" : ""}>Enabled</option><option value="disabled" ${remove === "disabled" ? "selected" : ""}>Disabled</option></select><div class="hint">When enabled, deleting a local file also deletes its matching remote file.</div></div></div>
<div class="actions"><button id="reset">Reset overrides</button><button class="primary" id="save">Save changes</button></div>
<script nonce="${nonce}">const vscode=acquireVsCodeApi();const $=id=>document.getElementById(id);$("save").addEventListener("click",()=>vscode.postMessage({type:"save",remoteRoot:$("remoteRoot").value,uploadOnSave:$("uploadOnSave").value,syncRemove:$("syncRemove").value}));$("reset").addEventListener("click",()=>vscode.postMessage({type:"reset"}));window.addEventListener("message",e=>{if(e.data.type==="saved"){const c=e.data.current;$("remoteRoot").value=c.remoteRoot;$("uploadOnSave").value=c.uploadOnSave;$("syncRemove").value=c.syncRemove;}});</script></body></html>`;
  }
}
