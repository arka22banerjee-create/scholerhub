import { rmSync } from 'node:fs';
import path from 'node:path';
import { type Page, expect, test } from '@playwright/test';
import { Client } from 'pg';

const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://scholar:scholar@localhost:5432/scholarhub';

const uniqueTerm = `novaspectral${Date.now()}`;
const title = `Playwright ${uniqueTerm} Publishing Journey`;

test.afterAll(async () => {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    const subs = await client.query<{ id: string }>(
      'SELECT id FROM "Submission" WHERE title = $1',
      [title],
    );
    const subIds = subs.rows.map((r) => r.id);
    if (subIds.length > 0) {
      const files = await client.query<{ storageKey: string }>(
        `SELECT sf."storageKey"
         FROM "StoredFile" sf
         JOIN "SubmissionVersion" sv ON sv."fileId" = sf.id
         WHERE sv."submissionId" = ANY($1)`,
        [subIds],
      );
      await client.query('DELETE FROM "Article" WHERE "submissionId" = ANY($1)', [subIds]);
      await client.query('DELETE FROM "Submission" WHERE id = ANY($1)', [subIds]);
      for (const row of files.rows) {
        rmSync(path.resolve(process.cwd(), 'apps/api/storage', row.storageKey), { force: true });
      }
    }
    await client.query('DELETE FROM "Issue" WHERE volume = 99 AND number = 1 AND year = 2026');
  } finally {
    await client.end();
  }
});

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('ChangeMe123!');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL('/');
}

test('full publishing journey with revision round: author -> editor -> reviewer -> author -> editor -> guest search', async ({
  browser,
}) => {
  const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

  const authorCtx = await browser.newContext({
    extraHTTPHeaders: { 'X-Forwarded-For': '198.51.100.241' },
  });
  const editorCtx = await browser.newContext({
    extraHTTPHeaders: { 'X-Forwarded-For': '198.51.100.242' },
  });
  const reviewerCtx = await browser.newContext({
    extraHTTPHeaders: { 'X-Forwarded-For': '198.51.100.243' },
  });
  const guestCtx = await browser.newContext();

  const authorPage = await authorCtx.newPage();
  const editorPage = await editorCtx.newPage();
  const reviewerPage = await reviewerCtx.newPage();
  const guestPage = await guestCtx.newPage();

  try {
    // 1. Author creates draft, fills wizard, uploads v1 PDF, submits
    await signIn(authorPage, 'author@scholarhub.test');
    await authorPage.getByRole('link', { name: 'Submissions' }).click();
    await expect(authorPage).toHaveURL('/dashboard/submissions');

    await authorPage.getByRole('button', { name: 'New submission' }).click();
    await authorPage.getByLabel('Manuscript title').fill(title);
    await authorPage
      .getByLabel('Abstract')
      .fill('End-to-end Playwright publishing journey abstract.');
    await authorPage.getByLabel(/Keywords/).fill(`${uniqueTerm}, peer-review`);
    await authorPage.locator('input[type="checkbox"]').first().check();
    await authorPage.getByRole('button', { name: 'Save draft & continue' }).click();
    await expect(authorPage.getByText('Draft metadata saved.')).toBeVisible();

    await authorPage.getByRole('button', { name: 'Save authors & continue' }).click();
    await expect(authorPage.getByText('Authors saved to draft.')).toBeVisible();

    await authorPage.locator('#sub-pdf').setInputFiles({
      name: 'manuscript-v1.pdf',
      mimeType: 'application/pdf',
      buffer: validPdf,
    });
    await authorPage.getByRole('button', { name: 'Upload PDF & continue' }).click();
    await expect(authorPage.getByText('PDF uploaded to draft.')).toBeVisible();

    await authorPage.getByRole('button', { name: 'Submit manuscript' }).click();
    await expect(authorPage.getByText(/Submission submit succeeded/)).toBeVisible();

    // 2. Editor screens and invites reviewer
    await signIn(editorPage, 'editor@scholarhub.test');
    await editorPage.getByRole('link', { name: 'Editor', exact: true }).click();
    await expect(editorPage).toHaveURL('/dashboard/editor');

    await editorPage.getByRole('button', { name: new RegExp(title) }).click();
    await editorPage.getByRole('button', { name: 'Send to peer review' }).click();
    await expect(editorPage.getByText('Screening action saved.')).toBeVisible();

    await editorPage.getByRole('button', { name: 'Invite reviewer' }).click();
    await expect(editorPage.getByText('Reviewer invited.')).toBeVisible();

    // 3. Reviewer accepts & requests minor revision
    await signIn(reviewerPage, 'reviewer@scholarhub.test');
    await reviewerPage.getByRole('link', { name: 'Reviews' }).click();
    await expect(reviewerPage).toHaveURL('/dashboard/reviews');

    await reviewerPage.getByRole('button', { name: new RegExp(title) }).click();
    await reviewerPage.getByRole('button', { name: 'Accept invitation' }).click();
    await expect(reviewerPage.getByText('Invitation accepted.')).toBeVisible();

    await reviewerPage.getByLabel('Recommendation').selectOption('minor_revision');
    await reviewerPage.getByLabel('Comments for authors').fill('Add ablation table.');
    await reviewerPage.getByRole('button', { name: 'Submit review' }).click();
    await expect(reviewerPage.getByText('Review submitted.')).toBeVisible();

    // 4. Editor requests revision
    await editorPage.reload();
    await editorPage.getByRole('button', { name: new RegExp(title) }).click();
    await editorPage.getByRole('button', { name: 'Request revision' }).click();
    await expect(editorPage.getByText('Decision recorded: revise.')).toBeVisible();

    // 5. Author uploads v2 & resubmits
    await authorPage.reload();
    await authorPage.getByRole('button', { name: new RegExp(title) }).click();
    await authorPage.getByRole('button', { name: '3. PDF Upload' }).click();
    await authorPage.locator('#sub-pdf').setInputFiles({
      name: 'manuscript-v2.pdf',
      mimeType: 'application/pdf',
      buffer: validPdf,
    });
    await authorPage.getByLabel('Response to reviewers').fill('Added ablation table.');
    await authorPage.getByRole('button', { name: 'Upload PDF & continue' }).click();
    await expect(authorPage.getByText('PDF uploaded to draft.')).toBeVisible();
    await authorPage.getByRole('button', { name: 'Resubmit revised version' }).click();
    await expect(authorPage.getByText(/Submission resubmit succeeded/)).toBeVisible();

    // 6. Editor resumes review & invites reviewer for v2
    await editorPage.reload();
    await editorPage.getByRole('button', { name: new RegExp(title) }).click();
    await editorPage.getByRole('button', { name: 'Resume review' }).click();
    await expect(editorPage.getByText('Review resumed.')).toBeVisible();
    await editorPage.getByRole('button', { name: 'Invite reviewer' }).click();
    await expect(editorPage.getByText('Reviewer invited.')).toBeVisible();

    // 7. Reviewer accepts & recommends accept on v2
    await reviewerPage.reload();
    await reviewerPage.getByRole('button', { name: new RegExp(`${title}.*v2`) }).click();
    await reviewerPage.getByRole('button', { name: 'Accept invitation' }).click();
    await expect(reviewerPage.getByText('Invitation accepted.')).toBeVisible();
    await reviewerPage.getByLabel('Recommendation').selectOption('accept');
    await reviewerPage.getByLabel('Comments for authors').fill('Ready for publication.');
    await reviewerPage.getByRole('button', { name: 'Submit review' }).click();
    await expect(reviewerPage.getByText('Review submitted.')).toBeVisible();

    // 8. Editor accepts, creates issue, publishes
    await editorPage.reload();
    await editorPage.getByRole('button', { name: new RegExp(title) }).click();
    await editorPage.getByRole('button', { name: 'Accept' }).click();
    await expect(editorPage.getByText('Decision recorded: accept.')).toBeVisible();

    await editorPage.getByRole('button', { name: 'Create issue' }).click();
    await expect(editorPage.getByText('Issue created.')).toBeVisible();
    await editorPage.getByRole('button', { name: 'Publish article' }).click();
    await expect(editorPage.getByText(/Published article \(10\.5555\/scholarhub\.2026\./)).toBeVisible();

    // 9. Guest finds published article in search
    await guestPage.goto(`/search?q=${encodeURIComponent(uniqueTerm)}`);
    await expect(guestPage.getByRole('link', { name: title })).toBeVisible();
  } finally {
    await Promise.all([
      authorCtx.close(),
      editorCtx.close(),
      reviewerCtx.close(),
      guestCtx.close(),
    ]);
  }
});
