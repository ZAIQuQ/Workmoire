<p align="center"><img src="workspace/static/favicon.svg" width="48" height="48" alt=""></p>
<h1 align="center">Workmoire</h1>
<p align="center">A self-hosted workspace for reading papers and writing research notes.</p>
<p align="center"><a href="README.md">简体中文</a> · <strong>English</strong></p>
<p align="center"><a href="#quick-start">Quick start</a> · <a href="#documentation">Documentation</a> · <a href="https://github.com/ZAIQuQ/Workmoire/releases">Releases</a></p>

![The Workmoire reading desk with a PDF on the left and research notes with equations and tasks on the right](docs/images/paper-reading-desk.png)

## What you can do

- **Read papers.** Upload a PDF and read it alongside your notes. Quotes link back to the source page.
- **Write research notes.** Add equations, foldable code blocks, tables, and checklists in the rich-text editor. Connect related material with tags and document links. Edits save automatically, with earlier versions available to restore.
- **Share selected documents.** Create read-only links with an optional password and expiry. Sharing runs as a separate service.

Workmoire is for individual use and stores documents and attachments on your own machine. Codex assistance is off by default.

## Quick start

With **Python 3.10–3.12** and Git installed, run the following commands.

```sh
git clone https://github.com/ZAIQuQ/Workmoire.git
cd Workmoire
WORKSPACE_HOST=127.0.0.1 python3 workspace_server.py
```

Open [127.0.0.1:5200](http://127.0.0.1:5200) and create your account. By default, the workspace stores its data in the project's `data/` directory.

## Documentation

- [User guide](docs/user-guide.md) · [Paper reading desk](docs/reading-desk.md)
- [Server setup](docs/user-guide.md#run) · [Docker Compose](docs/user-guide.md#docker-compose) · [Backups](docs/user-guide.md#backups) · [Sharing setup](docs/document-sharing.md)
- [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md)

[MIT license](LICENSE) · [Third-party notices](workspace/static/THIRD_PARTY_ASSETS.md)
