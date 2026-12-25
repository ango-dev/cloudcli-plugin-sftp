# SFTP for CloudCLI

A [CloudCLI](https://github.com/ango-dev/claudecodeui) tab for browsing servers over SFTP and moving files between them, your project and the device you are on.

- **Two panes:** your project on one side, the server on the other. Select files or folders and copy them across. On a phone, or in a narrow window, one pane at a time.
- **Your device too:** upload from an iPad, phone or computer (on a computer also by dropping files on the server pane), and download files to it.
- **Copies run on the CloudCLI machine,** so they carry on when you close the page. Each one shows its progress and can be cancelled.
- **Also on the server:** new folder, rename and delete.

## Install

In CloudCLI, open **Settings > Plugins** and paste this repository's address. It needs Node.js 20 or newer.

## Signing in

Add a server with its address and user name, or pick one that is already in `~/.ssh/config` on the CloudCLI machine. In this order the plugin tries:

1. the key file you named, or `id_ed25519`, `id_ecdsa` and `id_rsa` in `~/.ssh`, asking for a passphrase if the key has one;
2. a password;
3. whatever else the server asks, such as a one-time code.

**Passwords and passphrases are not saved.** They are asked for each time you connect. A connection stays open while you use other tabs, and closes after 30 minutes without use.

**The server's key is checked.** The first time, you are shown its fingerprint. After that, a server with a different key is refused. Keys in `~/.ssh/known_hosts` count as known.

Saved servers and accepted keys are in `~/.claude-code-ui/plugin-data/sftp/`. Uninstalling the plugin leaves that folder.

## Good to know

- **Nothing is replaced without asking.** If a name is taken you choose Replace or Skip. A file that turns up at the destination while a copy is running is left alone, unless you chose Replace.
- A file is written under a temporary name (`.sftp-….part`) and put in place when it is complete, so a copy that is cancelled or cut off leaves the old file as it was. If the connection drops, that temporary file can stay behind on the server.
- The exception is a folder where the plugin may change files but not create them. There the old file is written directly, and a copy that is cut off leaves it incomplete; the transfer says so.
- A replaced file keeps its permissions and, where the server allows it, its owner.
- Copying a folder onto one with the same name merges them; nothing is deleted at the destination.
- A download to your device passes through the browser's memory. For very large files, copying to the project is the safer way.
- Uploads and downloads of your device need the CloudCLI page to stay open; you can look at its other tabs meanwhile.
- Links to files are copied as files. Links to folders inside a copied folder are skipped.
- Downloads into the project never follow a link out of it.

Not supported yet: jump hosts (`ProxyJump`), `Include` in the SSH config, ssh-agent, hardware keys, and plain FTP.

## Development

```sh
npm install
npm test          # builds, then runs the tests; those using a real server need OpenSSH's sshd
npm run typecheck
```

## License

MIT
