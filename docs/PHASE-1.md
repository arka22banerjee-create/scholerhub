# Phase 1: foundation, discovery and reading

**Goal:** anyone can search, browse, read and cite papers; users can sign in; admins can manage the catalogue.

**Out of this phase:** submissions, reviews, publishing, library, notifications, author profiles, Redis.

**Before starting:** confirm `node -v` (24.15+), `npm -v`, `docker compose version`, `git --version`. If one is missing, stop and tell the user.

## M1. Scaffold
1. Root `package.json` with workspaces `apps/*`, scripts from `AGENTS.md`, `engines.node`. Add `.gitignore` (env files, storage, generated Prisma client, build output) and `.nvmrc`.
2. API: run `npx @nestjs/cli@12 new --help`, then create `apps/api` as an **ESM** project with npm, skipping git and install.
3. Web: `npx create-next-app@16 apps/web --typescript --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm --skip-install --disable-git --yes`
4. `docker-compose.yml`: `postgres:17-alpine` (user and password `scholar`, database `scholarhub`, named volume, healthcheck) and `axllent/mailpit` (ports 1025, 8025).
5. Install from the root. Keep one lockfile.
6. API: global prefix `api/v1`, port 4000, `@nestjs/config` with startup validation of env variables, `GET /health`.
7. Web: rewrite `/api/v1/:path*` to `API_INTERNAL_URL`.

**Verify:** `npm run infra:up`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`; with `npm run dev`, `http://localhost:3000/api/v1/health` returns OK.

## M2. Database and seed
1. `npm install -w apps/api @prisma/client@7 @prisma/adapter-pg@7 pg dotenv`
2. `npm install -w apps/api -D prisma@7 tsx`
3. Add the schema from `SPEC.md` section 2.
4. `apps/api/prisma.config.ts`: import `dotenv/config`; set `schema`, `migrations.path`, `migrations.seed = "tsx prisma/seed.ts"`, `datasource.url = env("DATABASE_URL")`.
5. Run `prisma validate`, `prisma migrate dev --name init`, `prisma generate`.
6. `PrismaService` extends the generated client and passes a `PrismaPg` adapter. Update the health check to query the database.
7. Seed (deterministic and safe to run twice):
   - 1 demo account each for reader (no subscription), subscriber, author, reviewer, editor and admin (`<role>@scholarhub.test`, password from `SEED_PASSWORD`)
   - 40 generated author users with no password
   - 6 venues (4 journals, 2 conferences) with issues from 2022 to 2026; demo editor assigned to 2
   - 2-level subject tree
   - 500 generated articles, about 30% restricted, 1 to 5 authors each, a small real PDF each (generate with `pdf-lib`)
   - references linking to older seeded articles, then recompute `citationCount`
   - `refreshSearchVector` for every article
8. Seed refuses to run when `NODE_ENV=production`.

**Verify:** `npm run db:setup` twice with no errors; a test asserts 500 articles and no null `searchVector`.

## M3. Auth and roles (F1)
1. Implement `SPEC.md` section 3: register, login, refresh, logout, forgot and reset password, `/me`.
2. `JwtAuthGuard`, `@Roles()`, `RolesGuard` with venue scope, global error filter, throttling, security headers (`helmet`).
3. Web: account pages, auth context that refreshes on load, one shared in-flight refresh request, protected-route component.

**Verify:** e2e tests for success and failure of each route, refresh rotation and reuse, wrong role gets 403, no token gets 401; reset email appears in Mailpit.

## M4. Search, browse and article page (F2, F3, F4, F7)
1. `/search`, `/articles/:id`, `/venues`, `/issues`, `/subjects`, `/home` per `SPEC.md` sections 4 and 5.
2. Web: shared layout and design tokens, home, search, article and browse pages.
3. Search state lives in the URL. Show sample DOI as plain text labelled "Sample DOI".

**Verify:** tests for ranking (title match outranks abstract match), each filter and sort, facets, pagination, empty query, special characters; pages work at 360 px and by keyboard.

## M5. PDF and citations (F5, F6)
1. `StorageService` interface with a local-disk implementation.
2. Signed download flow with range support; access rules from `SPEC.md` section 1.
3. Citation service for BibTeX, RIS and plain text, single and bulk, with correct escaping.
4. Web: `react-pdf` viewer loaded only in the browser (client component, dynamic import with SSR off), with the PDF.js worker configured; Download button; access message; Cite dialog with copy and download.

**Verify:** a matrix test of every user type against open and restricted PDFs; expired or altered token is rejected; citation snapshot tests; viewer renders in a production build.

## M6. Admin (F11)
1. Admin APIs and `/admin` pages: users, roles, status, venues, subjects, counts.
2. Prevent removing or disabling the last admin. Log changes in `AuditLog`.

**Verify:** non-admins get 403 on every admin route; admin changes show in the public pages.

## Phase 1 exit
- [ ] A clean clone runs with: copy env files, `npm install`, `npm run infra:up`, `npm run db:setup`, `npm run dev`
- [ ] `lint`, `typecheck`, `test`, `build` pass
- [ ] Playwright: guest searches, filters, opens an article, views the PDF, copies a citation
- [ ] Playwright: register, sign in, sign out; admin creates a venue
- [ ] `README.md` lists setup steps and demo accounts
- [ ] `docs/PROGRESS.md` is current

Report results and any deviations, then **stop**.
