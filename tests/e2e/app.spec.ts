import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const baseline = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'public/data/manifest.json'), 'utf8'),
) as {
  missions: Array<{ id: string; category: string; orbitMode?: string }>;
  window: { start: number; end: number };
};
const baselineSnapshot = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'public/data/snapshot.json'), 'utf8'),
) as {
  times: number[];
  probes: Record<string, { startIndex: number; states: number[] }>;
};
const TOTAL_MISSIONS = baseline.missions.length;
const MARS_MISSIONS = baseline.missions.filter((m) => m.category === 'mars').length;

const DATE_TIME = /20\d{2}\.\d{2}\.\d{2} \d{2}:\d{2}/;

/**
 * Hera's public ephemeris ends before the rolling window does. Derive a test
 * timestamp just past its last sample from the baseline snapshot, so the test
 * survives every data refresh (and skips itself if coverage ever fills the window).
 */
const heraSeries = baselineSnapshot.probes.hera;
const heraLastIndex = heraSeries ? heraSeries.startIndex + heraSeries.states.length / 6 - 1 : -1;
const HERA_COVERAGE_END = heraLastIndex >= 0 ? baselineSnapshot.times[heraLastIndex] : Number.NaN;
const HERA_FUTURE = Math.min(HERA_COVERAGE_END + 7 * 86_400_000, baseline.window.end);
const HAS_HERA_GAP =
  Number.isFinite(HERA_FUTURE) && HERA_FUTURE > HERA_COVERAGE_END && HERA_FUTURE <= baseline.window.end;

function dateInShanghai(ms: number): string {
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(ms));
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}.${map.month}.${map.day}`;
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  return errors;
}

async function openMission(page: Page, query: string, name: string) {
  await page.getByRole('searchbox', { name: '搜索探测器、目标或机构' }).fill(query);
  const row = page.locator('.mission-row').filter({ hasText: name });
  await expect(row).toHaveCount(1);
  await row.click();
}

test('loads the 2D map with every catalog probe, a full-size canvas and live time', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page).toHaveTitle(/深空去向/);
  await expect(page.locator('.app.view-2d.frame-solar')).toBeVisible();
  await expect(page.locator('.mission-row')).toHaveCount(TOTAL_MISSIONS);
  await expect(page.locator('.list-count')).toHaveText(String(TOTAL_MISSIONS));
  await expect(page.locator('.view2d-canvas')).toBeVisible();
  // The canvas must be sized by its ResizeObserver, not left at the 300×150 default.
  await expect
    .poll(() => page.locator('.view2d-canvas').evaluate((c) => (c as HTMLCanvasElement).width), { timeout: 10_000 })
    .toBeGreaterThan(1000);
  await expect(page.locator('.timebar .mode-chip')).toHaveText('实时走时');
  await expect(page.locator('.live-btn')).toHaveClass(/is-live/);
  await expect(page.locator('.timebar .time-date')).toHaveText(DATE_TIME);
  await expect(page.locator('.topbar-note')).toContainText(/非实时遥测/);
  // Box/microcopy diet: category colour chips, coloured rails and per-row light-time captions are gone.
  await expect(page.locator('.cat-shape')).toHaveCount(0);
  await expect(page.locator('.row-rail')).toHaveCount(0);
  await expect(page.locator('.row-light')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('zooms the 2D map with its controls and resets the view', async ({ page }) => {
  await page.goto('/');
  const zoomK = () =>
    page.locator('.view2d-canvas').evaluate((c) => ((c as unknown as { __zoom?: { k: number } }).__zoom?.k ?? 1));
  await expect.poll(zoomK).toBeCloseTo(1, 5);
  await page.getByRole('button', { name: '放大', exact: true }).click();
  await expect.poll(zoomK).toBeGreaterThan(1.3);
  await page.getByRole('button', { name: '复位视图', exact: true }).click();
  await expect.poll(zoomK).toBeCloseTo(1, 5);
});

test('selects a probe, keeps state across 2D/3D, and loads its history', async ({ page }) => {
  await page.goto('/');
  await openMission(page, '旅行者1号', '旅行者1号');

  await expect(page.locator('.detail-panel')).toBeVisible();
  await expect(page.locator('.detail-title')).toHaveText('旅行者1号');
  await expect(page.locator('.detail-en')).toContainText('Voyager 1');
  await expect(page.locator('.now-sentence')).toContainText('星际空间');
  await expect(page.locator('.stat-card')).toHaveCount(4);
  await expect(page.locator('.stat-value').nth(0)).toHaveText(/亿 km|km/);
  await expect(page.locator('.stat-value').nth(3)).toHaveText(/天|小时/);
  // Only unit conversions remain as secondary lines; speed and light-time have none.
  await expect(page.locator('.stat-sub')).toHaveCount(2);
  await expect(page.locator('.mission-row.is-selected')).toContainText('旅行者1号');
  await expect(page).toHaveURL(/sel=voyager-1/);

  // Duplicate distance units were a tempting mistake: the detail must show one coherent story.
  await expect(page.locator('.now-sub')).toContainText('距地球约');
  await expect(page.locator('.milestones li').first()).toContainText('1977-09-05');

  await page.getByRole('button', { name: /3D 轨道图/ }).click();
  await expect(page.locator('.app.view-3d')).toBeVisible();
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.m3-probe.is-sel')).toHaveAttribute('title', '旅行者1号', { timeout: 15_000 });
  await expect(page.locator('.m3-probe.is-sel')).toBeVisible({ timeout: 15_000 });
  // Selecting Voyager 1 swaps only its glyph for the bundled 3D model.
  await expect(page.locator('.m3-probe.is-sel.has-model')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.m3-probe.is-sel .m3-glyph')).toHaveCount(0);
  await expect(page.locator('.m3-dot')).toHaveCount(0);
  const follow = page.locator('.view3d-controls button', { hasText: '跟随' });
  await expect(follow).toBeEnabled();
  await expect(follow).toHaveAttribute('aria-pressed', 'false');
  await follow.click();
  await expect(follow).toHaveAttribute('aria-pressed', 'true');
  await follow.click();
  await expect(follow).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.detail-title')).toHaveText('旅行者1号');

  await page.getByRole('button', { name: /2D 轨道图/ }).click();
  await expect(page.locator('.app.view-2d')).toBeVisible();
  await expect(page.locator('.detail-title')).toHaveText('旅行者1号');
  await expect(page.locator('.view2d-canvas')).toBeVisible();
});

test('renders textured solar-system bodies with monochrome probe glyphs until a model is selected', async ({ page }) => {
  const textureResponses: Array<{ url: string; status: number }> = [];
  const modelRequests: string[] = [];
  page.on('response', (r) => {
    if (r.url().includes('/textures/')) textureResponses.push({ url: r.url(), status: r.status() });
  });
  page.on('request', (r) => {
    if (r.url().includes('/models/')) modelRequests.push(r.url());
  });
  await page.goto('/?view=3d&preset=inner');
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  // One response per bundled local texture (Sun, planets, Earth clouds, Saturn ring, Pluto).
  await expect.poll(() => textureResponses.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(13);
  expect(textureResponses.every((r) => r.status === 200)).toBe(true);
  // No DOM colour dots; bodies are WebGL meshes and only labels/hit targets remain in the overlay.
  await expect(page.locator('.m3-dot')).toHaveCount(0);
  await expect(page.locator('.m3-body-wrap.sun .m3-label')).toHaveText('太阳');
  await expect(page.locator('.m3-probe .m3-glyph').first()).toBeVisible();
  // Default 3D view stays on line glyphs and fetches no model assets at all.
  // (The inner preset only shows the probes currently inside the inner frame, so
  // compare glyphs against the rendered markers rather than the whole catalog.)
  const visibleMarkers = await page.locator('.m3-probe').count();
  expect(visibleMarkers).toBeGreaterThan(20);
  await expect(page.locator('.m3-probe .m3-glyph')).toHaveCount(visibleMarkers);
  await expect(page.locator('.m3-probe.has-model')).toHaveCount(0);
  expect(modelRequests).toEqual([]);
  const inlineStyle = await page.locator('.m3-probe').first().getAttribute('style');
  expect(inlineStyle ?? '').not.toContain('--c');
});

test('shows a 3D model only for the selected modeled probe, with an opt-in close-up', async ({ page }) => {
  const errors = watchErrors(page);
  const modelResponses: Array<{ url: string; status: number; origin: string }> = [];
  page.on('response', (r) => {
    if (r.url().includes('/models/probes/')) {
      modelResponses.push({ url: r.url().split('/').pop() ?? r.url(), status: r.status(), origin: new URL(r.url()).origin });
    }
  });

  await page.goto('/?view=3d');
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.m3-probe .m3-glyph')).toHaveCount(TOTAL_MISSIONS);
  await expect(page.locator('.m3-probe.has-model')).toHaveCount(0);
  await page.waitForTimeout(600);
  expect(modelResponses).toEqual([]);

  // Selecting a modeled mission swaps just that glyph; the GLB loads on demand.
  await openMission(page, '旅行者1号', '旅行者1号');
  const selected = page.locator('.m3-probe.is-sel.has-model');
  await expect(selected).toHaveAttribute('title', '旅行者1号', { timeout: 15_000 });
  await expect(selected).toHaveCount(1);
  await expect(page.locator('.m3-probe .m3-glyph')).toHaveCount(TOTAL_MISSIONS - 1);
  await expect.poll(() => modelResponses.map((r) => r.url)).toEqual(['voyager.glb']);
  expect(modelResponses[0].status).toBe(200);
  expect(modelResponses[0].origin).toBe(new URL(page.url()).origin);

  const near = page.locator('.view3d-controls button', { hasText: '近看' });
  await expect(near).toBeEnabled();
  await expect(page.locator('.detail-model-btn')).toHaveText(/近看 3D 模型/);
  await near.click();
  await expect(page.locator('.view3d')).toHaveAttribute('data-inspect', 'voyager-1');
  await expect(near).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '复位', exact: true }).click();
  await expect(page.locator('.view3d')).not.toHaveAttribute('data-inspect', /.+/);
  await expect(near).toHaveAttribute('aria-pressed', 'false');

  // Switching to an unmodeled mission restores every glyph and disables the close-up.
  await openMission(page, '新视野号', '新视野号');
  await expect(page.locator('.m3-probe.is-sel')).toHaveAttribute('title', '新视野号');
  await expect(page.locator('.m3-probe.has-model')).toHaveCount(0);
  await expect(page.locator('.m3-probe .m3-glyph')).toHaveCount(TOTAL_MISSIONS);
  await expect(near).toBeDisabled();
  expect(modelResponses.every((r) => r.origin === new URL(page.url()).origin)).toBe(true);
  expect(modelResponses.map((r) => r.url)).toEqual(['voyager.glb']);
  expect(errors).toEqual([]);
});

test('marks unmodeled approximate-orbit missions with a dashed glyph in list, detail, 2D and 3D', async ({ page }) => {
  await page.goto('/?sel=soho');
  await expect(page.locator('.detail-title')).toHaveText('太阳和日球层天文台');
  await expect(page.locator('.now-card .mode-chip')).toHaveText('近似轨道');
  await expect(page.locator('.now-card .mode-chip')).toHaveClass(/is-approx/);
  await expect(page.locator('.detail-datanote.orbit-note')).toContainText('日地 L1 点');
  await expect(page.locator('.detail-section.coverage-section')).toContainText('近似外推');
  const row = page.locator('.mission-row.is-selected');
  await expect(row).toContainText('近似');
  await expect(row.locator('.row-glyph')).toHaveAttribute('stroke-dasharray', '2.4 2');

  await page.getByRole('button', { name: /3D 轨道图/ }).click();
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  const marker = page.locator('.m3-probe.is-sel');
  await expect(marker).toHaveAttribute('title', 'SOHO', { timeout: 15_000 });
  await expect(marker).toHaveClass(/is-approx/);
  await expect(marker.locator('.m3-glyph')).toHaveAttribute('stroke-dasharray', '2.4 2');
  await expect(marker.locator('.m3-label')).toContainText('≈ SOHO');
});

test('shows a modeled approximate-orbit mission as a 3D model with an approximate cue', async ({ page }) => {
  const modelRequests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/models/probes/')) modelRequests.push(r.url().split('/').pop() ?? r.url());
  });
  await page.goto('/?view=3d&sel=perseverance');
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  const marker = page.locator('.m3-probe.is-sel.has-model');
  await expect(marker).toHaveAttribute('title', '毅力号', { timeout: 15_000 });
  await expect(marker).toHaveClass(/is-approx/);
  await expect(marker.locator('.m3-glyph')).toHaveCount(0);
  await expect(marker.locator('.m3-label')).toContainText('≈ 毅力号');
  await expect(marker.locator('.m3-halo')).toHaveCSS('border-style', 'dashed');
  expect(modelRequests).toEqual(['perseverance.glb']);

  const near = page.locator('.view3d-controls button', { hasText: '近看' });
  await expect(near).toBeEnabled();
  await near.click();
  await expect(page.locator('.view3d')).toHaveAttribute('data-inspect', 'perseverance');
});

test('shows approximate lunar missions in the Earth–Moon frame', async ({ page }) => {
  await page.goto('/?frame=earthMoon&sel=chandrayaan-2');
  await expect(page.locator('.detail-title')).toHaveText('月船二号轨道器');
  await expect(page.locator('.now-card .mode-chip')).toHaveText('近似轨道');
  await expect(page.locator('.stat-value').nth(0)).toHaveText(/km/);
  await page.getByRole('button', { name: /3D 轨道图/ }).click();
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.m3-probe.is-sel')).toHaveClass(/is-approx/, { timeout: 15_000 });
  await expect(page.locator('.mk-local.moon')).toContainText('≈ 月船二号');
});

test('opens the Earth–Moon frame, selects LRO, and renders it in 2D and 3D', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '地月系', exact: true }).click();
  await expect(page.locator('.app.frame-earth-moon')).toBeVisible();
  await expect(page.locator('.scene-toolbar .toolbar-chip')).toHaveText('真实距离 · km');

  await openMission(page, '月球勘测', '月球勘测轨道飞行器');
  await expect(page.locator('.detail-title')).toHaveText('月球勘测轨道飞行器');
  await expect(page.locator('.now-sentence')).toContainText('环绕月球');
  const distanceText = await page.locator('.stat-value').nth(0).innerText();
  const km = Number(distanceText.replace(/[^\d]/g, ''));
  expect(km).toBeGreaterThan(340_000);
  expect(km).toBeLessThan(420_000);
  await expect(page).toHaveURL(/frame=earthMoon/);
  await expect(page).toHaveURL(/sel=lro/);

  await page.getByRole('button', { name: /3D 轨道图/ }).click();
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.m3-probe.is-sel')).toHaveAttribute('title', 'LRO', { timeout: 15_000 });
  await expect(page.locator('.m3-probe.is-sel.has-model')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.mk-local.moon')).toContainText('月球', { timeout: 15_000 });
  await expect(page.locator('.mk-local.earth')).toContainText('地球');
  await expect(page.locator('.detail-title')).toHaveText('月球勘测轨道飞行器');
});

test('keeps moon models out of the solar view and switches to Earth–Moon on request', async ({ page }) => {
  const modelRequests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/models/probes/')) modelRequests.push(r.url().split('/').pop() ?? r.url());
  });
  await page.goto('/?view=3d&sel=lro');
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  const marker = page.locator('.m3-probe.is-sel');
  await expect(marker).toHaveAttribute('title', 'LRO', { timeout: 15_000 });
  await expect(marker).not.toHaveClass(/has-model/);
  await expect(marker.locator('.m3-glyph')).toBeVisible();
  await expect(page.locator('.view3d-controls button', { hasText: '近看' })).toBeDisabled();
  const switchBtn = page.locator('.detail-model-btn');
  await expect(switchBtn).toHaveText(/切到地月系看 3D 模型/);
  await page.waitForTimeout(600);
  expect(modelRequests).toEqual([]);

  await switchBtn.click();
  await expect(page.locator('.app')).toHaveClass(/frame-earth-moon/);
  await expect(page.locator('.view3d')).toHaveAttribute('data-earth-moon', 'true');
  await expect(page.locator('.m3-probe.is-sel.has-model')).toHaveAttribute('title', 'LRO', { timeout: 15_000 });
  await expect.poll(() => modelRequests).toEqual(['lro.glb']);
  await expect(page.locator('.view3d-controls button', { hasText: '近看' })).toBeEnabled();
  await expect(page.locator('.detail-model-btn')).toHaveText(/近看 3D 模型/);
});

test('scrubs into the future, marks it as prediction, plays, and returns to live', async ({ page }) => {
  await page.goto('/');
  const slider = page.locator('.timeline input[type="range"]');
  await slider.evaluate((el, v) => {
    const input = el as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, String(v));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, 0.75);
  await expect(page.locator('.timebar .mode-chip')).toHaveText('未来预测');
  await expect(page.locator('.live-btn')).not.toHaveClass(/is-live/);
  await expect(page).toHaveURL(/[?&]t=\d+/);
  await expect(page.locator('.timebar .time-date')).toHaveText(DATE_TIME);

  await page.locator('.live-btn').click();
  await expect(page.locator('.timebar .mode-chip')).toHaveText('实时走时');
  await expect(page.locator('.live-btn')).toHaveClass(/is-live/);
  await expect(page).not.toHaveURL(/[?&]t=/);

  const before = await page.locator('.timebar .time-date').innerText();
  await page.locator('.play-btn').click();
  await expect(page.locator('.play-btn')).toHaveClass(/is-playing/);
  await expect(page.locator('.timebar .mode-chip')).toHaveText('回放中');
  await expect
    .poll(async () => page.locator('.timebar .time-date').innerText(), { timeout: 8_000 })
    .not.toBe(before);
  await page.locator('.play-btn').click();
  await expect(page.locator('.play-btn')).not.toHaveClass(/is-playing/);
  await expect(page.locator('.timebar .mode-chip')).not.toHaveText('回放中');
});

test('shows an honest "no ephemeris" state for Hera outside its coverage', async ({ page }) => {
  test.skip(!HAS_HERA_GAP, 'Hera ephemeris now covers the whole baseline window');
  await page.goto(`/?frame=solar&sel=hera&t=${Math.round(HERA_FUTURE)}`);
  await expect(page.locator('.detail-title')).toHaveText('赫拉号');
  await expect(page.locator('.now-card .mode-chip')).toHaveText('无星历');
  await expect(page.locator('.now-missing-box')).toContainText(dateInShanghai(HERA_COVERAGE_END));
  await expect(page.locator('.now-missing-box')).toContainText('不做无依据的外推');
  for (const v of await page.locator('.stat-value').allInnerTexts()) expect(v.trim()).toBe('—');
  await expect(page.locator('.mission-row').filter({ hasText: '赫拉号' })).toContainText('无星历');
  await expect(page.locator('.timebar .mode-chip')).toHaveText('未来预测');
});

test('opens the data notes dialog and closes it with Escape', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '打开数据说明' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: '数据、精度与比例说明' })).toBeVisible();
  await expect(dialog).toContainText('JPL Horizons System');
  await expect(dialog).toContainText('赫拉号');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('filters by category and clears filters', async ({ page }) => {
  await page.goto('/');
  await page.locator('.filter-chips .chip').filter({ hasText: '火星' }).click();
  await expect(page.locator('.mission-row')).toHaveCount(MARS_MISSIONS);
  await expect(page.locator('.list-count')).toHaveText(`${MARS_MISSIONS}/${TOTAL_MISSIONS}`);
  await expect(page).toHaveURL(/cat=mars/);
  await expect(page.locator('.mission-row').filter({ hasText: '希望号' })).toBeVisible();

  await page.locator('.list-foot .link-btn').click();
  await expect(page.locator('.mission-row')).toHaveCount(TOTAL_MISSIONS);
  await expect(page.locator('.list-count')).toHaveText(String(TOTAL_MISSIONS));
  await expect(page).not.toHaveURL(/cat=mars/);
});

test('falls back to a clear message and 2D map when WebGL is unavailable', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
      if (typeof type === 'string' && type.toLowerCase().includes('webgl')) return null;
      return (orig as unknown as (...a: unknown[]) => unknown).call(this, type, ...args);
    } as typeof orig;
  });
  const page = await context.newPage();
  await page.goto(`${baseURL}/?view=3d`);
  await expect(page.locator('.webgl-fallback')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.webgl-fallback')).toContainText('WebGL');
  await page.getByRole('button', { name: '切换到 2D 轨道图' }).click();
  await expect(page.locator('.app.view-2d')).toBeVisible();
  await expect(page.locator('.view2d-canvas')).toBeVisible();
  await context.close();
});

test.describe('mobile layout', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('fits the viewport, opens the probe drawer, and shows the detail sheet', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.app.view-2d')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.locator('.topbar .mobile-list-btn')).toBeVisible();
    await expect(page.locator('.mission-list')).not.toHaveClass(/is-open/);
    // Desktop list panel is tucked away off-canvas.
    const listBox = await page.locator('.mission-list').boundingBox();
    expect(listBox ? listBox.y : 900).toBeGreaterThan(840);

    await page.getByRole('button', { name: '打开探测器列表' }).click();
    await expect(page.locator('.mission-list')).toHaveClass(/is-open/);
    await expect(page.locator('.mission-row')).toHaveCount(TOTAL_MISSIONS);
    await page.getByRole('searchbox', { name: '搜索探测器、目标或机构' }).fill('月球勘测');
    await page.locator('.mission-row').filter({ hasText: '月球勘测轨道飞行器' }).click();
    await expect(page.locator('.mission-list')).not.toHaveClass(/is-open/);
    await expect(page.locator('.detail-panel')).toBeVisible();
    await expect(page.locator('.detail-title')).toHaveText('月球勘测轨道飞行器');

    await page.getByRole('button', { name: '关闭详情面板' }).click();
    await expect(page.locator('.detail-panel')).toBeHidden();

    await page.getByRole('button', { name: /3D 轨道图/ }).click();
    await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.view3d-controls')).toBeVisible();
  });

  test('opens and leaves a 3D model close-up from the detail sheet', async ({ page }) => {
    await page.goto('/?view=3d&sel=jwst');
    await expect(page.locator('.m3-probe.is-sel.has-model')).toBeVisible({ timeout: 15_000 });
    const detailButton = page.locator('.detail-model-btn');
    await expect(detailButton).toBeVisible();
    await expect(detailButton).toHaveText(/近看 3D 模型/);
    await detailButton.click();

    // The sheet steps aside so the close-up and its controls get the full stage.
    await expect(page.locator('.view3d')).toHaveAttribute('data-inspect', 'jwst');
    await expect(page.locator('.detail-panel')).toBeHidden();
    const near = page.locator('.view3d-controls button', { hasText: '近看' });
    await expect(near).toBeVisible();
    await expect(near).toHaveAttribute('aria-pressed', 'true');

    await near.click();
    await expect(page.locator('.view3d')).not.toHaveAttribute('data-inspect', /.+/);
    await expect(page.locator('.detail-panel')).toBeVisible();
    await expect(page.locator('.detail-model-btn')).toHaveText(/近看 3D 模型/);
  });
});
