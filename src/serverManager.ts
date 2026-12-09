import * as vscode from "vscode";
import * as fs from "node:fs/promises";
import { ServerStore } from "./serverStore";
import { ServerProfile, Protocol } from "./types";
import { createTransport } from "./transport";

export class ServerManager {
  private panel?: vscode.WebviewPanel;
  constructor(private readonly context: vscode.ExtensionContext, private readonly store: ServerStore, private readonly changed: () => void) {}

  async open(): Promise<void> {
    if (this.panel) { this.panel.reveal(vscode.ViewColumn.One); await this.refresh(); return; }
    this.panel = vscode.window.createWebviewPanel("syncforge.servers", "SyncForge · Server Manager", vscode.ViewColumn.One, {
      enableScripts: true, retainContextWhenHidden: true,
      localResourceRoots: [this.context.extensionUri]
    });
    this.panel.iconPath = vscode.Uri.joinPath(this.context.extensionUri, "resources", "logo.webp");
    this.panel.webview.html = this.html();
    this.panel.onDidDispose(() => { this.panel = undefined; });
    this.panel.webview.onDidReceiveMessage(message => this.handle(message));
    await this.refresh();
  }

  private async refresh(): Promise<void> {
    if (!this.panel) return;
    const profiles = await this.store.list();
    const safe = await Promise.all(profiles.map(async p => ({ ...p, hasPassword: !!(await this.store.credentials(p.id)).password, hasPassphrase: !!(await this.store.credentials(p.id)).passphrase, privateKeyPath: p.privateKeyPath ?? "" })));
    this.panel.webview.postMessage({ type: "profiles", profiles: safe });
  }

  private async handle(message: any): Promise<void> {
    try {
      if (message.type === "load") return this.refresh();
      if (message.type === "save") {
        const p = message.profile ?? {};
        if (!p.name?.trim() || !p.host?.trim() || !p.username?.trim()) throw new Error("Name, host and username are required.");
        const port = Number(p.port);
        if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Enter a valid TCP port.");
        const previous = p.id ? await this.store.get(p.id) : undefined;
        const profile: Omit<ServerProfile, "id"> & { id?: string } = {
          id: p.id || undefined, name: p.name.trim(), protocol: p.protocol as Protocol, host: p.host.trim(),
          port, username: p.username.trim(), remoteRoot: p.remoteRoot?.trim() || "/",
          uploadOnSave: p.uploadOnSave === true, syncRemove: p.syncRemove === true,
          privateKeyPath: p.protocol === "sftp" ? (p.privateKeyPath || undefined) : undefined,
          secure: p.protocol === "ftps", archivedAt: previous?.archivedAt
        };
        await this.store.save(profile, { password: message.password === "" ? undefined : message.password, passphrase: message.passphrase === "" ? undefined : message.passphrase });
        this.changed(); await this.refresh(); this.notify("Server profile saved.");
      } else if (message.type === "archive" || message.type === "restore" || message.type === "delete") {
        const p = await this.store.get(message.id); if (!p) throw new Error("Profile not found.");
        if (message.type === "archive") await this.store.archive(p.id);
        if (message.type === "restore") await this.store.restore(p.id);
        if (message.type === "delete") {
          const answer = await vscode.window.showWarningMessage(`Permanently delete "${p.name}" and its saved credentials?`, { modal: true }, "Delete");
          if (answer !== "Delete") return;
          await this.store.remove(p.id);
        }
        this.changed(); await this.refresh();
      } else if (message.type === "export") {
        const profiles = await this.store.list();
        const uri = await vscode.window.showSaveDialog({ saveLabel: "Export profiles", defaultUri: vscode.Uri.file("syncforge-servers.json"), filters: { "JSON": ["json"] } });
        if (!uri) return;
        const payload = { schemaVersion: 1, exportedAt: new Date().toISOString(), profiles: profiles.map(({ id, name, protocol, host, port, username, remoteRoot, uploadOnSave, syncRemove, privateKeyPath, secure, archivedAt }) => ({ id, name, protocol, host, port, username, remoteRoot, uploadOnSave, syncRemove, privateKeyPath, secure, ...(archivedAt ? { archivedAt } : {}) })) };
        await vscode.workspace.fs.writeFile(uri, Buffer.from(JSON.stringify(payload, null, 2)));
        this.notify("Profiles exported. Passwords and passphrases were not included.");
      } else if (message.type === "import") {
        const files = await vscode.window.showOpenDialog({ canSelectMany: false, openLabel: "Import profiles", filters: { "JSON": ["json"] } });
        if (!files?.[0]) return;
        const parsed = JSON.parse(await fs.readFile(files[0].fsPath, "utf8"));
        const mode = await vscode.window.showQuickPick([{ label: "Merge", description: "Add new profiles and update matching IDs", value: "merge" }, { label: "Replace all", description: "Replace every saved profile", value: "replace" }], { placeHolder: "How should profiles be imported?" });
        if (!mode) return;
        const count = await this.store.importProfiles(parsed, mode.value as "merge" | "replace");
        this.changed(); await this.refresh(); this.notify(`Imported ${count} profile(s). Credentials must be entered again on this device.`);
      } else if (message.type === "test") {
        const profile = await this.store.get(message.id);
        if (!profile) throw new Error("Server profile not found.");
        let credentials = await this.store.credentials(profile.id);
        if (profile.privateKeyPath) {
          if (!credentials.passphrase) {
            const passphrase = await vscode.window.showInputBox({ prompt: `SSH key passphrase for ${profile.name} (leave empty if none)`, password: true, ignoreFocusOut: true });
            if (passphrase === undefined) return;
            if (passphrase) { credentials = { ...credentials, passphrase }; await this.store.save(profile, { passphrase }); }
          }
        } else if (!credentials.password) {
          const password = await vscode.window.showInputBox({ prompt: `Password for ${profile.name}`, password: true, ignoreFocusOut: true });
          if (password === undefined) return;
          credentials = { ...credentials, password };
          await this.store.save(profile, { password });
        }
        const transport = await createTransport(profile, credentials);
        try {
          await transport.connect();
          await transport.testDirectory(profile.remoteRoot || "/");
          void vscode.window.showInformationMessage(`SyncForge: connection successful. Remote directory is accessible: ${profile.remoteRoot || "/"}`);
        } finally {
          await transport.close().catch(() => undefined);
        }
      } else if (message.type === "assign") {
        await vscode.commands.executeCommand("syncforge.selectServer");
      } else if (message.type === "sync") {
        await vscode.commands.executeCommand("workbench.action.syncSettings");
      }
    } catch (error) {
      const messageText = error instanceof Error ? error.message : String(error);
      if (message.type === "test") void vscode.window.showErrorMessage(`SyncForge connection test failed: ${messageText}`);
      this.panel?.webview.postMessage({ type: "error", message: messageText });
    }
  }

  private notify(message: string): void { this.panel?.webview.postMessage({ type: "notice", message }); }

  private html(): string {
    const nonce = [...Array(32)].map(() => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 62)]).join("");
    return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';"><title>SyncForge</title>
<style>
:root{color-scheme:light dark;--line:var(--vscode-panel-border);--muted:var(--vscode-descriptionForeground);--surface:var(--vscode-sideBar-background);--accent:var(--vscode-button-background)}
*{box-sizing:border-box}body{padding:0 24px 32px;max-width:1120px;margin:0 auto;color:var(--vscode-foreground);font:13px var(--vscode-font-family)}button,input,select{font:inherit}button{border:1px solid var(--line);border-radius:5px;padding:7px 11px;background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);cursor:pointer}button:hover{background:var(--vscode-button-secondaryHoverBackground)}button.primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground);border-color:transparent}button.danger{color:var(--vscode-errorForeground)}header{display:flex;align-items:center;justify-content:space-between;padding:24px 0 18px;border-bottom:1px solid var(--line);gap:16px}h1{font-size:22px;font-weight:600;margin:0 0 5px}.sub,.muted{color:var(--muted)}.toolbar{display:flex;gap:8px;flex-wrap:wrap}.summary{display:flex;gap:10px;margin:18px 0}.metric{border:1px solid var(--line);border-radius:7px;padding:10px 14px;min-width:110px;background:var(--surface)}.metric b{font-size:18px;display:block}.metric span{color:var(--muted);font-size:11px}.layout{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(270px,.7fr);gap:18px;margin-top:16px}.section-title{font-size:13px;font-weight:600;margin:0 0 10px}.search{width:100%;padding:9px 10px;border:1px solid var(--line);border-radius:5px;background:var(--vscode-input-background);color:var(--vscode-input-foreground);margin-bottom:10px}.tabs{display:flex;gap:5px;margin-bottom:10px}.tabs button.active{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}.server{border:1px solid var(--line);border-radius:7px;padding:13px;margin-bottom:8px;background:var(--surface)}.server.selected{border-color:var(--vscode-focusBorder)}.server-top{display:flex;justify-content:space-between;gap:8px}.server-name{font-weight:600;font-size:14px}.server-meta{color:var(--muted);margin-top:5px}.pill{font-size:10px;padding:3px 7px;border-radius:20px;background:var(--vscode-badge-background);color:var(--vscode-badge-foreground);height:max-content}.server-actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:12px}.empty{border:1px dashed var(--line);padding:30px;text-align:center;border-radius:8px;color:var(--muted)}.form{border:1px solid var(--line);border-radius:8px;padding:16px;background:var(--surface)}.form h2{font-size:15px;margin:0 0 14px}.field{margin-bottom:11px}.field label{display:block;color:var(--muted);margin-bottom:5px}.field input[type=checkbox]{width:auto;padding:0;vertical-align:middle}.field input,.field select{width:100%;padding:8px;border:1px solid var(--vscode-input-border,var(--line));border-radius:4px;background:var(--vscode-input-background);color:var(--vscode-input-foreground)}.row{display:grid;grid-template-columns:1fr 1fr;gap:9px}.form-actions{display:flex;justify-content:flex-end;gap:7px;margin-top:15px}.hint{font-size:11px;color:var(--muted);line-height:1.5;margin-top:12px}.footer{border-top:1px solid var(--line);margin-top:20px;padding-top:12px;display:flex;justify-content:space-between;gap:12px;color:var(--muted);font-size:11px}@media(max-width:700px){body{padding:0 12px}.layout{grid-template-columns:1fr}header{align-items:flex-start;flex-direction:column}.summary{flex-wrap:wrap}}
</style></head><body>
<header><div><h1>SyncForge <span class="muted">/ Servers</span></h1><div class="sub">Manage your remote environments in one place.</div></div><div class="toolbar"><button id="import">Import</button><button id="export">Export</button><button id="sync">Sync Settings</button><button class="primary" id="add">＋ Add server</button></div></header>
<div class="summary"><div class="metric"><b id="total">0</b><span>Total profiles</span></div><div class="metric"><b id="active">0</b><span>Active</span></div><div class="metric"><b id="archived">0</b><span>Archived</span></div></div>
<div class="layout"><section><div class="section-title">Your servers</div><input id="search" class="search" placeholder="Search by name, host or protocol…"><div class="tabs"><button class="active" data-tab="active">Active</button><button data-tab="archived">Archived</button><button data-tab="all">All</button></div><div id="list"></div></section>
<aside><div class="form"><h2 id="formTitle">New server profile</h2><form id="profileForm">
<input type="hidden" id="id"><div class="field"><label for="name">Profile name</label><input id="name" required placeholder="Production · Website"></div>
<div class="row"><div class="field"><label for="protocol">Protocol</label><select id="protocol"><option value="sftp">SFTP</option><option value="ftp">FTP</option><option value="ftps">FTPS</option></select></div><div class="field"><label for="port">Port</label><input id="port" type="number" min="1" max="65535" required value="22"></div></div>
<div class="field"><label for="host">Hostname / IP</label><input id="host" required placeholder="server.example.com"></div><div class="field"><label for="username">Username</label><input id="username" required autocomplete="off"></div>
<div class="field"><label for="password">Password <span class="muted">(leave blank to keep unchanged)</span></label><input id="password" type="password" autocomplete="new-password"></div>
<div class="field" id="keyField"><label for="key">SSH private key path</label><input id="key" placeholder="C:\Users\you\.ssh\id_ed25519"></div>
<div class="field" id="passphraseField"><label for="passphrase">Private key passphrase <span class="muted">(optional)</span></label><input id="passphrase" type="password" autocomplete="new-password"></div>
<div class="field"><label for="remoteRoot">Remote root directory</label><input id="remoteRoot" value="/"></div>\n<div class="field"><label><input id="uploadOnSave" type="checkbox"> Upload After Save (server default)</label></div>\n<div class="field"><label><input id="syncRemove" type="checkbox"> Sync Remove (delete remote file when local file is deleted)</label></div>
<div class="form-actions"><button type="button" id="reset">Clear</button><button class="primary" type="submit">Save profile</button></div>
</form><div class="hint">Credentials are stored separately using VS Code SecretStorage. They are never included in exports or Settings Sync. Profile metadata can sync across your VS Code devices.</div></div></aside></div>
<div class="footer"><span>SyncForge · Secure remote profiles</span><span>FTP · FTPS · SFTP</span></div><script nonce="${nonce}">
const vscode=acquireVsCodeApi();let profiles=[],tab="active",selected=null;
const $=id=>document.getElementById(id);
function send(type,data={}){vscode.postMessage({type,...data})}
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function render(){const active=profiles.filter(p=>!p.archivedAt);$("total").textContent=profiles.length;$("active").textContent=active.length;$("archived").textContent=profiles.length-active.length;
const q=$("search").value.toLowerCase();const shown=profiles.filter(p=>(tab==="all"||(tab==="archived"?!!p.archivedAt:!p.archivedAt))&&[p.name,p.host,p.protocol,p.username].join(" ").toLowerCase().includes(q));
$("list").innerHTML=shown.length?shown.map(p=>'<article class="server '+(selected===p.id?"selected":"")+'"><div class="server-top"><div><div class="server-name">'+esc(p.name)+'</div><div class="server-meta">'+esc(p.username)+' @ '+esc(p.host)+':'+p.port+'</div><div class="server-meta">'+esc(p.remoteRoot||"/")+'</div></div><span class="pill">'+esc(p.protocol.toUpperCase())+'</span></div><div class="server-actions"><button data-test="'+esc(p.id)+'">Test connection</button><button data-edit="'+esc(p.id)+'">Edit</button>'+(p.archivedAt?'<button data-restore="'+esc(p.id)+'">Restore</button>':'<button data-archive="'+esc(p.id)+'">Archive</button>')+'<button class="danger" data-delete="'+esc(p.id)+'">Delete</button><button data-assign="'+esc(p.id)+'">Use in workspace</button></div></article>').join(""):'<div class="empty">No server profiles here yet.<br><br>Click <b>Add server</b> to create your first connection.</div>';
}
function reset(){selected=null;$("profileForm").reset();$("id").value="";$("port").value=$("protocol").value==="sftp"?"22":"21";$("remoteRoot").value="/";$("uploadOnSave").checked=false;$("syncRemove").checked=false;$("formTitle").textContent="New server profile";$("password").value="";$("passphrase").value="";render()}
function edit(id){const p=profiles.find(x=>x.id===id);if(!p)return;selected=id;$("id").value=p.id;$("name").value=p.name;$("protocol").value=p.protocol;$("port").value=p.port;$("host").value=p.host;$("username").value=p.username;$("key").value=p.privateKeyPath||"";$("remoteRoot").value=p.remoteRoot||"/";$("uploadOnSave").checked=!!p.uploadOnSave;$("syncRemove").checked=!!p.syncRemove;$("password").value="";$("passphrase").value="";$("formTitle").textContent="Edit · "+p.name;render()}
$("protocol").addEventListener("change",()=>{if(!$("id").value)$("port").value=$("protocol").value==="sftp"?"22":"21";const s=$("protocol").value==="sftp";$("keyField").style.display=s?"block":"none";$("passphraseField").style.display=s?"block":"none"});$("protocol").dispatchEvent(new Event("change"));
$("profileForm").addEventListener("submit",e=>{e.preventDefault();send("save",{password:$("password").value,passphrase:$("passphrase").value,profile:{id:$("id").value||undefined,name:$("name").value,protocol:$("protocol").value,port:$("port").value,host:$("host").value,username:$("username").value,privateKeyPath:$("key").value,remoteRoot:$("remoteRoot").value,uploadOnSave:$("uploadOnSave").checked,syncRemove:$("syncRemove").checked}});});
$("list").addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;for(const action of ["test","edit","archive","restore","delete","assign"])if(b.dataset[action]){if(action==="edit")edit(b.dataset[action]);else send(action,{id:b.dataset[action]});}});
$("add").onclick=reset;$("reset").onclick=reset;$("export").onclick=()=>send("export");$("import").onclick=()=>send("import");$("sync").onclick=()=>send("sync");$("search").oninput=render;document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{tab=b.dataset.tab;document.querySelectorAll("[data-tab]").forEach(x=>x.classList.toggle("active",x===b));render()});
window.addEventListener("message",e=>{const m=e.data;if(m.type==="profiles"){profiles=m.profiles;render()}if(m.type==="notice"){}if(m.type==="error"){alert(m.message)}});send("load");
</script></body></html>`;
  }
}
