# ScholarHub specification

## 1. Roles
| Role | Can |
| --- | --- |
| Guest (not signed in) | Search, browse, read metadata, open open-access PDFs, export citations |
| READER | Guest rights, plus reading lists, saved searches, follows, notifications |
| AUTHOR | Submit, revise, withdraw and track own submissions |
| REVIEWER | See assigned manuscripts and submit reviews |
| EDITOR (per venue) | Screen, invite reviewers, decide, create issues, publish for that venue |
| ADMIN | Manage users, roles, venues, subjects; view statistics |

- One user can hold several roles. Registration grants READER and AUTHOR.
- Accepting or receiving an invitation grants REVIEWER.
- EDITOR is stored with a `venueId`.

**Restricted PDF access** (`openAccess = false`): users with `hasSubscription`, the article's linked authors, editors of its venue, and admins.

## 2. Database (`apps/api/prisma/schema.prisma`)
```prisma
generator client {
  provider            = "prisma-client"
  output              = "../src/generated/prisma"
  moduleFormat        = "esm"
  importFileExtension = "js"
}

datasource db {
  provider = "postgresql"
}

enum Role {
  READER
  AUTHOR
  REVIEWER
  EDITOR
  ADMIN
}
enum UserStatus {
  active
  disabled
  deleted
}
enum TokenType {
  refresh
  reset
}
enum VenueType {
  journal
  conference
}
enum SubmissionStatus {
  draft
  submitted
  under_review
  revision_requested
  accepted
  published
  rejected
  withdrawn
}
enum InviteStatus {
  invited
  accepted
  declined
  completed
}
enum Recommendation {
  accept
  minor_revision
  major_revision
  reject
}
enum EventType {
  view
  download
}

model User {
  id              String         @id @default(uuid())
  name            String
  email           String         @unique
  passwordHash    String?
  affiliation     String?
  bio             String?
  hasSubscription Boolean        @default(false)
  status          UserStatus     @default(active)
  createdAt       DateTime       @default(now())
  roles           UserRole[]
  tokens          AuthToken[]
  submissions     Submission[]
  authorships     Authorship[]
  reviews         Review[]
  files           StoredFile[]
  readingLists    ReadingList[]
  savedSearches   SavedSearch[]
  following       Follow[]       @relation("follower")
  followers       Follow[]       @relation("followed")
  notifications   Notification[]
  auditLogs       AuditLog[]
}

model UserRole {
  id      String  @id @default(uuid())
  userId  String
  role    Role
  venueId String?
  user    User    @relation(fields: [userId], references: [id], onDelete: Cascade)
  venue   Venue?  @relation(fields: [venueId], references: [id], onDelete: Cascade)

  @@unique([userId, role, venueId])
}

model AuthToken {
  id        String    @id @default(uuid())
  userId    String
  type      TokenType
  tokenHash String    @unique
  expiresAt DateTime
  usedAt    DateTime?
  user      User      @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model Venue {
  id          String       @id @default(uuid())
  slug        String       @unique
  name        String
  type        VenueType
  description String
  issues      Issue[]
  submissions Submission[]
  editors     UserRole[]
}

model Issue {
  id          String    @id @default(uuid())
  venueId     String
  year        Int
  volume      Int
  number      Int
  publishedAt DateTime?
  venue       Venue     @relation(fields: [venueId], references: [id])
  articles    Article[]

  @@unique([venueId, volume, number])
}

model Subject {
  id          String       @id @default(uuid())
  name        String       @unique
  parentId    String?
  parent      Subject?     @relation("tree", fields: [parentId], references: [id])
  children    Subject[]    @relation("tree")
  articles    Article[]
  submissions Submission[]
}

model StoredFile {
  id           String              @id @default(uuid())
  storageKey   String              @unique
  originalName String
  size         Int
  mimeType     String
  checksum     String
  uploadedById String?
  createdAt    DateTime            @default(now())
  uploadedBy   User?               @relation(fields: [uploadedById], references: [id])
  versions     SubmissionVersion[]
  articles     Article[]
}

model Submission {
  id          String              @id @default(uuid())
  venueId     String
  submitterId String
  title       String
  abstract    String              @default("")
  keywords    String[]
  status      SubmissionStatus    @default(draft)
  submittedAt DateTime?
  createdAt   DateTime            @default(now())
  updatedAt   DateTime            @updatedAt
  venue       Venue               @relation(fields: [venueId], references: [id])
  submitter   User                @relation(fields: [submitterId], references: [id])
  versions    SubmissionVersion[]
  authors     Authorship[]
  subjects    Subject[]
  article     Article?
}

model SubmissionVersion {
  id           String     @id @default(uuid())
  submissionId String
  number       Int
  fileId       String
  responseNote String?
  submittedAt  DateTime?
  createdAt    DateTime   @default(now())
  submission   Submission @relation(fields: [submissionId], references: [id], onDelete: Cascade)
  file         StoredFile @relation(fields: [fileId], references: [id])
  reviews      Review[]

  @@unique([submissionId, number])
}

model Review {
  id             String            @id @default(uuid())
  versionId      String
  reviewerId     String
  inviteStatus   InviteStatus      @default(invited)
  dueAt          DateTime
  score          Int?
  comments       String?
  privateNote    String?
  recommendation Recommendation?
  completedAt    DateTime?
  version        SubmissionVersion @relation(fields: [versionId], references: [id], onDelete: Cascade)
  reviewer       User              @relation(fields: [reviewerId], references: [id])

  @@unique([versionId, reviewerId])
}

model Article {
  id            String                   @id @default(uuid())
  submissionId  String?                  @unique
  issueId       String
  fileId        String
  title         String
  abstract      String
  keywords      String[]
  doiSample     String                   @unique
  openAccess    Boolean                  @default(true)
  publishedAt   DateTime
  citationCount Int                      @default(0)
  viewCount     Int                      @default(0)
  downloadCount Int                      @default(0)
  fullText      String?
  searchVector  Unsupported("tsvector")?
  submission    Submission?              @relation(fields: [submissionId], references: [id])
  issue         Issue                    @relation(fields: [issueId], references: [id])
  file          StoredFile               @relation(fields: [fileId], references: [id])
  authors       Authorship[]
  subjects      Subject[]
  references    Reference[]              @relation("source")
  citedBy       Reference[]              @relation("cited")
  listItems     ListItem[]
  events        Event[]

  @@index([searchVector], type: Gin)
  @@index([publishedAt])
}

model Authorship {
  id           String      @id @default(uuid())
  submissionId String?
  articleId    String?
  userId       String?
  name         String
  affiliation  String?
  position     Int
  submission   Submission? @relation(fields: [submissionId], references: [id], onDelete: Cascade)
  article      Article?    @relation(fields: [articleId], references: [id])
  user         User?       @relation(fields: [userId], references: [id])
}

model Reference {
  id             String   @id @default(uuid())
  articleId      String
  rawText        String
  citedArticleId String?
  position       Int
  article        Article  @relation("source", fields: [articleId], references: [id], onDelete: Cascade)
  citedArticle   Article? @relation("cited", fields: [citedArticleId], references: [id])

  @@map("article_references")
}

model ReadingList {
  id      String     @id @default(uuid())
  ownerId String
  name    String
  owner   User       @relation(fields: [ownerId], references: [id], onDelete: Cascade)
  items   ListItem[]
}

model ListItem {
  listId    String
  articleId String
  addedAt   DateTime    @default(now())
  list      ReadingList @relation(fields: [listId], references: [id], onDelete: Cascade)
  article   Article     @relation(fields: [articleId], references: [id], onDelete: Cascade)

  @@id([listId, articleId])
}

model SavedSearch {
  id     String @id @default(uuid())
  userId String
  name   String
  query  Json
  user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model Follow {
  followerId String
  authorId   String
  follower   User   @relation("follower", fields: [followerId], references: [id], onDelete: Cascade)
  author     User   @relation("followed", fields: [authorId], references: [id], onDelete: Cascade)

  @@id([followerId, authorId])
}

model Notification {
  id        String    @id @default(uuid())
  userId    String
  type      String
  message   String
  link      String?
  readAt    DateTime?
  createdAt DateTime  @default(now())
  user      User      @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model Event {
  id        String    @id @default(uuid())
  type      EventType
  articleId String
  createdAt DateTime  @default(now())
  article   Article   @relation(fields: [articleId], references: [id], onDelete: Cascade)
}

model AuditLog {
  id        String   @id @default(uuid())
  actorId   String?
  action    String
  entity    String
  entityId  String
  details   Json?
  createdAt DateTime @default(now())
  actor     User?    @relation(fields: [actorId], references: [id])
}
```
`UserRole` allows duplicate rows when `venueId` is null (PostgreSQL treats nulls as distinct). Check for an existing row in the service before inserting.

## 3. Authentication
- The web app proxies `/api/v1/:path*` to the API with a Next.js rewrite, so the browser sees one origin.
- Access token: JWT, 15 minutes, held in memory, sent as `Authorization: Bearer`.
- Refresh token: random, 7 days, stored hashed, `httpOnly`, `SameSite=Strict`, `Secure` in production, path `/api/v1/auth`. Rotated on every refresh. Reuse of a used token revokes all of that user's refresh tokens.
- Refresh and logout require the header `X-Requested-With: scholarhub`.
- Passwords: Argon2id, minimum 8 characters. Reset token: single use, 1 hour. Forgot-password always returns the same response.
- Server components fetch public data only. Signed-in data is fetched in client components.
- Rate limits (`@nestjs/throttler`): login and password reset 5/min, download 30/min, search 60/min per IP. Configure trusted proxy so the limit uses the real client IP.

## 4. API (`/api/v1`)
Errors: `{ "code": "ARTICLE_NOT_FOUND", "message": "...", "details": {} }`. Lists: `{ "items": [], "page": 1, "pageSize": 20, "total": 0 }`. Swagger UI at `/api/docs`.

| Phase | Route | Notes |
| --- | --- | --- |
| 1 | `GET /health` | API and database status |
| 1 | `POST /auth/register`, `/login`, `/refresh`, `/logout`, `/forgot-password`, `/reset-password` | Under `/auth` |
| 1 | `GET, PATCH /me` | Profile and roles |
| 1 | `GET /search?q&yearFrom&yearTo&type&venue&subject&openAccess&sort&page` | `sort`: relevance, newest, oldest, cited. Returns facet counts |
| 1 | `GET /articles/:id` | Metadata, authors, references, access flag. Counts a view |
| 1 | `GET /articles/:id/pdf` | Checks access, counts a download, returns `{ url, expiresAt }` |
| 1 | `GET /files/download?token=` | 60-second signed token; supports range requests |
| 1 | `GET /articles/:id/citation?format=` | `bibtex`, `ris`, `text` |
| 1 | `GET /citations?ids=&format=` | Bulk export, maximum 20 |
| 1 | `GET /venues`, `/venues/:slug`, `/issues/:id`, `/subjects` | Browse |
| 1 | `GET /home` | Recent and most-downloaded articles, subjects |
| 1 | `GET, POST, PATCH /admin/users`, `/admin/venues`, `/admin/subjects`; `GET /admin/stats` | Admin only |
| 2 | `GET, POST /submissions`; `GET, PATCH /submissions/:id` | Edit only in draft or revision_requested |
| 2 | `POST /submissions/:id/files` | Multipart; creates or replaces the open version |
| 2 | `POST /submissions/:id/submit`, `/resubmit`, `/withdraw` | Author |
| 2 | `GET /submissions/:id/versions/:n/pdf` | Author, venue editor, accepted reviewer, admin |
| 2 | `GET /editor/submissions` | Editor's venues only |
| 2 | `POST /submissions/:id/screen` | `{ action: "start_review" or "reject", note }` |
| 2 | `POST /submissions/:id/invitations` | `{ reviewerEmail, dueAt }`; existing user only |
| 2 | `POST /submissions/:id/resume` | Revised version goes back to under_review |
| 2 | `POST /submissions/:id/decision` | `{ decision: "accept", "revise" or "reject", note }` |
| 2 | `POST /submissions/:id/publish` | `{ issueId, openAccess }` |
| 2 | `POST /issues` | Editor |
| 2 | `GET /reviews`; `GET, PATCH /reviews/:id` | Assigned reviewer |
| 2 | `POST /search/advanced` | `{ rows: [{ field, term, operator }] }` |
| 2 | `GET /authors/:id` | Profile, publications, co-authors, metrics |
| 2 | `/me/lists`, `/me/lists/:id/items`, `/me/searches`, `/me/follows`, `/me/notifications` | Library |
| 2 | `DELETE /me` | Anonymise account, revoke tokens |

## 5. Search
- `searchVector` weights: title A; keywords and author names B; abstract C; full text D.
- One function, `refreshSearchVector(articleId)`, updates it with parameterised raw SQL. Call it from the seed, publishing and text extraction.
- Query with `websearch_to_tsquery('english', q)`; rank with `ts_rank`.
- Empty `q` lists everything; relevance then falls back to newest.
- Page size 20. Facet counts respect the query and the other filters.

## 6. Submission status rules
| From | Action (actor) | To |
| --- | --- | --- |
| draft | submit (author); needs title, abstract, authors, subject, PDF | submitted |
| submitted | start_review (editor) | under_review |
| submitted | reject (editor) | rejected |
| under_review | revise (editor) | revision_requested |
| under_review | accept (editor) | accepted |
| under_review | reject (editor) | rejected |
| revision_requested | resubmit (author), then resume (editor) | under_review |
| accepted | publish (editor) | published |
| any of draft, submitted, under_review, revision_requested, accepted | withdraw (author) | withdrawn |

- `resubmit` stamps the new version's `submittedAt`; status stays revision_requested until `resume`.
- Accept or revise needs at least one completed review of the current version.
- Editors cannot decide on their own submissions or review them. Authors cannot review their own work.
- All transitions go through one service method, run in a transaction, and write `AuditLog`. Anything else returns 409.
- Review is single-blind: reviewers see authors; authors never see reviewer identity or `privateNote`.
- Score is 1 to 5.

## 7. Files
- PDF only, checked by file signature (`%PDF-`) as well as MIME type; maximum 20 MB.
- Store under `STORAGE_DIR` with random keys, outside any public web folder.

## 8. Pages
| Phase | Route | Contents |
| --- | --- | --- |
| 1 | `/` | Search bar, subjects, recent and most-downloaded |
| 1 | `/search` | Filters (drawer on phones), sort, cards, access badge, bulk citation export; state in URL |
| 1 | `/articles/[id]` | Server-rendered; metadata, `citation_*` meta tags, PDF viewer, Cite dialog, references |
| 1 | `/venues`, `/venues/[slug]`, `/issues/[id]` | Browse |
| 1 | `/login`, `/register`, `/reset` | Account forms |
| 1 | `/admin` | Users, roles, venues, subjects, statistics |
| 2 | `/dashboard/submissions` | List, 4-step wizard that saves drafts, status timeline |
| 2 | `/dashboard/reviews` | Invitations, deadlines, review form |
| 2 | `/dashboard/editor` | Queue, invitations, decision, issue builder, publish |
| 2 | `/search/advanced` | Boolean field rows |
| 2 | `/library` | Lists, saved searches, follows, notifications |
| 2 | `/authors/[id]` | Profile and metrics |

## 9. Environment
`apps/api/.env`
```
DATABASE_URL=postgresql://scholar:scholar@localhost:5432/scholarhub
JWT_ACCESS_SECRET=change-me
FILE_TOKEN_SECRET=change-me-too
STORAGE_DIR=./storage
WEB_URL=http://localhost:3000
SMTP_HOST=localhost
SMTP_PORT=1025
SEED_PASSWORD=ChangeMe123!
REDIS_URL=redis://localhost:6379
PORT=4000
```
`apps/web/.env.local`
```
API_INTERNAL_URL=http://localhost:4000
```

## 10. Targets
Search API under 800 ms and article page load under 2.5 s (95th percentile) with 500 articles and 50 concurrent users.
