import { test, expect } from '@playwright/test';

test.describe('MBAUnlocked smoke tests', () => {
  test('landing page loads cleanly', async ({ page }) => {
    const res = await page.goto('/');
    expect(res?.status()).toBe(200);
    await expect(page).toHaveTitle(/MBAUnlocked/i);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test('/colleges shows college cards with approved-only counts', async ({ page }) => {
    const res = await page.goto('/colleges');
    expect(res?.status()).toBe(200);
    await expect(page.getByText('IIM Ahmedabad')).toBeVisible();
    // 2 APPROVED fixture rows seeded, 1 PENDING must not be counted
    await expect(page.getByText(/2\s+transcripts/i).first()).toBeVisible();
  });

  test('/colleges/iima/transcripts shows APPROVED transcripts and hides PENDING', async ({
    page,
  }) => {
    const res = await page.goto('/colleges/iima/transcripts');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { name: /IIM Ahmedabad/i })).toBeVisible();
    await expect(page.getByText(/Showing 2 of 2 transcripts/i)).toBeVisible();

    const expandButtons = page.getByRole('button', { name: /Show full transcript/i });
    await expect(expandButtons.first()).toBeVisible();
    await expandButtons.first().click();

    await expect(page.getByText(/E2E approved fixture transcript 1/i)).toBeVisible();
    await expect(page.getByText('E2E_PENDING_SECRET_MUST_NOT_APPEAR')).toHaveCount(0);
  });

  test('/ai-mock shows sample output and consent checkbox without submitting', async ({ page }) => {
    const res = await page.goto('/ai-mock');
    expect(res?.status()).toBe(200);
    await expect(page.getByText(/sample/i).first()).toBeVisible();
    const consent = page.locator('input[type="checkbox"][name="consent"]');
    await expect(consent).toBeVisible();
    await expect(consent).not.toBeChecked();
    await expect(page.locator('button[type="submit"]')).toBeDisabled();
  });
});
