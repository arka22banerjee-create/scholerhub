# ScholarHub Progress

## Phase 1

### M1: Scaffold
- Status: **Done**
- Root workspace (`package.json`, `.gitignore`, `.nvmrc`, `docker-compose.yml`, `package-lock.json`)
- `apps/api`: NestJS 12 ESM project with Vitest, `@nestjs/config` startup env validation (`REDIS_URL` optional in Phase 1), global prefix `api/v1` on port `4000`, `GET /api/v1/health`
- `apps/web`: Next.js 16 (App Router, Tailwind 4, ESLint, Vitest) with `/api/v1/:path*` rewrite to `API_INTERNAL_URL`
- Verified:
  - `npm run infra:up` (Postgres 17 + Mailpit containers started)
  - `npm run lint` (0 errors)
  - `npm run typecheck` (API + Web passed)
  - `npm test` (API unit 1/1, API e2e 1/1, Web unit 1/1)
  - `npm run build` (API + Web production build passed)
  - `npm run dev` (`http://localhost:3000/api/v1/health` -> `HTTP 200 {"status":"ok"}`)

### M2: Database and seed
- Status: **Done**
- Installed Prisma 7 (`prisma@7`, `@prisma/client@7`, `@prisma/adapter-pg@7`), `pg`, `dotenv`, `argon2`, `pdf-lib`, `tsx`
- Added full schema from `SPEC.md` §2 in `apps/api/prisma/schema.prisma` and `apps/api/prisma.config.ts`
- Applied initial migration (`20261129101820_init`) and generated client to `apps/api/src/generated/prisma`
- Added `PrismaService` (`PrismaPg` adapter) and updated `GET /api/v1/health` to query the DB (`SELECT 1`)
- Implemented `refreshSearchVector(prisma, articleId)` and deterministic idempotent seed (`apps/api/prisma/seed.ts`): 6 demo users, 40 author users, 6 venues with 2022–2026 issues (demo editor on 2), 2-level subject tree, 500 articles (~30% restricted) with `pdf-lib` PDFs, chronological references with recomputed `citationCount`, and `searchVector` updates; refuses `NODE_ENV=production`
- Verified:
  - `npm run lint` & `npm run typecheck` (passed)
  - `npm run db:setup` run twice consecutively (no errors, 6 venues, 50 issues, 500 articles)
  - `npm test` (API unit 1/1, API e2e 3/3 asserting 500 articles & 0 null `searchVector`, Web unit 1/1)
  - `NODE_ENV=production` seed guard exited 1

