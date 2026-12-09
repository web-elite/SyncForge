# SyncForge

<p align="center"><img src="https://raw.githubusercontent.com/web-elite/SyncForge/main/resources/syncforge.svg" width="96" alt="SyncForge logo"></p>
<p align="center"><strong>Fast, secure and focused remote file transfers for Visual Studio Code.</strong></p>
<p align="center">FTP · FTPS · SFTP | Global profiles | Workspace-aware uploads</p>

[English](#english) · [فارسی](#فارسی)

---

## English

SyncForge is a lightweight VS Code extension for managing remote server profiles and uploading files or workspaces over FTP, explicit FTPS and SFTP—without putting credentials in project settings.

### Highlights

- **FTP / FTPS / SFTP** transport support.
- **Global server profiles** stored outside the workspace.
- **SecretStorage-backed credentials**, not plaintext passwords in settings.
- **Activity Bar view** for quick access to upload actions and saved profiles.
- **Status Bar feedback** while an upload is running.
- **Workspace server binding** with a remote-root override.
- **Upload current file** or scan and upload the workspace.
- **Upload on Save** (opt-in).
- **Exclude globs** and built-in exclusions for common dependency/VCS folders.
- **Bundled runtime** for a leaner VSIX distribution.

### Getting started

1. Install SyncForge.
2. Open a folder/workspace.
3. Click the SyncForge icon in the Activity Bar.
4. Choose **Manage Global Servers** and add a connection.
5. Select a server for the workspace.
6. Use **Upload Current File** or **Upload Workspace**.

Command Palette:
- `SyncForge: Manage Global Servers`
- `SyncForge: Select Workspace Server`
- `SyncForge: Upload Current File`
- `SyncForge: Sync Workspace`
- `SyncForge: Refresh View`

### Settings

| Setting | Default | Description |
|---|---:|---|
| `syncforge.enabled` | `true` | Enable/disable SyncForge behavior in this workspace |
| `syncforge.serverId` | `""` | Selected global profile ID |
| `syncforge.remotePath` | `""` | Workspace-specific remote root override |
| `syncforge.uploadOnSave` | `false` | Upload saved files automatically |
| `syncforge.exclude` | dependency/VCS globs | Patterns excluded from workspace uploads |

### Security

- Passwords are stored through VS Code SecretStorage.
- Private-key files remain at their configured local path; key material is not copied into the workspace.
- Use trusted hosts and secure SFTP/FTPS endpoints. Review destination paths and exclusions before bulk upload.
- Never commit server credentials.

### Current scope

This release focuses on **upload workflows**. Remote browsing, download, two-way synchronization, conflict resolution and atomic/rollback uploads are not implemented yet. It is not a bidirectional mirror.

### Development

```bash
npm install
npm run compile
npx @vscode/vsce package
```

Press F5 to launch the Extension Development Host.

- [Report an issue](https://github.com/web-elite/SyncForge/issues)
- [Source code](https://github.com/web-elite/SyncForge)

---

## فارسی

**SyncForge** افزونه‌ای سبک برای انتقال فایل از VS Code به سرورهای ریموت است؛ با پروفایل‌های سراسری، نگهداری امن اطلاعات ورود و دسترسی سریع از Activity Bar و Status Bar.

### امکانات

- پشتیبانی از **FTP، FTPS و SFTP**
- پروفایل سرور Global و خارج از Workspace
- ذخیره رمز عبور در **VS Code SecretStorage**، نه تنظیمات پروژه
- پنل اختصاصی SyncForge در **Activity Bar**
- نمایش وضعیت و پیشرفت آپلود در **Status Bar**
- اتصال سرور به Workspace و Override مسیر مقصد
- آپلود فایل جاری یا اسکن و آپلود کل Workspace
- آپلود خودکار پس از Save به‌صورت اختیاری
- Exclude Glob و حذف پوشه‌های رایج مانند `node_modules`، `vendor` و `.git`
- Bundle وابستگی‌های Runtime برای VSIX سبک‌تر

### شروع سریع

1. افزونه را نصب کنید.
2. پروژه را در VS Code باز کنید.
3. آیکون SyncForge را از Activity Bar انتخاب کنید.
4. وارد **Manage Global Servers** شوید و سرور را اضافه کنید.
5. سرور را برای Workspace انتخاب کنید.
6. از **Upload Current File** یا **Upload Workspace** استفاده کنید.

### دستورات

- `SyncForge: Manage Global Servers` — مدیریت پروفایل‌ها
- `SyncForge: Select Workspace Server` — انتخاب سرور پروژه
- `SyncForge: Upload Current File` — آپلود فایل فعلی
- `SyncForge: Sync Workspace` — اسکن و آپلود Workspace
- `SyncForge: Refresh View` — تازه‌سازی پنل

### تنظیمات

| تنظیم | پیش‌فرض | توضیح |
|---|---|---|
| `syncforge.enabled` | `true` | فعال یا غیرفعال‌کردن افزونه در Workspace |
| `syncforge.serverId` | خالی | شناسه پروفایل انتخاب‌شده |
| `syncforge.remotePath` | خالی | Override مسیر مقصد |
| `syncforge.uploadOnSave` | `false` | آپلود خودکار پس از Save |
| `syncforge.exclude` | الگوهای رایج | الگوهای حذف از آپلود Workspace |

### امنیت

- رمزها از SecretStorage خود VS Code استفاده می‌کنند.
- فایل Private Key در مسیر محلی خودش باقی می‌ماند.
- قبل از آپلود دسته‌ای، مسیر مقصد و Excludeها را بررسی کنید.
- اطلاعات اتصال را در Repository یا تنظیمات Workspace ذخیره نکنید.

### محدوده نسخه فعلی

نسخه فعلی روی **آپلود** تمرکز دارد. مرور فایل‌های ریموت، دانلود، همگام‌سازی دوطرفه، تشخیص Conflict و آپلود Atomic هنوز پیاده‌سازی نشده‌اند؛ بنابراین SyncForge در این نسخه ابزار Mirror دوطرفه نیست.

### توسعه

```bash
npm install
npm run compile
npx @vscode/vsce package
```

برای اجرای محیط توسعه، پروژه را در VS Code باز کرده و F5 را بزنید.

- [گزارش باگ](https://github.com/web-elite/SyncForge/issues)
- [مشاهده سورس](https://github.com/web-elite/SyncForge)

---

## License

MIT © web-elite
