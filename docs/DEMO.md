# ScholarHub 5-Minute Live Demo Script

This walkthrough covers guest discovery, authentication, author submission, blind peer review, editorial publishing, reader library workflows, and admin management.

## Demo Accounts (Local / Seeded)

Password for all seeded demo users: `SEED_PASSWORD` from `apps/api/.env` (default in `.env.example`: `ChangeMe123!`).

- **Admin:** `admin@scholarhub.test`
- **Editor:** `editor@scholarhub.test` (scoped to Computer Science & Economics venues)
- **Reviewer:** `reviewer@scholarhub.test`
- **Author:** `author@scholarhub.test`
- **Reader (with subscription):** `reader@scholarhub.test`

---

## Minute 0:00 – 1:00 | Public Discovery, Full-Text Search & Citations

1. Open `http://localhost:3000/`. Highlight the search bar, featured venues, subject facets, and latest published articles (500 seeded papers across 6 venues).
2. Search for `Adaptive` and filter by **Open Access** and year range to demonstrate weighted PostgreSQL `tsvector` full-text search, highlighted snippets, and URL-synced facets.
3. Open an **Open Access** article (`/articles/[id]`): show the abstract, authors (clickable to `/authors/[id]`), BibTeX/RIS export buttons, and inline React-PDF viewer with zoom and page navigation.
4. Open `/search/advanced` and demonstrate boolean/field search (`title:"Adaptive" AND abstract:"inference"`).

## Minute 1:00 – 2:00 | Author Submission Wizard

1. Sign out if signed in, then sign in as `author@scholarhub.test` on `/login`.
2. Navigate to `/dashboard/submissions` and click **New Submission**.
3. Complete the 4-step wizard:
   - Step 1: Select a venue & article type
   - Step 2: Enter title, abstract, and keywords
   - Step 3: Add co-authors and reorder
   - Step 4: Upload a PDF (`<= 20 MB`), submit, and inspect the live submission status timeline.

## Minute 2:00 – 3:00 | Editorial Screening & Double-Blind Review

1. Sign in as `editor@scholarhub.test` and open `/dashboard/editor`.
2. Notice the queue is scoped to venues where this user is an editor.
3. Advance the new submission from `submitted` to `under_review` and assign `reviewer@scholarhub.test` with a due date.
4. Sign in as `reviewer@scholarhub.test`, open `/dashboard/reviews`, inspect the **blinded** manuscript (author identities omitted), open the reviewer PDF, submit a recommendation and ratings, plus an editor-only private note.

## Minute 3:00 – 4:15 | Revision Round, Issue Assignment & Publishing

1. Back as `editor@scholarhub.test`, view both public comments and the private reviewer note, then issue **Revision Required**.
2. Back as `author@scholarhub.test`, verify only public comments appear (no reviewer name or private note), upload a revised PDF, and resubmit.
3. As `editor@scholarhub.test`, accept the revised paper and publish it into a venue issue (or create a new issue directly from `/dashboard/editor`). Show the minted `10.5555/scholarhub.<year>.<seq>` DOI.
4. Open `/search` as a guest and confirm the newly published paper is immediately indexed (including full PDF text extracted asynchronously via BullMQ) and readable.

## Minute 4:15 – 5:00 | Library, Alerts, Admin Console & Account Erasure

1. Sign in as `reader@scholarhub.test`, save the paper into a reading list on `/library`, save an alert query, follow the author/venue, and view `/me/notifications` (`Alerts` badge).
2. Sign in as `admin@scholarhub.test` on `/admin`: show platform KPI cards, manage user roles & venue assignments, toggle venue archival, and manage subjects.
3. Open `/account` to demonstrate profile updates and GDPR self-delete (`DELETE /me`), which anonymises personal fields while preserving published authorship credit and preventing deletion of the last active admin.
