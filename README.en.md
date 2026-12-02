# Workmoire

[中文](README.md) · **English**

Self-hosted academic notes and paper reading. Write rich documents, read PDFs in place, and connect your material with tags and document links.

[Quick start](#quick-start) · [User guide](docs/user-guide.md) · [Changelog](CHANGELOG.md) · [Releases](https://github.com/ZAIQuQ/Workmoire/releases)

![Workmoire: a document catalogue, colored tags, and the rich-text editor](docs/images/workmoire.png)

## What it does

- **Write** with rich text, math, images, checklists, inline code, and foldable code blocks. A compact single-row toolbar exposes whole-document fonts, selection colors, and paragraph line spacing; it offers Noto Sans SC, Noto Serif SC, Inter, Atkinson Hyperlegible Next, Source Serif 4, the system default, and Maple Mono. The outline tracks headings and lets you search chapters in longer documents. Focus mode defaults to a wide text column with a full-width option. Focus mode keeps a compact header, with formatting tools available on demand. Use Tab / Shift+Tab for indentation. Toggle text highlighting with Command+H on Mac or Ctrl+Shift+H on Windows and Linux. Insert blocks with `/`, searchable in Chinese, pinyin initials, and English.
- **Write LaTeX** with `/latex`: a warm Overleaf-like block provides Write / Preview tabs, a character count, and a visible TeX support footer. It renders read-only in reading and shared views.
- **Work with tables** that fit the document by default. Distribute columns evenly, or turn off fixed width to enable horizontal scrolling.
- **Read and write together** in the [paper reading desk](docs/reading-desk.md): keep PDF and notes side by side, navigate exact source quotations, capture figures or equations, and retain reading positions and keyboard navigation. Phones switch between Original and Notes.
- **Read papers** by manually uploading a PDF and optionally recording its source link. The server does not download papers. Embed the PDF reader directly in a document. Uploads show measured progress, and one AI analysis follows a compact fixed template for motivation, up to three contributions, experiments and a one-sentence summary, retaining evidenced first-release and formal publication facts and suggesting up to two field tags with an estimated wait. An independent quality check verifies facts, core mechanisms and repetition before preview. AI analysis requires a 90% end-to-end acceptance rate. The v1.16.4 validated configuration passed 47 of 50 papers. See [paper analysis acceptance](docs/paper-acceptance.md).
- **Navigate quickly** with pinned and recently edited documents in search, arrow-key selection, and Enter to open. Resize or collapse the catalogue and choose a compact list that keeps tags visible. See the [product research](docs/product-research.md).
- **Organize** with colored catalogue tags, pin-side tag management, and document links. Create either a blank document or paper materials. Saved documents have stable workspace URLs. The catalogue loads previews and task counts by page and loads the editor on demand. Search uses a local index and loads additional results on demand.
- **Share** a read-only link that synchronizes saved and restored document versions in the background, with password protection on by default or direct access when turned off. New link hashes use 43 alphanumeric characters; passwords use 16. Choose a 1-day, 7-day, 30-day, or permanent lifetime; toggle protection, reset the password or revoke access on the same link.
- **Keep your work** with [background autosave](docs/autosave.md) on by default and sync-failure notices that remain until recovery is confirmed, plus local drafts, version history, recoverable trash, and JSON / full-archive import and export.

Codex assistance is **optional and disabled by default**. When enabled, selected material is passed to the local CLI and its configured model provider. Generated text must be reviewed, inserted, and saved explicitly.

Run `make preflight` before release. A successful GitHub quality run qualifies the commit for deployment and tagging. See the [release workflow](docs/releases.md).

## Quick start

Requires **Python 3.10–3.12**. The server uses the Python standard library; editor assets, fonts, and the PDF reader are bundled. Node.js and a CDN are not required at runtime.

```bash
git clone https://github.com/ZAIQuQ/Workmoire.git
cd Workmoire
cp .env.example .env
chmod 600 .env
```

Edit `.env`:

- Use `WORKSPACE_HOST=127.0.0.1` for a local installation.
- Set `WORKSPACE_DATA_DIR` to a directory outside the source checkout.
- Replace `WORKSPACE_SESSION_SECRET` with a long random value. Set a separate `WORKSPACE_SETUP_TOKEN` before exposing first-run registration publicly.

Generate each secret with `python3 -c 'import secrets; print(secrets.token_urlsafe(32))'`. The setup token is needed only to create the first account; subsequent sign-ins use your username and password.

```bash
python3 workspace_server.py
```

Open [localhost:5200](http://localhost:5200) and create your account.

The current version appears beneath the project name in the sidebar. Click it to view GitHub releases and changelogs, or open **关于** (About) from the account menu.

Use **上报 Bug** at the bottom right to submit screenshots and reproduction steps. The account menu opens an authenticated, read-only report history. See [bug reporting](docs/bug-reports.md).

## Deployment and data

| Service | Default port | Purpose |
| --- | --- | --- |
| Workspace | `5200` | Sign-in, editing, and document management |
| Sharing, enabled separately | `5201` | Live saved-document reading with optional password protection |

The reader runs under a separate OS identity and reads a dedicated publication store, without access to the private document library. Follow the [sharing deployment guide](docs/document-sharing.md); [systemd examples](deploy/systemd/) cover the workspace and scheduled backups. Alternatively, run the workspace with `docker compose up -d --build`; data uses a named volume. Sharing and Codex are not enabled in the default container setup.

Use HTTPS in production. Back up the database, attachments, and sharing key. Shares expose only saved versions; later saves update the same link while drafts remain private. Downloaded content cannot be recalled.

```bash
WORKSPACE_DATA_DIR=/path/to/private-data ./backup.sh /path/to/private-backups
```

See the [user guide](docs/user-guide.md), [paper intake guide](docs/paper-intake.md), and [security policy](SECURITY.md) for configuration and behavior.

## Development

Use Node.js 22.13+ or a newer LTS for builds and browser tests.

```bash
npm ci
npm run build
make compile
make test
npx playwright install --with-deps chromium
npm run test:browser
```

Tests use isolated temporary data. After a substantial change, follow the [release workflow](docs/releases.md): update the version and changelog, verify the deployment, then synchronize GitHub.

## License

[MIT](LICENSE). Bundled dependencies, icons, and fonts retain their own [licenses and source notices](workspace/static/THIRD_PARTY_ASSETS.md).
