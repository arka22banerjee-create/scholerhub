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
