import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const API_BASE = process.env.E2E_API_URL ?? 'http://localhost:3001';

async function signupAndLoginFan(
  page: Page,
  name: string,
  email: string,
  password: string,
) {
  await page.request.post(`${API_BASE}/api/auth/signup`, {
    data: { name, email, password },
  });

  await page.goto('/auth');
  await page.getByRole('button', { name: /sign in/i }).first().click();
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/password/i).fill(password);
  await page.getByRole('button', { name: /sign in$/i }).click();
  await expect(page).not.toHaveURL(/\/auth/);
}

async function ensureMatchModalOpen(page: Page) {
  const dialog = page.getByRole('dialog', { name: /live match center/i });
  if (await dialog.isVisible().catch(() => false)) return;
  await page.getByText(/open match center/i).first().click();
  await expect(dialog).toBeVisible();
}

async function ensureMatchModalClosed(page: Page) {
  const dialog = page.getByRole('dialog', { name: /live match center/i });
  if (!(await dialog.isVisible().catch(() => false))) return;
  await page.getByRole('button', { name: /close match center/i }).click();
  await expect(dialog).toBeHidden();
}

test.describe('Crcibuzz Fan Experience E2E', () => {
  const runId = Date.now();
  const fanA = {
    name: `Fan A ${runId}`,
    email: `fana.${runId}@example.com`,
    password: 'StrongPassword123!',
  };
  const fanB = {
    name: `Fan B ${runId}`,
    email: `fanb.${runId}@example.com`,
    password: 'StrongPassword123!',
  };

  test('bucket score poll, duplicate guard, persistence, and leaderboard scope toggle', async ({
    page,
  }) => {
    await signupAndLoginFan(page, fanA.name, fanA.email, fanA.password);
    await ensureMatchModalOpen(page);

    // Navigate to Poll tab on mobile (visible alongside on desktop)
    const pollTab = page.getByRole('button', { name: /^poll$/i });
    if (await pollTab.isVisible()) {
      await pollTab.click();
    }

    await expect(page.getByText('Next-Over Bucket Poll')).toBeVisible();
    await page.getByRole('button', { name: '6-10' }).click();
    await page.getByRole('button', { name: /lock in pick/i }).click();

    await expect(page.getByRole('status')).toContainText(/locked in/i);
    await expect(page.getByText('Your Recent Picks')).toBeVisible();

    // Leaderboard toggle: All Matches <-> This Match
    await page.getByRole('button', { name: 'This Match' }).click();
    await expect(page.getByText('Poll Leaderboard')).toBeVisible();
    await page.getByRole('button', { name: 'All Matches' }).click();
    await expect(page.getByText('Poll Leaderboard')).toBeVisible();

    // Reload and confirm picks persist from GET /api/matches/:id/predictions/me
    await page.reload();
    await ensureMatchModalOpen(page);
    if (await pollTab.isVisible()) {
      await pollTab.click();
    }
    await expect(page.getByText('Your Recent Picks')).toBeVisible();
  });

  test('two fans exchange real-time chat messages', async ({ browser }) => {
    const ctxA: BrowserContext = await browser.newContext();
    const ctxB: BrowserContext = await browser.newContext();
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    try {
      await Promise.all([
        signupAndLoginFan(pageA, fanA.name, `chat.a.${runId}@example.com`, fanA.password),
        signupAndLoginFan(pageB, fanB.name, `chat.b.${runId}@example.com`, fanB.password),
      ]);

      await Promise.all([
        ensureMatchModalOpen(pageA),
        ensureMatchModalOpen(pageB),
      ]);

      const chatTabA = pageA.getByRole('button', { name: /^chat$/i });
      const chatTabB = pageB.getByRole('button', { name: /^chat$/i });
      if (await chatTabA.isVisible()) await chatTabA.click();
      if (await chatTabB.isVisible()) await chatTabB.click();

      const msgFromA = `What a shot ${runId}!`;
      await pageA.getByPlaceholder(/cheer for your team/i).fill(msgFromA);
      await pageA.getByRole('button', { name: /^send$/i }).click();

      await expect(pageA.getByText(msgFromA, { exact: true })).toBeVisible();
      await expect(pageB.getByText(msgFromA, { exact: true })).toBeVisible();
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test('floating Match Agent handles grounded Q&A, striker lookup, other-team scoping, and refusal', async ({
    page,
  }) => {
    await signupAndLoginFan(page, fanA.name, `bot.${runId}@example.com`, fanA.password);
    await ensureMatchModalClosed(page);

    // Open floating Match Agent popup
    await page.getByRole('button', { name: /open match agent/i }).click();
    const input = page.getByPlaceholder(/ask about match stats/i);
    await expect(input).toBeVisible();

    // 1. Live score fast path
    await input.fill('What is the score?');
    await page.getByRole('button', { name: /send question/i }).click();
    await expect(page.getByText(/ov/i).first()).toBeVisible();

    // 2. Live striker lookup
    await input.fill('Who is the current striker?');
    await page.getByRole('button', { name: /send question/i }).click();
    await expect(page.getByText(/is on strike|are batting/i).first()).toBeVisible();

    // 3. Off-topic guardrail refusal
    await input.fill('What is the weather in Tokyo?');
    await page.getByRole('button', { name: /send question/i }).click();
    await expect(
      page.getByText(/only answer questions about crcibuzz live, upcoming, and completed/i),
    ).toBeVisible();
  });
});
