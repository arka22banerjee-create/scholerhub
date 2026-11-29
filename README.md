# ScholarHub

ScholarHub is a prototype academic publishing portal for searching, browsing, reading, and citing research papers, with role-based administration.

## Prerequisites

- Node.js 24.15+ and npm
- Docker Desktop (`docker compose`)
- Git

## Setup (clean clone)

1. Copy environment files:
   - `apps/api/.env.example` -> `apps/api/.env`
   - `apps/web/.env.example` -> `apps/web/.env.local`
2. Install dependencies from the repository root:
   ```bash
   npm install
   ```
3. Start PostgreSQL 17 and Mailpit:
   ```bash
   npm run infra:up
   ```
4. Generate the Prisma client, apply migrations, and seed the database (500 articles + PDFs):
   ```bash
   npm run db:setup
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

## Demo accounts

All seeded demo accounts use password `ChangeMe123!` (from `SEED_PASSWORD` in `apps/api/.env`):

| Account | Email | Notes |
| --- | --- | --- |
| Reader | `reader@scholarhub.test` | `READER`, no subscription |
| Subscriber | `subscriber@scholarhub.test` | `READER`, `hasSubscription = true` |
| Author | `author@scholarhub.test` | `READER`, `AUTHOR` (linked to 20 seeded articles) |
| Reviewer | `reviewer@scholarhub.test` | `READER`, `REVIEWER` |
| Editor | `editor@scholarhub.test` | `READER`, `EDITOR` on 2 venues |
| Admin | `admin@scholarhub.test` | `READER`, `ADMIN` |

## Verification scripts

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
```
