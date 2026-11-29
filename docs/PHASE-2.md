# Phase 2: submission, review, publishing and release

**Goal:** a paper goes from draft to published and appears in search, with no manual database edits.

**Before starting:** Phase 1 is approved. Run `npm run db:setup`, `lint`, `typecheck`, `test`, `build`, `test:e2e`. Fix failures first.

Use new Prisma migrations for any schema change. Never edit an applied migration.

## M1. Submissions (F8)
1. One `SubmissionWorkflow` service holding the table in `SPEC.md` section 6.
2. Submission APIs, versioned uploads (section 7), ownership checks.
3. Wizard: venue and metadata, authors, PDF upload, review and submit. Each step saves the draft.
4. Dashboard list and status timeline built from `AuditLog`.

**Verify:** unit tests for every allowed and forbidden transition; non-PDF, renamed file and over-20 MB uploads are rejected; another user cannot read or change a submission.

## M2. Peer review (F9)
1. Invitations, accept or decline, due dates, review form, `/dashboard/reviews`.
2. Editor queue limited to the editor's venues.
3. Reviewers can open the manuscript only after accepting.
4. Use separate response DTOs for authors, reviewers and editors.

**Verify:** tests prove authors never receive reviewer identity or `privateNote`, from any endpoint; unassigned reviewers get 403; self-review is blocked.

## M3. Decisions and publishing (F10)
1. Screen, decision, resubmit, resume, issue creation, publish.
2. Publishing runs in one transaction: create the article, set `articleId` on authorships, copy subjects and the latest file, assign a unique sample DOI (`10.5555/scholarhub.<year>.<sequence>`), set `publishedAt`, refresh the search vector, set status.
3. Repeating a publish request must not create a second article.

**Verify:** Playwright runs the full journey with a revision round: author, editor, reviewer, editor, then guest finds the article in search.

## M4. Background jobs and notifications (F15, F16)
1. Add `redis:7-alpine` to Docker Compose; add BullMQ.
2. Queues: email, PDF text extraction (for example `unpdf`), saved-search and followed-author alerts. 3 retries with backoff; jobs are safe to repeat.
3. Enqueue only after the database transaction commits.
4. In-app notifications and email for invitations, status changes and followed authors.
5. Extracted text goes to `fullText`; refresh the search vector. Backfill seeded articles.

**Verify:** a word found only inside a PDF is searchable; emails appear in Mailpit; with Redis stopped, core requests give a clear error or recover, and no data is half-written.

## M5. Library, profiles, advanced search (F12, F13, F14)
1. Reading lists and saved searches; follow authors.
2. Author profiles with publications, co-authors, citations and downloads.
3. Advanced search with fields title, author, abstract, keywords, full text; operators AND, OR, NOT evaluated top to bottom; parameterised queries.

**Verify:** users cannot access each other's lists; tests cover operator combinations and injection attempts.

## M6. Optional (F17, F18)
Ask the user first. Related articles by shared keywords and subjects; charts for views, downloads and submission turnaround.

## M7. Hardening and release
1. `DELETE /me`: anonymise the user, keep published authorship names, revoke tokens. Block deleting the last admin.
2. Security pass: permission matrix test for every route, rate limits, headers, CORS, upload limits, `npm audit` (report findings; do not force-upgrade major versions).
3. Accessibility checks with `@axe-core/playwright`; fix serious and critical issues.
4. Load test search and article pages against `SPEC.md` section 10; report the numbers.
5. Production Dockerfiles for web and API, `docker-compose.prod.yml`, health checks, `prisma migrate deploy` as a release step, persistent volumes for database and files, backup and restore script.
6. GitHub Actions: install, generate, lint, typecheck, test, build, Playwright.
7. `README.md` and a 5-minute demo script.

**Do not deploy.** Ask the user which host to use.

## Phase 2 exit
- [ ] All Phase 1 and Phase 2 checks pass from a clean clone
- [ ] Full publishing journey passes in Playwright
- [ ] Production Compose stack starts and passes health checks
- [ ] Backup restores successfully into an empty database
- [ ] No secrets in the repository
- [ ] `docs/PROGRESS.md` lists known limitations

Report results, then **stop**.
