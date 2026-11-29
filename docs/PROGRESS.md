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

### M3: Auth and roles (F1)
- Status: **Done**
- Implemented `SPEC.md` §3 authentication in `apps/api`: Argon2id passwords, 15m in-memory JWT access tokens, 7d `httpOnly`/`SameSite=Strict` refresh tokens with rotation and reuse revocation, `X-Requested-With: scholarhub` CSRF header check, Mailpit password reset emails (1h single-use token), `GET`/`PATCH /me`
- Implemented `JwtAuthGuard`, `OptionalJwtAuthGuard`, `@Roles()`, `@VenueScope()`, `RolesGuard`, `GlobalExceptionFilter` (`{ code, message, details }`), `RealIpThrottlerGuard` (`trust proxy`), `helmet`, Swagger at `/api/docs`
- Implemented `apps/web` auth context (`AuthProvider`) with shared in-flight refresh deduplication, `apiFetch` auto-refresh, `ProtectedRoute`, `/login`, `/register`, `/reset`, and `/account`
- Verified:
  - `npm run lint`, `npm run typecheck`, `npm run build` (passed)
  - `npm -w apps/api run test` (3/3), `npm -w apps/web run test` (3/3)
  - `npm -w apps/api run test:e2e` (7/7, including Mailpit email delivery, refresh reuse revocation, RBAC + venue scope, rate limits)

### M4: Search, browse and article page (F2, F3, F4, F7)
- Status: **Done**
- Implemented `CatalogueModule` (`GET /home`, `GET /venues`, `GET /venues/:slug`, `GET /issues/:id`, `GET /subjects`, `GET /articles/:id` with `hasAccess` check and view counting) and `SearchModule` (`GET /search` with parameterised `Prisma.sql`, `websearch_to_tsquery`, `ts_rank`, cross-filtered facets, sort modes, pagination, 60/min rate limit)
- Implemented Next.js App Router pages: `/` (hero search, 2-level subjects, recent & most-downloaded), `/search` (URL-driven state, desktop sidebar + mobile 360px filter drawer, facets, sort, pagination, bulk citation selection), `/articles/[id]` (server-rendered with `citation_*` meta tags, `Sample DOI`, references), `/venues`, `/venues/[slug]`, and `/issues/[id]`
- Verified:
  - `npm run lint`, `npm run typecheck`, `npm run build` (passed, including Partial Prerender on all dynamic routes)
  - `npm -w apps/api run test` (3/3), `npm -w apps/web run test` (3/3)
  - `npm -w apps/api run test:e2e` (11/11: title-outranks-abstract ranking, all filters/sorts/facets, pagination, empty query, special characters, browse routes, access flag, view counting)

### M5: PDF and citations (F5, F6)
- Status: **Done**
- Implemented `StorageService` interface and `LocalDiskStorageService` with path-traversal protection
- Implemented `FilesModule`: `GET /articles/:id/pdf` (enforces `SPEC.md` §1 access rules, increments `downloadCount`, emits 60s HMAC-signed token URL, 30/min rate limit) and `GET /files/download` (validates HMAC signature & expiry, streams PDF with `Accept-Ranges` / `206 Partial Content` byte-range support)
- Implemented `CitationsModule`: `GET /articles/:id/citation` and `GET /citations` (max 20) supporting `bibtex` (with single-pass escaping), `ris`, and `text`
- Implemented `PdfViewer` (`react-pdf` client component loaded via `next/dynamic` with `ssr: false` and `pdf.worker.min.mjs` copied by `predev`/`prebuild`), `CiteDialog`, `Download PDF` button, and restricted access prompt on `/articles/[id]`
- Verified:
  - `npm run lint`, `npm run typecheck`, `npm run build` (passed)
  - `npm -w apps/api run test` (7/7, including citation escaping & snapshot tests), `npm -w apps/web run test` (3/3)
  - `npm -w apps/api run test:e2e` (14/14, including full role/ownership PDF matrix, byte-range 206 streaming, altered/expired token 401s, single/bulk citations & >20 rejection)

### M6: Admin (F11)
- Status: **Done**
- Implemented `AdminModule` (`GET /admin/stats`, `GET/POST/PATCH /admin/users`, `/admin/venues`, `/admin/subjects`), protected by `JwtAuthGuard` + `RolesGuard` (`@Roles(Role.ADMIN)`), preventing removal/disabling of the last active admin (`409 LAST_ADMIN_PROTECTED`), revoking refresh tokens on disable/delete, and recording changes in `AuditLog`
- Implemented `/admin` dashboard (`ProtectedRoute roles={['ADMIN']}`) with Overview, Users & Roles, Venues, and Subjects management tabs
- Verified:
  - `npm run lint`, `npm run typecheck`, `npm run build` (passed)
  - `npm -w apps/api run test` (7/7), `npm -w apps/web run test` (3/3)
  - `npm -w apps/api run test:e2e` (17/17, including 401/403 checks on every admin route, last-admin protection, `AuditLog` persistence, and public venue/subject reflection)

### Phase 1 Exit
- Status: **Done**
- Added `README.md` with clean-clone setup steps and demo accounts
- Added `playwright.config.ts` and `e2e/phase1.spec.ts` covering guest search/filter/PDF/citation (360px mobile + keyboard + `react-pdf` production build) and register/login/logout/admin-venue journeys

## Phase 2

### M1: Submissions (F8)
- Status: **Done**
- Implemented `SubmissionWorkflowService` encoding `SPEC.md` §6 transition table, transactional state updates, preconditions, conflict-of-interest checks, and `AuditLog` entries
- Implemented `SubmissionsModule` (`GET/POST /submissions`, `GET/PATCH /submissions/:id`, `POST /submissions/:id/files` with `%PDF-` signature + MIME + 20 MB checks, `submit`/`resubmit`/`withdraw`, `GET /submissions/:id/versions/:n/pdf`)
- Implemented `/dashboard/submissions` with 4-step draft-saving wizard, version PDF access, withdrawal, and `AuditLog` status timeline
- Verified:
  - `npm run lint`, `npm run typecheck`, `npm run build` (passed)
  - `npm -w apps/api run test` (10/10, including all allowed/forbidden transitions in `submission-workflow.service.spec.ts`), `npm -w apps/web run test` (3/3)
  - `npm -w apps/api run test:e2e` (18/18, including non-PDF/renamed/oversized rejection and cross-user isolation)

### M2: Peer review (F9)
- Status: **Done**
- Implemented `ReviewsModule` (`GET /editor/submissions` scoped to editor venues, `POST /submissions/:id/invitations`, `GET /reviews`, `GET/PATCH /reviews/:id`)
- Enforced single-blind isolation with separate DTOs (`AuthorSafeSubmissionDto` with sanitized `submission.*` timeline and no reviewer identity/`privateNote`, `ReviewerAssignmentDto` with PDF gated until `accepted`/`completed`, `EditorSubmissionDto` with full review details), blocked self-review and unassigned reviewers
- Implemented `/dashboard/reviews` (`ProtectedRoute roles={['REVIEWER', 'ADMIN']}`) for accept/decline, PDF viewing, and review submission
- Verified:
  - `npm run lint`, `npm run typecheck`, `npm run build` (passed)
  - `npm -w apps/api run test` (10/10), `npm -w apps/web run test` (3/3)
  - `npm -w apps/api run test:e2e` (19/19, including `reviews.e2e-spec.ts` proving author responses never leak reviewer identity or `privateNote`)

### M3: Decisions and publishing (F10)
- Status: **Done**
- Implemented `EditorModule` (`GET /editor/venues`, `POST /issues`, `POST /submissions/:id/screen`, `POST /submissions/:id/resume`, `POST /submissions/:id/decision`, `POST /submissions/:id/publish`)
- Transactional publishing creates `Article`, links `Authorship.articleId`, copies subjects and latest file, assigns unique `10.5555/scholarhub.<year>.<seq>` sample DOI, sets `publishedAt`, refreshes `searchVector` inside the transaction, and prevents duplicate publishing (`409`)
- Implemented `/dashboard/editor` (`ProtectedRoute roles={['EDITOR', 'ADMIN']}`) with screening, reviewer invitations, review inspection, decisions, resume, issue builder, and publish controls
- Verified:
  - `npm run lint`, `npm run typecheck`, `npm run build` (passed)
  - `npm -w apps/api run test` (10/10), `npm -w apps/web run test` (3/3), `npm -w apps/api run test:e2e` (20/20, including `publishing.e2e-spec.ts`)
  - `npm run test:e2e` (3/3 Playwright journeys, including `e2e/publishing.spec.ts` full revision-round publishing journey -> guest search)

### M4: Background jobs and notifications (F15, F16)
- Status: **Done**
- Added `redis:7-alpine` to `docker-compose.yml` and required `REDIS_URL` in env validation
- Implemented `JobsModule` (BullMQ `email`, `pdf-extract`, and `alerts` queues with 3 retries + exponential backoff, deterministic job IDs, post-commit enqueuing, `unpdf` full-text extraction + `refreshSearchVector`, followed-author & saved-search alerts, and graceful recovery without half-written state when Redis is unavailable)
- Implemented `NotificationsModule` (`GET /me/notifications`, `PATCH /me/notifications/:id/read`, `POST /me/notifications/read-all`) and wired in-app + email notifications into invitations, workflow transitions, and article publishing
- Added `apps/api/prisma/backfill-pdf-text.ts` and updated `seed.ts` to extract PDF text via `unpdf`; backfilled all 500 seeded articles
- Verified:
  - `npm run lint`, `npm run typecheck`, `npm run build` (passed)
  - `npm -w apps/api run test` (10/10), `npm -w apps/web run test` (3/3)
  - `npm -w apps/api run test:e2e` (22/22, including `jobs-notifications.e2e-spec.ts`)

### M5: Library, profiles, advanced search (F12, F13, F14)
- Status: **Done**
- Implemented `LibraryModule`: reading lists (`/me/lists`, `/me/lists/:id/items`), saved searches (`/me/searches`), author follows (`/me/follows`) with strict ownership checks, and public `GET /authors/:id` profiles (publications, co-authors, metrics, follower status)
- Implemented `POST /search/advanced` supporting `title`, `author`, `abstract`, `keywords`, and `fullText` with top-to-bottom `AND`/`OR`/`NOT` evaluation via parameterised `Prisma.sql`
- Implemented `/library`, `/search/advanced`, `/authors/[id]`, author links and list saving on `/articles/[id]`, and `Save search` on `/search`
- Verified:
  - `npm run lint`, `npm run typecheck`, `npm run build` (20/20 routes built)
  - `npm -w apps/api run test:e2e` (24/24, including `library-advanced.e2e-spec.ts` cross-user isolation, boolean precedence, and SQL injection resistance)

### M6: OAI-PMH, COUNTER stats, institutional auth (F17, F18)
- Status: **Skipped** (optional milestone skipped by user)

### M7: Hardening and release
- Status: **Done**
- Implemented `DELETE /me` GDPR account deletion (`anonymise` name/email, revoke refresh tokens, remove roles/lists/searches/follows/notifications, preserve published `Authorship` names, block last active admin with `409 LAST_ADMIN_PROTECTED`) and `/account` UI button
- Completed security pass (`helmet`, origin-checked CORS in `app.setup.ts`, `RealIpThrottlerGuard`, permission matrix e2e covering 401/403 across all protected endpoints in `apps/api/test/security-matrix.e2e-spec.ts`)
- Audited dependencies with `npm audit` (8 vulnerabilities: 2 low, 1 moderate, 5 high in `@prisma/config`/`effect`, `@nestjs/mau`/`inquirer`/`tmp`, and `undici`; major downgrades/breaking fixes deferred cleanly)
- Added `@axe-core/playwright` and `e2e/a11y.spec.ts` covering WCAG 2.1 AA checks across 11 public and authenticated pages (0 serious or critical violations)
- Verified `SPEC.md` §10 load targets with `scripts/load-test.mjs` (50 concurrent users × 4 iterations = 200 requests per benchmark against built production servers):
  - Search API (`GET /api/v1/search?q=Adaptive`): p50 `348 ms`, p95 `429 ms` (< 800 ms target), p99 `452 ms`, 0 failures
  - Article SSR (`GET /articles/[id]`): p50 `739 ms`, p95 `1423 ms` (< 2500 ms target), p99 `1627 ms`, 0 failures
- Added production container & ops assets: `apps/api/Dockerfile`, `apps/web/Dockerfile`, `.dockerignore`, `.env.prod.example`, `docker-compose.prod.yml` (with health checks, one-shot `prisma migrate deploy`, and persistent `postgres_data`, `redis_data`, `api_storage` volumes), `scripts/backup.sh`, `scripts/restore.sh`, `scripts/backup.ps1`, `scripts/restore.ps1`
- Added `.github/workflows/ci.yml`, `docs/DEMO.md`, and updated `README.md`
- Verified production Docker Compose boot (`scholarhub_prod` healthy on all services, `GET /api/v1/health` -> `200 {"status":"ok","db":"ok"}`, `GET /` -> `200`) and verified database + uploaded file backup/restore into a clean empty DB (`500` `Article` rows and `503` storage files restored)

### Phase 2 Exit & Known Limitations
- Status: **Done** (ready for deployment target selection)
- Verified end-to-end across `npm run lint`, `npm run typecheck`, `npm test` (API unit 10/10, API e2e 26/26, Web unit 3/3), `npm run build`, and `npm run test:e2e` (Playwright 4/4)
- **Known limitations:**
  - `F17` (OAI-PMH 2.0 + COUNTER usage reports) and `F18` (institutional IP ranges & Shibboleth SSO) were skipped per user direction.
  - Minted DOIs use the non-resolving local prefix `10.5555/scholarhub.<year>.<seq>` (`Sample DOI` badge); production Crossref/DataCite deposit is not wired in this prototype.
  - `npm audit` reports 8 advisories (`effect`/`@prisma/config`, `tmp`/`inquirer`/`@nestjs/mau`, `undici`) whose npm audit fixes require breaking major updates and were intentionally not force-installed.
  - Docker Hub pull/rate limits or host-specific reverse-proxy TLS termination (Caddy/Nginx/Cloudflare/PaaS ingress) must be configured when choosing the deployment host.












