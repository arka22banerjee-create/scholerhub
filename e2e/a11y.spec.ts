import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

async function expectNoSeriousA11yViolations(
  page: import('@playwright/test').Page,
  label: string,
) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();

  const seriousOrCritical = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(
    seriousOrCritical,
    `Accessibility violations on ${label}: ${JSON.stringify(seriousOrCritical, null, 2)}`,
  ).toEqual([]);
}

test('public and authenticated pages have no serious or critical WCAG 2.1 AA issues', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Discover peer-reviewed research/i })).toBeVisible();
  await expectNoSeriousA11yViolations(page, '/');

  await page.goto('/search?q=Adaptive');
  await expect(page.getByText(/\d+ results?/)).toBeVisible();
  await expectNoSeriousA11yViolations(page, '/search');

  const firstArticleHref = await page.locator('article h2 a').first().getAttribute('href');
  expect(firstArticleHref).toBeTruthy();

  await page.goto(firstArticleHref!);
  await expect(page.getByRole('heading', { name: 'Abstract' })).toBeVisible();
  await expectNoSeriousA11yViolations(page, '/articles/[id]');

  await page.goto('/search/advanced');
  await expectNoSeriousA11yViolations(page, '/search/advanced');

  await page.goto('/venues');
  await expectNoSeriousA11yViolations(page, '/venues');

  await page.goto('/login');
  await expectNoSeriousA11yViolations(page, '/login');

  await page.goto('/register');
  await expectNoSeriousA11yViolations(page, '/register');

  await page.goto('/reset');
  await expectNoSeriousA11yViolations(page, '/reset');

  // Sign in as admin to check protected dashboards (/library, /account, /admin)
  await page.goto('/login');
  await page.getByLabel('Email').fill('admin@scholarhub.test');
  await page.getByLabel('Password').fill('ChangeMe123!');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL('/');

  await page.goto('/library');
  await expect(page.getByRole('heading', { name: 'My Library' })).toBeVisible();
  await expectNoSeriousA11yViolations(page, '/library');

  await page.goto('/account');
  await expect(page.getByRole('heading', { name: 'Account profile' })).toBeVisible();
  await expectNoSeriousA11yViolations(page, '/account');

  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Administration' })).toBeVisible();
  await expectNoSeriousA11yViolations(page, '/admin');
});
