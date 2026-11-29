# ScholarHub: agent rules

ScholarHub is a prototype research publishing portal: search and read papers, submit manuscripts, peer review them, publish them.

## Read first
1. `docs/SPEC.md`: data model, API, permissions, status rules, pages. It is the source of truth.
2. `docs/PHASE-1.md` or `docs/PHASE-2.md`: the phase you were asked to build.
3. `docs/PROGRESS.md`: what is already done. Create it if missing.

## How to work
- Do one milestone at a time, in order.
- Before coding a milestone, write a short task list.
- A milestone is done only when every command under "Verify" passes. Show the real output.
- After it passes: update `docs/PROGRESS.md`, then commit with the message `phaseX-mY: summary`.
- Never mark work done if a check fails. Never delete, skip or weaken a test to make it pass.
- If the same error survives 3 attempts, stop and report: error, what you tried, options.
- Stop at the end of each phase and wait for approval.
- Do not build features from a later phase, or features not in the spec.
- If the spec is ambiguous or wrong, ask. Record approved changes in `docs/SPEC.md`.

## Ask before
- Deleting files you did not create, or resetting a database that holds data you did not seed
- Running `prisma migrate reset`, `docker compose down -v` or `git push --force`
- Deploying, creating paid resources, or adding a service not listed below

## Stack (pin these major versions)
| Part | Choice |
| --- | --- |
| Runtime | Node.js 24 LTS (24.15 or newer), npm workspaces |
| Frontend | Next.js 16 (App Router), React, TypeScript, Tailwind CSS 4 |
| Client data and forms | TanStack Query 5, React Hook Form, Zod |
| PDF viewer | react-pdf (PDF.js) |
| Backend | NestJS 12, ESM project, Vitest |
| Database | PostgreSQL 17 (`postgres:17-alpine`) |
| ORM | Prisma 7 with `@prisma/adapter-pg` |
| Auth | `@nestjs/jwt`, `argon2` |
| Files | Local disk behind a `StorageService` interface |
| Email (dev) | Nodemailer to Mailpit (`axllent/mailpit`) |
| Jobs (Phase 2) | Redis 7, BullMQ |
| E2E tests | Playwright |

## Version traps
- **Prisma:** always install `prisma@7`, `@prisma/client@7`, `@prisma/adapter-pg@7`. Never run `npm i prisma` without a version or use `prisma@latest`: it installs the Prisma 8 release candidate.
- Prisma 7 needs `prisma.config.ts`, the `prisma-client` generator with an `output` path, a driver adapter, and `dotenv`.
- Prisma 7 `migrate dev` does **not** generate the client or seed. Run `prisma generate` and `prisma db seed` yourself.
- **NestJS:** ESM project. Relative imports end in `.js`.
- **TypeScript:** keep the version the scaffolds install. Do not upgrade to TypeScript 7.
- **Next.js 16:** `params` and `searchParams` are Promises and must be awaited. Middleware is `proxy.ts`. `next lint` no longer exists; call ESLint directly.
- **Tailwind 4:** configure in CSS with `@import "tailwindcss"`.
- **No MinIO:** its community edition is archived and its official images were withdrawn. Do not add it.
- Check the installed package's documentation before using an API you are unsure about. Do not downgrade a major version to get past an error without asking.
- Commit `package-lock.json`.

## Repository layout
```
/
  AGENTS.md
  docs/            SPEC.md, PHASE-1.md, PHASE-2.md, PROGRESS.md
  apps/api/        NestJS
    prisma/        schema.prisma, migrations, seed.ts
    src/modules/   auth, users, catalogue, search, files, citations, admin,
                   submissions, reviews, library, notifications, metrics
    src/common/    guards, decorators, filters, pipes
    test/          e2e tests
  apps/web/        Next.js
    src/app/       routes
    src/components/
    src/lib/       api client, auth, schemas
  e2e/             Playwright
  docker-compose.yml
  package.json     workspaces + root scripts
```

## Root scripts (create in Phase 1)
| Script | Does |
| --- | --- |
| `npm run infra:up` | Start Docker services |
| `npm run db:setup` | `prisma generate`, `prisma migrate deploy`, `prisma db seed` |
| `npm run dev` | API on :4000 and web on :3000 together |
| `npm run lint` | ESLint (or the scaffold's linter) in both apps |
| `npm run typecheck` | `tsc --noEmit` in both apps |
| `npm test` | API unit and e2e tests, web unit tests |
| `npm run build` | Build both apps |
| `npm run test:e2e` | Playwright journeys |

## Code rules
- TypeScript strict mode. No `any` without a comment explaining why.
- Controllers stay thin; business rules live in services.
- Validate every input with DTOs and a global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`).
- Enforce roles **and ownership** on the server. Hiding a button is not security.
- Every error response is `{ code, message, details }`.
- Never return `passwordHash`, token hashes, storage keys, reviewer identity to authors, or editor-only notes.
- Raw SQL only through Prisma tagged templates (parameterised). Never build SQL by string concatenation.
- Secrets live in `.env` files that are git-ignored. Keep `.env.example` current.
- Every data view has loading, empty and error states. Layouts work from 360 px. Target WCAG 2.1 AA.
- Demo content is generated. Never copy papers, logos or text from real publishers.
