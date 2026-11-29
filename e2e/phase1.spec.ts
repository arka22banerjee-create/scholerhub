import { expect, test } from '@playwright/test';
import { Client } from 'pg';

const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://scholar:scholar@localhost:5432/scholarhub';

const createdEmails: string[] = [];
const createdVenueSlugs: string[] = [];

test.afterAll(async () => {
  if (createdEmails.length === 0 && createdVenueSlugs.length === 0) return;
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    if (createdEmails.length > 0) {
      await client.query('DELETE FROM "User" WHERE email = ANY($1)', [createdEmails]);
    }
    if (createdVenueSlugs.length > 0) {
      await client.query('DELETE FROM "Venue" WHERE slug = ANY($1)', [createdVenueSlugs]);
    }
  } finally {
    await client.end();
  }
});

test('guest searches, filters, opens article, views PDF in production build, and copies citation', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);

  // Verify 360px mobile layout has no horizontal overflow and keyboard focus works
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Discover peer-reviewed research/i })).toBeVisible();

  const overflowPx = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflowPx).toBeLessThanOrEqual(1);

  // Search from home form via keyboard Enter
  const searchInput = page.locator('#home-search-q');
  await searchInput.focus();
  await searchInput.fill('Adaptive');
  await searchInput.press('Enter');

  await expect(page).toHaveURL(/\/search\?q=Adaptive/);
  await expect(page.getByText(/\d+ results?/)).toBeVisible();

  // Open mobile filters drawer at 360px and filter by Open Access
  await page.getByRole('button', { name: 'Filters' }).click();
  const dialog = page.getByRole('dialog', { name: 'Search filters' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: /Open Access/i }).click();
  await expect(page).toHaveURL(/openAccess=true/);

  // Desktop viewport for article reading
  await page.setViewportSize({ width: 1280, height: 800 });
  const firstArticleLink = page.locator('article h2 a').first();
  await expect(firstArticleLink).toBeVisible();
  await firstArticleLink.click();

  await expect(page).toHaveURL(/\/articles\/[0-9a-f-]+/);
  await expect(page.getByRole('heading', { name: 'Abstract' })).toBeVisible();
  await expect(page.locator('article').getByText(/Sample DOI:/)).toBeVisible();

  // View PDF using react-pdf in production build
  await page.getByRole('button', { name: 'View PDF' }).click();
  await expect(page.getByText(/Page 1 of \d+/)).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.react-pdf__Page canvas')).toBeVisible({ timeout: 20_000 });

  // Open Cite dialog and copy BibTeX citation
  await page.getByRole('button', { name: 'Cite', exact: true }).click();
  const citeDialog = page.getByRole('dialog', { name: 'Cite this article' });
  await expect(citeDialog).toBeVisible();
  await expect(citeDialog.locator('pre')).toContainText('@');
  await citeDialog.getByRole('button', { name: 'Copy citation' }).click();
  await expect(citeDialog.getByRole('button', { name: 'Copied!' })).toBeVisible();

  const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboardText).toContain('@');
});

test('user registers, signs out, signs in, signs out; admin creates a venue', async ({
  page,
}) => {
  const uniqueEmail = `pw.user.${Date.now()}@scholarhub.test`;
  const password = 'Password123!';
  createdEmails.push(uniqueEmail);

  await page.goto('/register');
  await page.getByLabel('Full name').fill('Playwright Researcher');
  await page.getByLabel('Email').fill(uniqueEmail);
  await page.getByLabel('Affiliation (optional)').fill('Test Lab');
  await page.getByLabel(/Password/).fill(password);
  await page.getByRole('button', { name: 'Register' }).click();

  await expect(page).toHaveURL('/');
  await expect(page.getByRole('link', { name: 'Playwright Researcher' })).toBeVisible();

  // Sign out
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();

  // Sign in as newly registered user
  await page.goto('/login');
  await page.getByLabel('Email').fill(uniqueEmail);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL('/');
  await expect(page.getByRole('link', { name: 'Playwright Researcher' })).toBeVisible();

  // Sign out again
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();

  // Sign in as admin and create a venue
  await page.goto('/login');
  await page.getByLabel('Email').fill('admin@scholarhub.test');
  await page.getByLabel('Password').fill('ChangeMe123!');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.getByRole('link', { name: 'Admin', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Admin', exact: true }).click();
  await expect(page).toHaveURL('/admin');

  const venueSlug = `pw-venue-${Date.now()}`;
  const venueName = `Playwright Journal ${Date.now()}`;
  createdVenueSlugs.push(venueSlug);

  await page.getByRole('tab', { name: 'Venues' }).click();
  await page.getByLabel('Venue slug').fill(venueSlug);
  await page.getByLabel('Venue name').fill(venueName);
  await page.getByLabel('Venue description').fill('Created by Playwright E2E test.');
  await page.getByRole('button', { name: 'Create venue' }).click();
  await expect(page.getByText('Venue created.')).toBeVisible();

  await page.goto('/venues');
  await expect(page.getByRole('heading', { name: venueName })).toBeVisible();
});
