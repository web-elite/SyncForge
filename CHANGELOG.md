# Changelog

## [0.3.6] - 2026-12-13
- Fix missing Getting Started and Workspace icons in the SyncForge Activity Bar using supported VS Code Codicons.
- Remove New Remote File and New Remote Folder from remote item hover actions; keep creation actions in the Remote Directory view toolbar and context menus.


## [0.3.5] - 2026-12-13
- Add remote Move action for files and folders, with destination validation and overwrite protection.
- Add remote file creation and folder creation actions to both Remote Directory views.
- Support multi-select remote deletion and avoid deleting descendants twice when a parent folder is selected.
- Show parent remote paths in Remote Explorer item descriptions.
- Refresh the README feature and scope documentation to match the implemented functionality.
- Upgrade `basic-ftp` and `minimatch` to patched releases addressing reported dependency advisories.


## [0.3.4] - 2026-12-10
- Add a dedicated Workspace Override editor backed by workspace settings.
- Add multi-selection upload from the VS Code Explorer context menu.
- Create selected remote folders, including empty nested directories, before transferring files.
- Replace verbose command titles and transfer status labels with concise labels and icon-only status feedback.


## [0.3.3] - 2026-12-10
- Set the Marketplace extension slug to `syncforge-remote-webelite`.


## [0.3.2] - 2026-12-10
- Changed the Marketplace extension slug to `syncforge-remote-explorer` after the previous listing was removed.


## [0.3.1] - 2026-12-09
- Use VS Code file icon theme for remote files and folders.
- Add inline Download, Upload, Rename, and Delete actions with tooltips.
- Add remote file and folder context-menu actions.
- Keep a single Refresh action in remote directory views.
- Simplify action labels inside SyncForge views.

## 0.3.0

- Added remote directory tree views in the VS Code Explorer and SyncForge Activity Bar.
- Added recursive remote listing, download, rename and local Explorer context upload.
- Added bidirectional workspace sync with newer-file precedence and interactive conflict choices.
- Added remote modification-time metadata for FTP/FTPS and SFTP and corrected absolute remote-root joining.


## 0.2.6

- Renamed the Marketplace extension slug to `syncforge-remote` and display name to **SyncForge Remote** to avoid the existing `syncforge` listing.


## 0.2.5

- Added server-level defaults for Remote Path, Upload After Save and Sync Remove.
- Added per-workspace, per-server overrides with inheritance and reset-to-server-default behavior.
- Added Sync Remove: deleting a local file removes its matching remote file when enabled.
- Added remote file deletion support for FTP, FTPS and SFTP.
- Preserved legacy workspace settings for remote path and upload-on-save as overrides.

## 0.2.4

- Added Explorer context actions to upload and download files and folders.
- Added per-file and per-folder Upload After Save toggles stored in workspace state.
- Added Add to Exclude for files and folders, updating workspace SyncForge exclusions.
- Added recursive remote folder downloads for FTP, FTPS and SFTP.
- Changed the Marketplace publisher identifier to `alireza-yaghouti`.


## 0.2.3

- Include production runtime dependencies in the VSIX so SFTP transport can load `ssh2-sftp-client` at activation time.


## 0.2.2

- Explicitly activate SyncForge when its Activity Bar view is opened, ensuring the TreeDataProvider is registered before the view requests data.


## 0.2.1

- Fixed the Upload Current File quick-action icon.
- Excluded archived profiles from workspace server selection.
- Kept the native SFTP dependency outside the esbuild bundle so VSIX packaging can retain its runtime binaries.
- Added an inline server-manager action to the Servers section in the Activity Bar.
- Preserved FTP, FTPS and SFTP profile and transfer workflows.

## 0.2.0

- Added a dedicated server management interface styled with VS Code theme tokens.
- Added searchable Active, Archived and All profile views.
- Added profile creation, editing, permanent deletion, archive and restore actions.
- Added JSON import with Merge and Replace modes, plus metadata-only export.
- Registered server profile metadata for VS Code Settings Sync.
- Kept passwords and SSH passphrases in VS Code SecretStorage; credentials are excluded from exports and Settings Sync.
- Added CI verification for TypeScript compilation and VSIX packaging.
