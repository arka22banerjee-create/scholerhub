# ScholarHub

ScholarHub is a prototype academic publishing portal supporting article discovery, full-text and advanced boolean search, citation export, inline PDF reading, author submissions, double-blind peer review, editorial decisions and DOI publishing, reading lists and alerts, and role-based administration.

## Prerequisites

- Node.js 24.15+ and npm
- Docker Desktop (`docker compose`)
- Git

## Development Setup (clean clone)

1. Copy environment files:
   - `apps/api/.env.example` -> `apps/api/.env`
   - `apps/web/.env.example` -> `apps/web/.env.local`
2. Install dependencies from the repository root:
   ```bash
   npm install
   ```
3. Start PostgreSQL 17, Redis 7, and Mailpit:
   ```bash
   npm run infra:up
   ```
4. Generate the Prisma client, apply migrations, and seed the database (500 articles + PDFs):
   ```bash
   npm run db:setup
   ```
   Optional PDF text backfill for existing articles:
   ```bash
   npm -w apps/api exec tsx prisma/backfill-pdf-text.ts
   ```
5. Start the API (`http://localhost:4000`) and Web app (`http://localhost:3000`):
   ```bash
   npm run dev
   ```

Useful URLs:
- Web portal: `http://localhost:3000`
- API health check: `http://localhost:3000/api/v1/health`
- Swagger UI: `http://localhost:4000/api/docs`
- Mailpit inbox: `http://localhost:8025`

## Demo Accounts & Walkthrough

See [docs/DEMO.md](docs/DEMO.md) for the 5-minute demo script. All seeded demo accounts use password `ChangeMe123!` (from `SEED_PASSWORD` in `apps/api/.env`):

| Account | Email | Notes |
| --- | --- | --- |
| Reader | `reader@scholarhub.test` | `READER`, no subscription |
| Subscriber | `subscriber@scholarhub.test` | `READER`, `hasSubscription = true` |
| Author | `author@scholarhub.test` | `READER`, `AUTHOR` (linked to 20 seeded articles) |
| Reviewer | `reviewer@scholarhub.test` | `READER`, `REVIEWER` |
| Editor | `editor@scholarhub.test` | `READER`, `EDITOR` on 2 venues |
| Admin | `admin@scholarhub.test` | `READER`, `ADMIN` |

## Production Docker Compose

1. Create a production environment file (never commit `.env.prod`):
   ```bash
   cp .env.prod.example .env.prod
   ```
   Replace `POSTGRES_PASSWORD`, `JWT_ACCESS_SECRET`, `FILE_TOKEN_SECRET`, and `WEB_URL`.
2. Build and start the stack (`postgres`, `redis`, `mailpit`, one-shot `migrate` running `prisma migrate deploy`, `api`, `web`):
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
   ```
3. Check health:
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.prod ps
   curl http://localhost:3000/api/v1/health
   ```

Persistent Docker volumes:
- `postgres_data`: PostgreSQL 17 database files
- `redis_data`: Redis state
- `api_storage`: Uploaded and published PDF files (`/app/storage`)

## Backup & Restore

Linux/macOS (`bash`):
```bash
./scripts/backup.sh
./scripts/restore.sh backups/<timestamp>
```

Windows (`PowerShell`):
```powershell
.\scripts\backup.ps1
.\scripts\restore.ps1 -BackupDir backups\<timestamp>
```

## Verification, Security & Load Testing

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
```

With the production build running (`npm -w apps/api run start:prod` and `npm -w apps/web run start`):
```bash
node scripts/load-test.mjs
```

CI runs automatically on pushes to `main` and pull requests via `.github/workflows/ci.yml`.
