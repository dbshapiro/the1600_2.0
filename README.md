# The 1600 — student newspaper website + CMS

The website and content-management system for *The 1600*, a student newspaper.

- **Public site** (`/`): a newspaper-style front page, section menus with sub-sections, article pages, writer pages, and edition pages.
- **Admin** (`/admin`): the site manager edits everything — articles (with custom fields), writers, categories, editions, the homepage layout (drag-and-drop grid with saved snapshots), colors, fonts and logo.
- **Importing**: upload a full-edition PDF (or Word/PDF files of single articles). The text is scraped from the file, optionally organized into articles by an AI model — Google Gemini, Anthropic Claude, OpenAI, or a model running on your own server — and reviewed by the manager before anything is published. Possible missing text is flagged for review. A separate tool extracts the photos from a PDF at full resolution.
- **Export & backup**: any article, edition, section or the whole site as PDF, RTF, plain text and JSON. Every zip can be turned back into a website, with or without this software.

**Taking over this project? Read [docs/MAINTAINING.md](docs/MAINTAINING.md).**

---

## Run it locally (recommended: Docker)

**You need:** [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or any Docker Engine with Compose v2). Nothing else — Docker provides Node.js and PostgreSQL.

```sh
# in this folder
docker compose up --build
```

The first build takes a few minutes. When the log shows `Starting The 1600 on port 3000`, open:

| | |
|---|---|
| Public site | http://localhost:3000 |
| Admin | http://localhost:3000/admin |
| Login | `admin@the1600.local` / `change-me-please` |

The site starts empty.

### Try it with a real edition

1. Go to **Admin → Import → Full edition (PDF)** and upload one of the PDFs in `Example pdf uploads/` (included in the zip, not in the git repo).
2. Wait for processing, then review the articles. Yellow **⚑ flags** mark places where text may be missing.
3. Click **Create drafts**, then **Publish all**.
4. **PDF images →** pulls the photos out of the PDF; select one and **Send to article → Use as main photo**.
5. **Admin → Homepage → Articles → Add all articles from edition… → Winter 2025**, then **Publish**. Visit http://localhost:3000.

### AI for imports (optional)

Without AI, imports use built-in layout rules (instant, but expect to fix some paragraph order). With AI, a model organizes the scraped text into articles (about 1–2 minutes per edition with a cloud provider).

Set it up in the running site: **Admin → AI settings**. Pick a provider, paste its API key (stored encrypted; the page only ever shows the last 4 characters), and click **Test connection**. Settings saved there take effect immediately and override anything in `.env`.

| Provider | Data handling | Notes |
|---|---|---|
| Google Gemini | **Free tier: Google may use submitted text to improve its products.** Paid tier: not used for training. | Free key at aistudio.google.com |
| Anthropic Claude | API data not used for training by default | Most accurate; costs per use (well under $1 per edition) |
| OpenAI | API data not used for training by default | Costs per use |
| Local server (Ollama, vLLM, LM Studio, llama.cpp) | **Nothing leaves your server** | Slower (minutes per edition, faster with a GPU) and less accurate on multi-column pages |

The AI only ever receives the article text, and only answers with line numbers: it never retypes or rewrites articles, so it can't change wording.

**Running a local model** (e.g. on the school's server): install [Ollama](https://ollama.com), run `ollama pull qwen2.5:14b`, and set Ollama's context length to 32k or more (`OLLAMA_CONTEXT_LENGTH=32768`). Its default is small and silently cuts off long editions. Then in AI settings choose **Local server** with base URL `http://<server>:11434/v1`. `docker-compose.yml` contains a commented-out `ollama` service for running it alongside the site (base URL `http://ollama:11434/v1`).

API keys saved in the admin are encrypted with `SETTINGS_ENCRYPTION_KEY` (or the session secret if that's not set). If that secret changes, saved keys can't be read and the page asks for them to be re-entered.

### Everyday commands

```sh
docker compose up -d            # start in the background
docker compose logs -f app      # watch the app's log
docker compose down             # stop (data is kept)
docker compose down -v          # stop AND delete all data (database + uploads)
```

Data lives in two Docker volumes: `db-data` (PostgreSQL) and `app-data` (uploaded photos/PDFs and the generated login secret).

---

## Run it without Docker

Requirements: **Node.js 20 or newer**, **PostgreSQL 15 or newer**.

```sh
createdb the1600                                  # or create the database another way
cp .env.example .env                              # set DATABASE_URL, SESSION_SECRET, etc.
npm ci
npx prisma migrate deploy                         # create the tables
npm run db:seed                                   # admin account + defaults
npm run build
COOKIE_SECURE=false npm start                     # http://localhost:3000
```

`SESSION_SECRET` must be a random string of at least 32 characters, e.g. `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`. Uploaded files go to `UPLOAD_DIR` (default `./public/uploads`).

---

## How it's built

| Part | Technology |
|---|---|
| Web app (public site + admin) | [Next.js 15](https://nextjs.org) (React, TypeScript), Tailwind CSS |
| Database | PostgreSQL via [Prisma 7](https://www.prisma.io) (`prisma/schema.prisma`, migrations in `prisma/migrations/`) |
| Rich text | Tiptap (stored as JSON, rendered to safe HTML) |
| PDF processing | MuPDF (WebAssembly) — text extraction, page previews, full-resolution image extraction |
| AI (optional) | Gemini, Claude, OpenAI, or a local OpenAI-compatible server (`src/lib/ai/`) — organizes scraped text into articles |
| File storage | Local disk (`UPLOAD_DIR`), or Vercel Blob if `BLOB_READ_WRITE_TOKEN` is set |

Key folders:

- `src/app/(site)/` — public pages
- `src/app/admin/` — admin screens (login required; see `src/middleware.ts`)
- `src/lib/import/` — PDF/Word import (`organize.ts` explains the scrape-then-organize approach)
- `src/lib/pdf-images/` — the PDF image tool
- `src/app/api/health` — `GET` returns `{"ok":true}` when the app can reach its database

### Configuration (environment variables)

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `SESSION_SECRET` | yes (auto in Docker) | signs admin login cookies; 32+ random characters |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | for first run | first admin account, created by `npm run db:seed` |
| `SITE_URL`, `GOOGLE_*`, `PASSWORD_LOGIN` | no | sign in with school Google accounts: see [docs/GOOGLE-SIGN-IN.md](docs/GOOGLE-SIGN-IN.md) |
| `AI_PROVIDER` | no | `gemini`, `anthropic`, `openai`, `local` or `none` — fallback if nothing is chosen in Admin → AI settings |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | no | Gemini fallback settings |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | no | Claude fallback settings |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | no | OpenAI fallback settings |
| `LOCAL_AI_BASE_URL`, `LOCAL_AI_MODEL`, `LOCAL_AI_API_KEY` | no | local OpenAI-compatible server (e.g. `http://localhost:11434/v1`) |
| `AI_TIMEOUT_MS` | no | how long to wait for the AI per file (default 15 min, 4.5 min on Vercel) |
| `SETTINGS_ENCRYPTION_KEY` | no | encrypts API keys saved in the admin (defaults to `SESSION_SECRET`) |
| `UPLOAD_DIR` | no | where uploads are stored (default `./public/uploads`) |
| `COOKIE_SECURE` | no | `false` to allow login over plain http (local testing only) |
| `BLOB_READ_WRITE_TOKEN` | no | use Vercel Blob instead of local disk |

### Development (for contributors)

```sh
npm ci
npm run db:local        # starts a throwaway local Postgres (`prisma dev`) — or point DATABASE_URL at your own
npx prisma migrate dev
npm run db:seed
npm run dev             # http://localhost:3000
npm test                # unit tests (vitest)
npm run typecheck && npm run lint
```
