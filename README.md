# SyncForge

A modular FTP/SFTP synchronization extension for Visual Studio Code.

## Status

Initial implementation is being built in small, reviewable modules. FTP/SFTP credentials are stored in VS Code SecretStorage; server metadata is kept in extension global storage, not in the workspace.

## Development

```bash
npm install
npm run compile
```

Open this folder in VS Code and press F5 to launch the Extension Development Host.

## Security

- Passwords and private-key passphrases belong in SecretStorage, never settings or repository files.
- SSH host-key verification must remain enabled for production connections.
- Review exclusions and remote paths before running uploads.
