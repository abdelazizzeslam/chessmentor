import { expect, test, type Page } from '@playwright/test';

async function tapMoveWhite(page: Page, from: string, to: string) {
  const board = page.locator('[data-testid="chessboard"] cg-board');
  await expect(board).toBeVisible();
  const box = await board.boundingBox();
  if (!box) throw new Error('Chessboard bounding box missing');

  const movePt = (sq: string) => {
    const col = sq.charCodeAt(0) - 'a'.charCodeAt(0);
    const row = 7 - (Number.parseInt(sq[1]!, 10) - 1);
    return {
      x: box.x + (col + 0.5) * (box.width / 8),
      y: box.y + (row + 0.5) * (box.height / 8),
    };
  };

  const s = movePt(from);
  const d = movePt(to);
  await page.mouse.click(s.x, s.y);
  await page.mouse.click(d.x, d.y);
}

test.describe('ChessMentor M1 — Production PWA Offline, Restart & Cache Eviction', () => {
  test('prepares full Stockfish offline, plays in true offline mode, and detects cache eviction on restart', async ({
    page,
    context,
  }, testInfo) => {
    test.skip(testInfo.project.name.includes('mobile'), 'Run once on desktop project to avoid duplicate 95MB cache churn');

    await page.goto('/');

    // 1. Wait for Service Worker registration & activation
    const swReady = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return false;
      const reg = await navigator.serviceWorker.ready;
      return Boolean(reg.active);
    });
    expect(swReady).toBe(true);

    // Reload once so SW controls the client and Workbox precache is populated
    await page.reload();

    // 2. Navigate to Settings and prepare full offline engine
    await page.getByTestId('nav-desktop-settings').click();
    await page.getByTestId('prepare-offline-btn').click();

    await expect(page.getByTestId('offline-status-pill')).toHaveText(/جاهز للعمل بدون إنترنت|Offline Ready/, {
      timeout: 60_000,
    });
    await expect(page.getByTestId('offline-readiness-badge')).toHaveText(
      /جاهز للعمل بدون إنترنت|Offline Ready/,
    );

    // 3. Switch to TRUE OFFLINE (Airplane Mode) and reload page (browser restart simulation)
    await context.setOffline(true);
    await page.reload();

    // Startup audit must re-verify Cache Storage and confirm Offline Ready
    await expect(page.getByTestId('offline-readiness-badge')).toHaveText(
      /جاهز للعمل بدون إنترنت|Offline Ready/,
      { timeout: 20_000 },
    );
    await expect(page.getByTestId('engine-status-badge')).toContainText('Stockfish 19', {
      timeout: 30_000,
    });

    // 4. Play a real match completely offline using cached Stockfish 19 WASM
    await page.getByTestId('nav-desktop-play').click();
    await page.getByTestId('level-btn-2').click();
    await page.getByTestId('start-match-btn').click();

    await tapMoveWhite(page, 'e2', 'e4');
    await expect(async () => {
      const moveButtons = await page.locator('.grid.grid-cols-\\[2\\.2rem_1fr_1fr\\] button').count();
      expect(moveButtons).toBeGreaterThanOrEqual(2);
    }).toPass({ timeout: 25_000 });

    // 5. Simulate OS/Browser Cache Eviction -> reload offline -> must detect missing engine!
    await page.evaluate(async () => {
      await caches.delete('chessmentor-engine-v1');
    });
    await page.reload();

    await expect(page.getByTestId('offline-readiness-badge')).toHaveText(
      /التشغيل أوفلاين غير مكتمل|Offline Setup Incomplete/,
      { timeout: 15_000 },
    );

    await page.getByTestId('nav-desktop-settings').click();
    await expect(page.getByTestId('offline-missing-files')).toContainText('stockfish-19');

    // 6. Restore network and verify clean recovery
    await context.setOffline(false);
    await page.getByTestId('prepare-offline-btn').click();
    await expect(page.getByTestId('offline-status-pill')).toHaveText(/جاهز للعمل بدون إنترنت|Offline Ready/, {
      timeout: 60_000,
    });
  });
});
