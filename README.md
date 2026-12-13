# SyncForge Remote

<p align="center"><img src="https://raw.githubusercontent.com/web-elite/SyncForge/main/resources/logo.webp" width="96" alt="SyncForge Remote logo"></p>
<p align="center"><strong>Fast, secure and focused remote file transfers for Visual Studio Code.</strong></p>
<p align="center">FTP · FTPS · SFTP | Remote Explorer | Bidirectional workspace sync | Rename & transfer</p>

[English](#english) · [فارسی](#فارسی)

---

## English

SyncForge Remote is a lightweight VS Code extension to manage remote connection profiles and transfer files over FTP, explicit FTPS and SFTP—without storing credentials in project settings.

### Features

- FTP, FTPS and SFTP transports.
- VS Code-native server manager with searchable profiles, add/edit/delete and archive/restore actions.
- Import/export server profiles as JSON.
- Profile metadata can participate in VS Code Settings Sync.
- Passwords protected with VS Code SecretStorage.
- Dedicated Activity Bar workspace panel plus a native VS Code Explorer view for browsing the assigned remote directory.
- Remote directory listing with expandable folders, file/folder download, remote create/rename/move/delete actions, and local Explorer context upload.
- Multi-select remote downloads, uploads and deletion; deleting a selected folder suppresses redundant child deletions.
- Create empty remote files and folders directly from either Remote Directory view.
- Bidirectional workspace sync: newer timestamp wins; unresolved timestamp/size conflicts are presented for user choice.
- Status Bar transfer feedback for uploads and downloads.
- Workspace server assignment, server-level remote root and a dedicated Workspace Override editor backed by workspace settings.
- Per-server defaults for Upload After Save and Sync Remove, with per-workspace overrides and inheritance. Workspace overrides are stored in workspace settings and can be shared with the project.
- Upload the active file, multiple selected files/folders from Explorer, or scan/upload a workspace.
- Download individual remote files or recursive remote folders into their workspace-relative paths.
- Rename remote files and folders (and rename the matching local item when it exists), or move remote items into an existing remote directory.
- Optional Upload After Save, configured per server or overridden per workspace.
- Optional Sync Remove: deleting a local file removes the matching remote file when enabled.
- Exclude globs and sensible dependency/VCS defaults.
- Runtime dependencies are packaged with the VSIX; native SFTP modules remain external to the esbuild bundle.

### Quick start

1. Install SyncForge and open a project.
2. Select the SyncForge icon in the Activity Bar.
3. Choose **Manage Global Servers** and add your host.
4. Assign a profile to this workspace.
5. Upload a file, multi-select files/folders and choose **Upload Selected**, or invoke **Download Remote File**.
6. Open **Workspace Override** in the SyncForge Activity Bar to edit workspace-level transfer settings.

Command Palette:
- `SyncForge: Manage Servers`
- `SyncForge: Select Workspace Server`
- `SyncForge: Upload Current File`
- `SyncForge: Sync Workspace`
- `SyncForge: Download Remote File`
- `SyncForge: Refresh View`

### Settings

| Setting | Default | Description |
|---|---:|---|
| `syncforge.enabled` | `true` | Enable/disable SyncForge in this workspace |
| `syncforge.serverId` | `""` | Selected global profile ID |
| `syncforge.remotePath` | `""` | Workspace-specific remote root override |
| `syncforge.uploadOnSave` | `false` | Upload saved files automatically |
| `syncforge.exclude` | dependency/VCS globs | Patterns excluded from workspace uploads |

### Security

- Credentials use VS Code SecretStorage.
- Private-key files remain on their configured local path.
- Review destination paths and exclusions before bulk upload.
- Never commit credentials. Use trusted server identities and secure SFTP/FTPS.

### Scope

Remote Explorer lists remote files and directories in both the VS Code Explorer and SyncForge Activity Bar panel. Remote operations include creating files/folders, renaming, moving and deleting items. Multi-selection is supported for transfer and deletion. Bidirectional Sync compares modification times (with a small tolerance) and sizes; when timestamps are unavailable or ambiguous, it asks whether to upload, download, or skip. It does not propagate deletions or provide transactional rollback. Sync Remove remains a one-way local-file deletion feature.

### Development

```bash
npm install
npm run compile
npx @vscode/vsce package
```
Press F5 to launch Extension Development Host.

- [Issues](https://github.com/web-elite/SyncForge/issues)
- [Repository](https://github.com/web-elite/SyncForge)

---

## فارسی

**SyncForge Remote** افزونه انتقال فایل از VS Code به سرورهای FTP، FTPS و SFTP است؛ با پروفایل‌های Global، ذخیره امن Credential و رابط یکپارچه در Activity Bar و Status Bar.

### امکانات

- پشتیبانی از FTP، FTPS و SFTP
- پروفایل سرور خارج از Workspace
- نگهداری رمزها با **VS Code SecretStorage**
- پنل اختصاصی و هماهنگ با تم VS Code برای مدیریت سرورها
- افزودن، ویرایش، حذف دائمی، آرشیو و بازیابی پروفایل‌ها
- جستجو و فیلتر سرورهای فعال و آرشیوشده
- خروجی و درون‌ریزی JSON با حالت Merge یا Replace
- امکان همگام‌سازی Metadata پروفایل‌ها با VS Code Settings Sync
- پنل اختصاصی در Activity Bar برای دسترسی سریع به عملیات و سرورها
- نمایش وضعیت انتقال در Status Bar
- تنظیم Remote Path، Upload After Save و Sync Remove به‌صورت پیش‌فرض برای هر سرور
- پنل مستقل Workspace Override برای ویرایش فیلدی تنظیمات پروژه و بازگشت به مقادیر سرور
- انتخاب سرور برای Workspace و Override مسیر مقصد
- آپلود فایل جاری، چند فایل/پوشه انتخاب‌شده از Explorer یا کل Workspace
- دانلود یک فایل ریموت در مسیر محلی انتخابی
- آپلود خودکار بعد از Save با تنظیم مستقل سرور و امکان Override در Workspace
- Sync Remove اختیاری؛ حذف فایل محلی، فایل متناظر روی سرور را نیز حذف می‌کند
- Exclude Glob و حذف پوشه‌های متداول وابستگی و Git
- بسته‌بندی وابستگی‌های Runtime در VSIX با حفظ ماژول‌های Native مربوط به SFTP

### شروع سریع

1. افزونه را نصب و پروژه را باز کنید.
2. آیکون SyncForge را در Activity Bar انتخاب کنید.
3. **Manage Global Servers** را بزنید و سرور را تعریف کنید.
4. پروفایل را به Workspace اختصاص دهید.
5. فایل یا Workspace را آپلود کنید؛ یا **Download Remote File** را برای دریافت یک فایل اجرا کنید.

### دستورات

- `SyncForge: Manage Global Servers` — مدیریت پروفایل‌ها
- `SyncForge: Select Workspace Server` — انتخاب سرور پروژه
- `SyncForge: Upload Current File` — آپلود فایل فعلی
- `SyncForge: Sync Workspace` — اسکن و آپلود Workspace
- `SyncForge: Download Remote File` — دانلود یک فایل از سرور
- `SyncForge: Refresh View` — تازه‌سازی پنل

### تنظیمات

| تنظیم | پیش‌فرض | کاربرد |
|---|---|---|
| `syncforge.enabled` | `true` | فعال/غیرفعال‌کردن افزونه |
| `syncforge.serverId` | خالی | شناسه سرور متصل به Workspace |
| `syncforge.remotePath` | خالی | Override مسیر ریموت |
| `syncforge.uploadOnSave` | `false` | آپلود خودکار بعد از ذخیره |
| `syncforge.exclude` | الگوهای رایج | حذف مسیرها از آپلود Workspace |

### امنیت

- Credentialها در SecretStorage نگهداری می‌شوند.
- Private Key در مسیر محلی خودش می‌ماند.
- مسیر مقصد و Excludeها را پیش از انتقال دسته‌ای بررسی کنید.
- رمزها را در Repository یا تنظیمات پروژه قرار ندهید.

### محدوده نسخه فعلی

Remote Directory در هر دو بخش Explorer و Activity Bar در دسترس است و امکان ساخت فایل/پوشه، Rename، انتقال به پوشه ریموت دیگر و حذف فایل/پوشه را دارد. انتخاب چندتایی برای آپلود، دانلود و حذف پشتیبانی می‌شود. Sync دوطرفه با مقایسه زمان و اندازه فایل‌ها کار می‌کند و در تعارض‌های مبهم از کاربر تصمیم می‌گیرد؛ این قابلیت حذف‌ها را همگام نمی‌کند و Rollback تراکنشی ندارد. Sync Remove نیز فقط حذف فایل محلی را به فایل متناظر ریموت منتقل می‌کند.

### توسعه

```bash
npm install
npm run compile
npx @vscode/vsce package
```
برای اجرای محیط توسعه، پروژه را در VS Code باز کنید و F5 بزنید.

- [گزارش مشکل](https://github.com/web-elite/SyncForge/issues)
- [سورس پروژه](https://github.com/web-elite/SyncForge)

---

## License

MIT © web-elite
