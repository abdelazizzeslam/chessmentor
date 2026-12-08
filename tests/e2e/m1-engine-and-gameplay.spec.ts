import { expect, test, type Page } from '@playwright/test';

async function getSquareCenter(
  page: Page,
  square: string,
  orientation: 'white' | 'black' = 'white',
) {
  const board = page.locator('[data-testid="chessboard"] cg-board');
  await expect(board).toBeVisible();
  const box = await board.boundingBox();
  if (!box) throw new Error('Chessboard bounding box missing');

  const fileIdx = square.charCodeAt(0) - 'a'.charCodeAt(0); // 0..7
  const rankIdx = Number.parseInt(square[1]!, 10) - 1; // 0..7

  const col = orientation === 'white' ? fileIdx : 7 - fileIdx;
  const row = orientation === 'white' ? 7 - rankIdx : rankIdx;

  return {
    x: box.x + (col + 0.5) * (box.width / 8),
    y: box.y + (row + 0.5) * (box.height / 8),
  };
}

async function tapMove(
  page: Page,
  from: string,
  to: string,
  orientation: 'white' | 'black' = 'white',
) {
  const src = await getSquareCenter(page, from, orientation);
  const dst = await getSquareCenter(page, to, orientation);
  await page.mouse.click(src.x, src.y);
  await page.mouse.click(dst.x, dst.y);
}

test.describe('ChessMentor M1 — Real Stockfish WASM, RTL/LTR & Gameplay', () => {
  test('initializes real Stockfish 19 WASM, supports Arabic RTL + English LTR, and persists games across reload', async ({
    page,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      consoleErrors.push(err.message);
    });

    await page.goto('/');

    // 1. Default Arabic RTL verification
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');

    // 2. Verify Cross-Origin Isolation & real Stockfish initialization
    const isolated = await page.evaluate(() => ({
      coi: self.crossOriginIsolated,
      sab: typeof SharedArrayBuffer !== 'undefined',
    }));
    expect(isolated.coi).toBe(true);
    expect(isolated.sab).toBe(true);

    const engineBadge = page.getByTestId('engine-status-badge');
    await expect(engineBadge).toContainText('Stockfish 19', { timeout: 30_000 });

    // 3. Switch to English LTR via Settings, then back to Arabic RTL
    const isMobile = testInfo.project.name.includes('mobile');
    await page.getByTestId(isMobile ? 'nav-mobile-settings' : 'nav-desktop-settings').click();
    await page.getByTestId('language-select').selectOption('en');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await page.getByTestId('language-select').selectOption('ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

    // 4. Start a match on Level 1 (Beginner) as White
    await page.getByTestId(isMobile ? 'nav-mobile-play' : 'nav-desktop-play').click();
    await page.getByTestId('level-btn-1').click();
    await page.getByTestId('color-w').click();
    await page.getByTestId('tc-5+3').click();
    await page.getByTestId('start-match-btn').click();

    await expect(page.getByTestId('chessboard')).toBeVisible();

    // 5. Play 1. e4 via tap-to-move and await REAL Stockfish response move
    await tapMove(page, 'e2', 'e4', 'white');
    await expect(page.locator('button', { hasText: 'e4' })).toBeVisible();

    // Wait for Stockfish black reply (ply 2 button appears in MoveList)
    await expect(page.locator('[data-testid="chessboard"] piece.black')).toHaveCount(16, {
      timeout: 20_000,
    });
    // Wait until move list has at least 2 moves (white + black reply)
    await expect(async () => {
      const moveButtons = await page.locator('.grid.grid-cols-\\[2\\.2rem_1fr_1fr\\] button').count();
      expect(moveButtons).toBeGreaterThanOrEqual(2);
    }).toPass({ timeout: 25_000 });

    // 6. Test board flip and takeback
    await page.getByTestId('flip-board-btn').click();
    await page.getByTestId('flip-board-btn').click();

    await page.getByTestId('takeback-btn').click();
    await expect(async () => {
      const moveButtons = await page.locator('.grid.grid-cols-\\[2\\.2rem_1fr_1fr\\] button').count();
      expect(moveButtons).toBe(0);
    }).toPass({ timeout: 10_000 });

    // 7. Play 1. d4 and await Stockfish reply again, then resign & verify IndexedDB persistence
    await tapMove(page, 'd2', 'd4', 'white');
    await expect(async () => {
      const moveButtons = await page.locator('.grid.grid-cols-\\[2\\.2rem_1fr_1fr\\] button').count();
      expect(moveButtons).toBeGreaterThanOrEqual(2);
    }).toPass({ timeout: 25_000 });

    await page.getByTestId('resign-btn').click();
    await expect(page.getByTestId('game-over-banner')).toBeVisible();

    // Reload page and confirm game persists in Review tab
    await page.reload();
    await page.getByTestId(isMobile ? 'nav-mobile-review' : 'nav-desktop-review').click();
    await expect(page.getByTestId('saved-games-list')).toBeVisible();
    const savedCount = await page.locator('[data-testid^="saved-game-"]').count();
    expect(savedCount).toBeGreaterThanOrEqual(1);

    expect(consoleErrors).toEqual([]);
  });

  test('plays L4 (Club Player) and L9 (Carlsen Challenge) with real Stockfish responses', async ({
    page,
  }, testInfo) => {
    // Run this heavy multi-level check on desktop project to avoid redundant double runtime
    test.skip(testInfo.project.name.includes('mobile'), 'Verified on desktop project');

    await page.goto('/');
    await expect(page.getByTestId('engine-status-badge')).toContainText('Stockfish 19', {
      timeout: 30_000,
    });

    // Level 4
    await page.getByTestId('level-btn-4').click();
    await page.getByTestId('start-match-btn').click();
    await tapMove(page, 'e2', 'e4', 'white');
    await expect(async () => {
      const moveButtons = await page.locator('.grid.grid-cols-\\[2\\.2rem_1fr_1fr\\] button').count();
      expect(moveButtons).toBeGreaterThanOrEqual(2);
    }).toPass({ timeout: 25_000 });
    await page.getByTestId('resign-btn').click();
    await page.getByTestId('new-game-btn').click();

    // Level 9 (Carlsen Challenge)
    await page.getByTestId('mode-carlsen').click();
    await page.getByTestId('start-match-btn').click();
    await tapMove(page, 'c2', 'c4', 'white');
    await expect(async () => {
      const moveButtons = await page.locator('.grid.grid-cols-\\[2\\.2rem_1fr_1fr\\] button').count();
      expect(moveButtons).toBeGreaterThanOrEqual(2);
    }).toPass({ timeout: 30_000 });
  });

  test('switches to Full Single-Threaded Stockfish 19 fallback and plays a legal move', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name.includes('mobile'), 'Verified on desktop project');

    await page.goto('/');
    await expect(page.getByTestId('engine-status-badge')).toContainText('Stockfish 19', {
      timeout: 30_000,
    });

    await page.getByTestId('nav-desktop-settings').click();
    await page.getByTestId('engine-build-select').selectOption('full-st');

    await expect(page.getByTestId('engine-status-badge')).toHaveText(
      /Stockfish 19 Full NNUE \((خيط واحد|Single-Thread)\)/,
      { timeout: 30_000 },
    );

    await page.getByTestId('nav-desktop-play').click();
    await page.getByTestId('level-btn-4').click();
    await page.getByTestId('start-match-btn').click();
    await tapMove(page, 'd2', 'd4', 'white');
    await expect(async () => {
      const moveButtons = await page.locator('.grid.grid-cols-\\[2\\.2rem_1fr_1fr\\] button').count();
      expect(moveButtons).toBeGreaterThanOrEqual(2);
    }).toPass({ timeout: 25_000 });
  });
});
