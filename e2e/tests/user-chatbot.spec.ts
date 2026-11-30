import { test, expect } from './fixtures';
import { ANONYMOUS, USER_URL, blockExternalMedia, dismissSplashBanner } from './helpers';
import { atEachViewport, expectNoHorizontalScroll } from './user-support';

// CinemaUser support chatbot (`shared/chatbot`): a rule-based FAQ bot (no LLM): 7 keyword topics, 5 quick-reply chips,
// a fallback that re-prompts with topics. Rules proved: the panel opens with a greeting, a chip and a typed keyword each
// get a topic answer that differs from the fallback, an unknown question gets the graceful fallback (never a blank or
// an error), the send button is disabled for blank input, the panel closes.
// Data: none. Leaves nothing behind.
test.use({ baseURL: USER_URL, storageState: ANONYMOUS });

test.beforeEach(async ({ page }) => {
  await blockExternalMedia(page);
  await page.goto('/');
  await dismissSplashBanner(page);
});

async function openChat(page: import('@playwright/test').Page): Promise<void> {
  await page.locator('.cb-fab').click();
  await expect(page.locator('.cb-panel')).toBeVisible();
}

const botBubbles = (page: import('@playwright/test').Page) => page.locator('.cb-msg:not(.cb-msg--user) .cb-bubble');

test.describe('CinemaUser: support chatbot', () => {
  test('opens with a greeting and five quick replies, and closes again', async ({ page }) => {
    await expect(page.locator('.cb-panel')).toHaveCount(0);
    await openChat(page);
    await expect(botBubbles(page)).toHaveCount(1);
    await expect(botBubbles(page).first()).toHaveText(/\S/);
    await expect(page.locator('.cb-chip')).toHaveCount(5);
    await page.locator('.cb-close').click();
    await expect(page.locator('.cb-panel')).toHaveCount(0);
  });

  test('a quick-reply chip answers with its topic', async ({ page }) => {
    await openChat(page);
    const greeting = (await botBubbles(page).first().textContent())!.trim();
    await page.locator('.cb-chip').first().click();
    await expect(page.locator('.cb-msg--user')).toHaveCount(1);
    await expect(botBubbles(page)).toHaveCount(2);
    const answer = (await botBubbles(page).nth(1).textContent())!.trim();
    expect(answer).toMatch(/\S/);
    expect(answer, 'a topic answer, not the greeting').not.toBe(greeting);
  });

  test('a typed keyword is matched and the input is cleared', async ({ page }) => {
    await openChat(page);
    const input = page.locator('.cb-input input');
    await input.fill('thanh toán bằng vnpay');
    await page.locator('.cb-input button[type="submit"]').click();
    await expect(input).toHaveValue('');
    await expect(page.locator('.cb-msg--user .cb-bubble').last()).toHaveText('thanh toán bằng vnpay');
    await expect(botBubbles(page)).toHaveCount(2);
    const payment = (await botBubbles(page).nth(1).textContent())!.trim();

    // Why: keyword matching is first-match-wins; a different topic must give a different answer.
    await input.fill('combo bắp nước');
    await input.press('Enter');
    await expect(botBubbles(page)).toHaveCount(3);
    expect((await botBubbles(page).nth(2).textContent())!.trim()).not.toBe(payment);
  });

  test('an unknown question gets the graceful fallback, and it differs from topic answers', async ({ page }) => {
    await openChat(page);
    const input = page.locator('.cb-input input');
    await input.fill('qwertyuiop asdfghjkl');
    await input.press('Enter');
    await expect(botBubbles(page)).toHaveCount(2);
    const fallback = (await botBubbles(page).nth(1).textContent())!.trim();
    expect(fallback).toMatch(/\S/);
    await page.locator('.cb-chip').first().click();
    await expect(botBubbles(page)).toHaveCount(3);
    expect((await botBubbles(page).nth(2).textContent())!.trim()).not.toBe(fallback);
  });

  test('send is disabled for blank or whitespace input and nothing is posted', async ({ page }) => {
    await openChat(page);
    const input = page.locator('.cb-input input');
    const send = page.locator('.cb-input button[type="submit"]');
    await expect(send).toBeDisabled();
    await input.fill('   ');
    await expect(send).toBeDisabled();
    await input.press('Enter');
    await expect(page.locator('.cb-msg--user')).toHaveCount(0);
  });

  test('the conversation survives close and reopen within the page', async ({ page }) => {
    await openChat(page);
    await page.locator('.cb-chip').first().click();
    await expect(botBubbles(page)).toHaveCount(2);
    await page.locator('.cb-fab').click();
    await expect(page.locator('.cb-panel')).toHaveCount(0);
    await page.locator('.cb-fab').click();
    await expect(botBubbles(page)).toHaveCount(2);
  });

  test('responsive: the panel fits 360/768/1024, no page scroll, the FAB is a 44px target', async ({ page }) => {
    await atEachViewport(page, async (vp) => {
      await page.reload();
      await dismissSplashBanner(page);
      await openChat(page);
      await expectNoHorizontalScroll(page, `chatbot at ${vp.width}`);
      const box = await page.locator('.cb-panel').boundingBox();
      expect(box!.x, `panel left edge at ${vp.width}`).toBeGreaterThanOrEqual(-1);
      expect(box!.x + box!.width, `panel right edge at ${vp.width}`).toBeLessThanOrEqual(vp.width + 1);
      if (vp.width <= 768) {
        const fab = await page.locator('.cb-fab').boundingBox();
        expect(fab!.width).toBeGreaterThanOrEqual(43.5);
        expect(fab!.height).toBeGreaterThanOrEqual(43.5);
      }
    });
  });
});
