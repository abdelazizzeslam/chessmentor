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

  const fileIdx = square.charCodeAt(0) - 'a'.charCodeAt(0);
  const rankIdx = Number.parseInt(square[1]!, 10) - 1;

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

test.describe('ChessMentor M2–M6 Full E2E Regression', () => {
  test('exercises Teacher Mode, Post-Game Review, Training Hub, Analysis Board, Backup, Themes, Odds & Blindfold on Desktop', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium-desktop', 'Full desktop journey runs on desktop project');
    test.setTimeout(120_000);

    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      consoleErrors.push(err.message);
    });

    await page.goto('/');
    await expect(page.getByTestId('engine-status-badge')).toContainText(/Stockfish|جاهز/i, {
      timeout: 30_000,
    });

    // 1. M2 Teacher Mode: Candidates, Preview without mutating game, Hints, Toggles, Live Classification
    await page.getByTestId('mode-teacher').click();
    await page.getByTestId('color-w').click();
    await page.getByTestId('start-match-btn').click();

    await expect(page.getByTestId('teacher-panel')).toBeVisible();
    await expect(page.getByTestId('candidate-item-1')).toBeVisible({ timeout: 25_000 });

    // What-if candidate preview must NOT append moves to live game
    await page.getByTestId('preview-cand-1').click();
    await expect(page.getByTestId('preview-line-bar')).toBeVisible();
    await page.getByTestId('preview-next-btn').click();
    await page.getByTestId('preview-close-btn').click();
    await expect(page.getByTestId('preview-line-bar')).toBeHidden();
    expect(await page.locator('.grid.grid-cols-\\[2\\.2rem_1fr_1fr\\] button').count()).toBe(0);

    // Progressive hints (1 -> 2 -> 3) & toggles menu
    await page.getByTestId('teacher-hint-btn').click();
    await expect(page.getByTestId('teacher-hint-box')).toBeVisible();
    await page.getByTestId('teacher-hint-btn').click();
    await page.getByTestId('teacher-hint-btn').click();

    await page.getByTestId('teacher-toggles-btn').click();
    await expect(page.getByTestId('teacher-toggles-panel')).toBeVisible();
    await page.getByTestId('teacher-toggles-btn').click();

    // Play 1. e4 and wait for classification + opening recognition + Stockfish reply, then resign for M3 Review
    await tapMove(page, 'e2', 'e4', 'white');
    await expect(page.getByTestId('live-classification-card')).toBeVisible({ timeout: 25_000 });
    await expect(page.getByTestId('opening-banner')).toBeVisible({ timeout: 10_000 });
    if (await page.getByTestId('opening-guide-btn').isVisible()) {
      await page.getByTestId('opening-guide-btn').click();
      await expect(page.getByTestId('opening-guide-details')).toBeVisible();
    }
    await expect(page.getByTestId('opponent-explanation-box')).toBeVisible({ timeout: 25_000 });
    await expect(async () => {
      const moveButtons = await page.locator('.grid.grid-cols-\\[2\\.2rem_1fr_1fr\\] button').count();
      expect(moveButtons).toBeGreaterThanOrEqual(2);
    }).toPass({ timeout: 25_000 });

    await page.getByTestId('resign-btn').click();
    await expect(page.getByTestId('game-over-banner')).toBeVisible({ timeout: 10_000 });

    // 2. M3 Post-Game Review, Eval Graph, Notes, and Progress Dashboard
    await page.getByTestId('nav-desktop-review').click();
    await expect(page.getByTestId('saved-games-list')).toBeVisible();
    await page.getByTestId('run-postgame-review-btn').click();
    await expect(page.getByTestId('eval-graph-container')).toBeVisible({ timeout: 45_000 });

    const reviewNoteInput = page
      .getByTestId('save-note-btn')
      .locator('xpath=preceding-sibling::input');
    await reviewNoteInput.fill('E2E Post-Game Study Note');
    await page.getByTestId('save-note-btn').click();
    await expect(page.getByText('E2E Post-Game Study Note')).toBeVisible();

    await page.getByTestId('review-tab-dashboard').click();
    await expect(page.getByTestId('progress-dashboard')).toBeVisible();

    // 3. M5 & M6 Personal Training Hub (Puzzles, Openings, Endgames, Coordinates, Mistake Bank)
    await page.getByTestId('nav-desktop-training').click();

    // Puzzles: filter fork -> solve st-discovered-01 (d5f6, e8f7, d1d8) -> install extra pack
    await page.getByTestId('training-tab-puzzles').click();
    await expect(page.getByTestId('puzzle-trainer-panel')).toBeVisible();
    await page.getByTestId('puzzle-theme-select').selectOption('fork');
    await expect(page.locator('[data-testid="puzzle-trainer-panel"]')).toContainText('(1200)');
    await tapMove(page, 'd5', 'f6', 'white');
    await tapMove(page, 'd1', 'd8', 'white');
    await expect(page.getByTestId('puzzle-solved-banner')).toBeVisible();

    await page.getByTestId('install-extra-puzzle-pack-btn').click();
    await expect(page.getByTestId('puzzle-pack-msg')).toBeVisible();

    // Opening Trainer
    await page.getByTestId('training-tab-openings').click();
    await expect(page.getByTestId('opening-trainer-panel')).toBeVisible();

    // Endgame Trainer
    await page.getByTestId('training-tab-endgames').click();
    await expect(page.getByTestId('endgame-trainer-panel')).toBeVisible();
    await page.getByTestId('endgame-demo-btn').click();

    // Coordinate Trainer
    await page.getByTestId('training-tab-coordinates').click();
    await expect(page.getByTestId('coordinate-trainer-panel')).toBeVisible();
    await page.getByTestId('coord-start-btn').click();
    const targetSq = ((await page.getByTestId('coord-target').textContent()) ?? '').trim();
    if (targetSq) {
      await page.getByTestId(`coord-sq-${targetSq}`).click();
    }

    // Mistake Bank tab
    await page.getByTestId('training-tab-mistakes').click();
    await expect(
      page.getByTestId('mistake-bank-panel').or(page.getByTestId('mistake-bank-empty')),
    ).toBeVisible();

    // 4. M5 & M4 Analysis Board: MultiPV, Branching Tree, Position Notes, Play From Here
    await page.getByTestId('nav-desktop-analysis').click();
    await expect(page.getByTestId('analysis-page')).toBeVisible();
    await page.getByTestId('analysis-toggle-engine-btn').click();
    await expect(page.getByTestId('analysis-multipv-panel')).toContainText(/e2e4/i, {
      timeout: 25_000,
    });
    await expect(page.getByTestId('analysis-multipv-panel')).toContainText(/depth/i);
    // Stop live analysis before adding variation move
    await page.getByTestId('analysis-toggle-engine-btn').click();

    await tapMove(page, 'e2', 'e4', 'white');
    await expect(page.getByTestId('analysis-branch-panel')).toContainText('e4');

    await page.getByTestId('analysis-note-input').fill('E2E Analysis Tree Note');
    await page.getByTestId('analysis-save-note-btn').click();
    await expect(page.getByText('E2E Analysis Tree Note')).toBeVisible();

    // Test Continue vs Stockfish from current Analysis position
    await page.getByTestId('analysis-play-from-here-btn').click();
    await expect(page.getByTestId('chessboard')).toBeVisible();
    await page.getByTestId('resign-btn').click();
    await page.getByTestId('new-game-btn').click();

    // 5. M6 Settings: Board Theme, Wake Lock, Online/AI controls, Backup Export, then Play Odds + Blindfold
    await page.getByTestId('nav-desktop-settings').click();
    await page.getByTestId('board-theme-select').selectOption('emerald');
    await page.getByTestId('wakelock-toggle').check();
    await expect(page.getByTestId('online-ai-settings-section')).toBeVisible();
    await expect(page.getByTestId('export-backup-btn')).toBeVisible();

    await page.getByTestId('nav-desktop-play').click();
    await page.getByTestId('mode-odds').click();
    await expect(page.getByTestId('odds-selector')).toBeVisible();
    await page.getByTestId('odds-opt-knight').click();
    await page.getByTestId('blindfold-toggle').check();
    await page.getByTestId('color-w').click();
    await page.getByTestId('start-match-btn').click();

    const wrapper = page.locator('.cm-board-wrapper');
    await expect(wrapper).toHaveClass(/cm-board-emerald/);
    await expect(wrapper).toHaveClass(/cm-blindfold/);
    // Knight odds (minus b8 knight) has 15 black pieces on the board
    const blackPieces = await page.locator('[data-testid="chessboard"] piece.black').count();
    expect(blackPieces).toBe(15);

    await page.getByTestId('resign-btn').click();
    expect(consoleErrors).toEqual([]);
  });

  test('navigates all M2–M6 routes cleanly on Mobile with zero horizontal overflow', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium-mobile', 'Mobile responsiveness check runs on mobile project');

    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await page.goto('/');
    await expect(page.getByTestId('mode-odds')).toBeVisible();

    for (const navId of ['review', 'training', 'analysis', 'settings', 'play'] as const) {
      await page.getByTestId(`nav-mobile-${navId}`).click();
      const noOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 2,
      );
      expect(noOverflow).toBe(true);
    }

    expect(consoleErrors).toEqual([]);
  });
});
