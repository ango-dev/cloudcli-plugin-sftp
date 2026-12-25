# SFTP for CloudCLI

> **Built into [ango-dev's CloudCLI](https://github.com/ango-dev/claudecodeui) now:** open its Files tab and choose *This machine* or *Servers* in the **Project** menu. There you can uninstall this plugin; the servers saved in it are kept. It stays available for other versions of CloudCLI.

A [CloudCLI](https://github.com/ango-dev/claudecodeui) tab for the files of the machine CloudCLI runs on, and of any server you can reach over SFTP.

**This machine**, where the tab opens, with no sign-in:

- **Upload** from an iPad, phone or computer into any folder, with no size limit of its own (on a computer also by dropping files on the list).
- **Edit** text files in place, or make new ones, in an editor that looks and works like the Files tab's and follows the same settings (word wrap, line numbers, font size). If something else changed the file meanwhile, an agent for instance, you are told before it is replaced, and can compare the two.
- **Look at** Markdown as it reads, web pages in a tab of their own, and pictures, PDFs, sound and video. Anything else gets a download button.
- Download, rename, delete, and make folders.
- **Everything is shown,** in every folder: also what the project's `.gitignore` lists and files like `.env`, which CloudCLI's own Files tab leaves out.

**Your servers**, over SFTP:

- **Two panes:** your project on one side, the server on the other. Select files or folders and copy them across. On a phone, or in a narrow window, one pane at a time.
- Everything above works there too.
- **Copies between the two run on the CloudCLI machine,** so they carry on when you close the page. Each one shows its progress and can be cancelled.

The list has the size, columns and icons of CloudCLI's Files tab. Tap a file's name to open it, and the box beside it to select it; with a mouse the boxes appear as you point at a row. The box above the list narrows the folder down by name.

## Install

In CloudCLI, open **Settings > Plugins** and paste this repository's address. It needs Node.js 20 or newer.

## Signing in to a server

Add a server with its address and user name, or pick one that is already in `~/.ssh/config` on the CloudCLI machine. In this order the plugin tries:

1. the key file you named, or `id_ed25519`, `id_ecdsa` and `id_rsa` in `~/.ssh`, asking for a passphrase if the key has one;
2. a password;
3. whatever else the server asks, such as a one-time code.

**Passwords and passphrases are not saved.** They are asked for each time you connect. A connection stays open while you use other tabs, and closes after 30 minutes without use.

**The server's key is checked.** The first time, you are shown its fingerprint. After that, a server with a different key is refused. Keys in `~/.ssh/known_hosts` count as known.

Saved servers and accepted keys are in `~/.claude-code-ui/plugin-data/sftp/`. Uninstalling the plugin leaves that folder.

## Good to know

- On this machine the tab can do what the user CloudCLI runs as can, in any folder. That is the same reach as CloudCLI's own terminal, so anyone who can sign in to your CloudCLI has it.
- The editor opens UTF-8 text up to 2 MB. What you typed and did not save is kept while you look at another CloudCLI tab or if the page reloads, until you close the browser tab.
- Files are treated as untrusted. HTML inside Markdown is shown as text, and a web page's preview is sandboxed away from CloudCLI. Pictures, PDFs, sound and video are shown up to 200 MB. On a touch screen the editor's text is never smaller than 16 px, below which iOS zooms the page.
- **Nothing is replaced without asking.** If a name is taken you choose Replace or Skip. A file that turns up at the destination while a copy is running is left alone, unless you chose Replace.
- A file is written under a temporary name (`.sftp-….part`) and put in place when it is complete, so a copy that is cancelled or cut off leaves the old file as it was. If the connection drops, that temporary file can stay behind on the server.
- The exception is a folder where the plugin may change files but not create them. There the old file is written directly, and a copy that is cut off leaves it incomplete; the transfer says so.
- A replaced file keeps its permissions and, where the server allows it, its owner.
- Copying a folder onto one with the same name merges them; nothing is deleted at the destination.
- A download to your device passes through the browser's memory. For very large files, copying to the project is the safer way.
- Uploads and downloads of your device need the CloudCLI page to stay open; you can look at its other tabs meanwhile.
- Links to files are copied as files. Links to folders inside a copied folder are skipped.
- Downloads into the project never follow a link out of it.

Not supported yet: uploading whole folders from your device, jump hosts (`ProxyJump`), `Include` in the SSH config, ssh-agent, hardware keys, and plain FTP.

## Development

```sh
npm install
npm test          # builds, then runs the tests; those using a real server need OpenSSH's sshd
npm run typecheck
```

## License

MIT. The icons are [Lucide](https://lucide.dev)'s (ISC), and the editor is [CodeMirror](https://codemirror.net) (MIT).
