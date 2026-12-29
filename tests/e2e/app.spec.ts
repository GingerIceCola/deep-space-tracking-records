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
const MOON_MISSIONS = baseline.missions.filter((m) => m.category === 'moon').length;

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

async function openList(page: Page) {
  const list = page.locator('.mission-list');
  if (!(await list.evaluate((el) => el.classList.contains('is-open')))) {
    await page.getByRole('button', { name: '打开探测器列表' }).click();
  }
  await expect(list).toHaveClass(/is-open/);
  await expect(list).toBeVisible();
}

async function openMission(page: Page, query: string, name: string) {
  await openList(page);
  await page.getByRole('searchbox', { name: '搜索探测器、目标或机构' }).fill(query);
  const row = page.locator('.mission-row').filter({ hasText: name });
  await expect(row).toHaveCount(1);
  await row.click();
}

async function anchorPoint(page: Page, selector: string) {
  const loc = page.locator(selector).first();
  await expect(loc).toHaveCount(1);
  return loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
}

/** Clicks the projected planet body in 3D (not its label). */
async function clickBody(page: Page, id: string) {
  const p = await anchorPoint(page, `.mk-anchor[data-body-id="${id}"]`);
  await page.mouse.click(p.x, p.y);
}

/** Clicks a moon body inside the planet-system overlay. */
async function clickMoon(page: Page, id: string) {
  const p = await anchorPoint(page, `.system-overlay .mk-anchor[data-moon-id="${id}"]`);
  await page.mouse.click(p.x, p.y);
}

test('loads the 2D map with the DSTR wordmark, open mission index, full-bleed canvas and live time', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page).toHaveTitle(/Deep Space Tracking & Records/);
  await expect(page.locator('body')).not.toContainText(/深空去向|DEEP SPACE NOW/);
  await expect(page.locator('.brand-name')).toHaveText('DSTR');
  await expect(page.locator('.brand-home')).toHaveAttribute('aria-label', 'DSTR · 回到初始视图');
  await expect(page.locator('.app.view-2d.frame-solar')).toBeVisible();
  // View mode, scene range and view options share one control capsule.
  await expect(page.locator('.scene-toolbar .scene-pill .view-segmented')).toBeVisible();
  await expect(page.locator('.scene-toolbar .scene-pill .segmented')).toHaveCount(2);
  await expect(page.locator('.scene-toolbar .scene-pill')).toContainText('内太阳系');
  await expect(page.locator('.scene-toolbar .scene-pill')).toContainText('全景');
  await expect(page.locator('.scene-toolbar .scene-pill')).toContainText('地月系');
  await expect(page.getByRole('button', { name: '视图选项' })).toBeVisible();
  await expect(page.locator('.topbar-note')).toHaveCount(0);
  // Desktop opens the mission index so the catalog is discoverable from the first frame.
  await expect(page.locator('.mission-list')).toHaveClass(/is-open/);
  await expect(page.locator('.mission-list')).toBeVisible();
  await expect(page.locator('.list-legend')).toContainText('近似轨道');
  await expect(page.locator('.mission-row')).toHaveCount(TOTAL_MISSIONS);
  await expect(page.locator('.list-count')).toHaveText(String(TOTAL_MISSIONS));

  // Full-bleed canvas: the floating panels no longer take layout space from the map.
  const box = await page.locator('.view2d').boundingBox();
  const viewport = page.viewportSize()!;
  expect(box?.x).toBe(0);
  expect(box?.y).toBe(0);
  expect(box?.width).toBeCloseTo(viewport.width, 0);
  expect(box?.height).toBeCloseTo(viewport.height, 0);
  await expect
    .poll(() => page.locator('.view2d-canvas').evaluate((c) => (c as HTMLCanvasElement).width), { timeout: 10_000 })
    .toBeGreaterThan(1000);

  // Live state no longer stacks a redundant "实时走时" chip; non-default modes still show one.
  await expect(page.locator('.timebar .mode-chip')).toHaveCount(0);
  await expect(page.locator('.live-btn')).toHaveClass(/is-live/);
  await expect(page.locator('.timebar .time-date')).toHaveText(DATE_TIME);
  await expect(page.locator('.cat-shape')).toHaveCount(0);
  await expect(page.locator('.row-rail')).toHaveCount(0);
  await expect(page.locator('.row-light')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('desktop index starts open: /, Escape and the top toggle work while the map stays interactive', async ({ page }) => {
  await page.goto('/');
  const list = page.locator('.mission-list');
  const toggle = page.locator('.topbar-actions button[aria-controls="mission-list"]');
  await expect(list).toHaveClass(/is-open/);
  await expect(list).toBeVisible();
  await expect(page.locator('.detail-panel')).toHaveCount(0);
  await expect(page.locator('.topbar')).toBeVisible();
  await expect(page.locator('.scene-toolbar')).toBeVisible();
  await expect(page.locator('.timebar')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(list).not.toHaveClass(/is-open/);
  await expect(list).toBeHidden();
  await expect(toggle).toHaveAccessibleName('打开探测器列表');
  await expect(toggle).toBeFocused();

  await page.keyboard.press('/');
  await expect(list).toHaveClass(/is-open/);
  await expect(page.getByRole('searchbox', { name: '搜索探测器、目标或机构' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(list).not.toHaveClass(/is-open/);
  await expect(toggle).toBeFocused();

  await toggle.click();
  await expect(list).toHaveClass(/is-open/);
  await expect(list.getByRole('button', { name: '关闭探测器列表' })).toHaveCount(1);
  // The docked desktop index never blocks the map underneath; closing is explicit.
  await page.locator('.map-frame').click({ position: { x: 900, y: 480 } });
  await expect(list).toHaveClass(/is-open/);
  await toggle.click();
  await expect(list).not.toHaveClass(/is-open/);
  await expect(toggle).toHaveAccessibleName('打开探测器列表');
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

test('selects a probe, shows a compact summary, keeps state across 2D/3D, and loads history', async ({ page }) => {
  await page.goto('/');
  await openMission(page, '旅行者1号', '旅行者1号');

  // On desktop the index stays docked while the inspector opens beside the map.
  await expect(page.locator('.mission-list')).toHaveClass(/is-open/);
  await expect(page.locator('.detail-panel')).toBeVisible();
  await expect(page.locator('.detail-panel')).toHaveClass(/is-summary/);
  await expect(page.locator('.detail-title')).toHaveText('旅行者1号');
  await expect(page.locator('.detail-en')).toContainText('Voyager 1');
  await expect(page.locator('.detail-meta-line')).toContainText('在役');
  await expect(page.locator('.detail-meta-line')).toContainText('目标 星际空间');

  // Summary = three key numbers only; narrative content is not mounted until the dossier opens.
  await expect(page.locator('.summary-hero .summary-label')).toHaveText('距地球');
  await expect(page.locator('.summary-value')).toHaveText(/亿 km|km/);
  await expect(page.locator('.summary-metric')).toHaveCount(2);
  await expect(page.locator('.summary-metric .summary-label')).toHaveText(['速度', '单程光行时']);
  await expect(page.locator('.summary-metric-value').nth(1)).toHaveText(/天|小时/);
  await expect(page.locator('.detail-section')).toHaveCount(0);
  await expect(page.locator('.detail-summary')).toHaveCount(0);
  await expect(page.locator('.milestones')).toHaveCount(0);
  await expect(page.locator('.detail-dossier-btn')).toHaveText(/完整档案/);
  await expect(page.locator('.mission-row.is-selected')).toContainText('旅行者1号');
  await expect(page).toHaveURL(/sel=voyager-1/);

  await page.getByRole('button', { name: '3D 轨道图', exact: true }).click();
  await expect(page.locator('.app.view-3d')).toBeVisible();
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.m3-probe.is-sel')).toHaveAttribute('title', '旅行者1号', { timeout: 15_000 });
  await expect(page.locator('.m3-probe.is-sel .m3-glyph')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.m3-probe.has-model')).toHaveCount(0);
  const follow = page.locator('.view3d-controls button', { hasText: '跟随' });
  await expect(follow).toBeEnabled();
  await follow.click();
  await expect(follow).toHaveAttribute('aria-pressed', 'true');
  await follow.click();
  await expect(follow).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.detail-title')).toHaveText('旅行者1号');

  await page.getByRole('button', { name: '2D 轨道图', exact: true }).click();
  await expect(page.locator('.app.view-2d')).toBeVisible();
  await expect(page.locator('.detail-title')).toHaveText('旅行者1号');
  await expect(page.locator('.view2d-canvas')).toBeVisible();
});

test('opens the full dossier, returns to summary, resets on mission switch and closes', async ({ page }) => {
  await page.goto('/?sel=voyager-1');
  await expect(page.locator('.detail-title')).toHaveText('旅行者1号');
  await expect(page.locator('.detail-panel')).toHaveClass(/is-summary/);

  const summaryHeight = (await page.locator('.detail-panel').boundingBox())!.height;
  await page.locator('.detail-dossier-btn').click();
  await expect(page.locator('.detail-panel')).toHaveClass(/is-dossier/);
  // The inspector is full-height on desktop, so switching to the dossier swaps
  // the content in place instead of resizing the panel.
  await expect(page.locator('.dossier-back')).toBeFocused();
  await expect
    .poll(async () => (await page.locator('.detail-panel').boundingBox())!.height)
    .toBeCloseTo(summaryHeight, 0);
  await expect(page.locator('.dossier-head')).toContainText('完整档案');
  await expect(page.locator('.detail-agency')).toContainText('NASA / JPL');
  await expect(page.locator('.detail-agency')).toContainText('1977-09-05');
  await expect(page.locator('.detail-phase')).toContainText('当前阶段');
  await expect(page.locator('.detail-summary')).toContainText('1977 年发射');
  await expect(page.locator('.dossier-stats > div')).toHaveCount(4);
  await expect(page.locator('.milestones li').first()).toContainText('1977-09-05');
  await expect(page.locator('.coverage-section')).toContainText('星历覆盖');
  await expect(page.locator('.sources a').first()).toBeVisible();
  await expect(page.locator('.detail-foot .link-btn')).toContainText('数据来源、精度与比例说明');

  await page.getByRole('button', { name: '返回摘要' }).click();
  await expect(page.locator('.detail-panel')).toHaveClass(/is-summary/);
  await expect(page.locator('.detail-dossier-btn')).toBeFocused();
  await expect(page.locator('.detail-summary')).toHaveCount(0);
  await expect(page.locator('.summary-metrics')).toBeVisible();

  // A different mission always opens in summary mode.
  await openMission(page, '新视野号', '新视野号');
  await expect(page.locator('.detail-title')).toHaveText('新视野号');
  await expect(page.locator('.detail-panel')).toHaveClass(/is-summary/);
  await expect(page.locator('.detail-panel')).toBeFocused();
  await expect(page.locator('.detail-summary')).toHaveCount(0);

  await page.getByRole('button', { name: '关闭详情面板' }).click();
  await expect(page.locator('.detail-panel')).toHaveCount(0);
  await expect(page.locator('.topbar-actions button[aria-controls="mission-list"]')).toBeFocused();
});

test('view options popover controls scale, tracks and labels, and closes with Escape/outside click', async ({ page }) => {
  await page.goto('/?view=3d');
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  const trigger = page.getByRole('button', { name: '视图选项' });
  await trigger.click();
  const panel = page.getByRole('dialog', { name: '视图选项' });
  await expect(panel).toBeVisible();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.scene-options-btn')).not.toHaveClass(/has-indicator/);

  const labels = panel.getByRole('switch', { name: '探测器标签' });
  const tracks = panel.getByRole('switch', { name: '完整轨迹' });
  await expect(labels).toHaveAttribute('aria-checked', 'true');
  await expect(tracks).toHaveAttribute('aria-checked', 'false');
  await tracks.click();
  await expect(tracks).toHaveAttribute('aria-checked', 'true');
  await expect(page).toHaveURL(/tracks=1/);
  await labels.click();
  await expect(labels).toHaveAttribute('aria-checked', 'false');

  await panel.getByRole('button', { name: '真实', exact: true }).click();
  await expect(panel.getByRole('button', { name: '真实', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/scale=true/);
  await expect(page.locator('.scene-options-btn')).toHaveClass(/has-indicator/);

  const sizeGroup = panel.getByRole('group', { name: '星球大小' });
  await expect(sizeGroup.getByRole('button', { name: '视觉' })).toHaveAttribute('aria-pressed', 'true');
  await sizeGroup.getByRole('button', { name: '真实大小' }).click();
  await expect(sizeGroup.getByRole('button', { name: '真实大小' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/size=real/);
  await expect(panel).toContainText('真实大小下行星极小');

  // Labels stay in the DOM for selection announcements, but every one is hidden.
  await expect
    .poll(() =>
      page.locator('.m3-probe .m3-label').evaluateAll((els) => els.filter((el) => getComputedStyle(el).display !== 'none').length),
    )
    .toBe(0);

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: '视图选项' })).toHaveCount(0);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();

  // Outside click also dismisses.
  await trigger.click();
  await expect(page.getByRole('dialog', { name: '视图选项' })).toBeVisible();
  await page.locator('.map-frame').click({ position: { x: 1050, y: 320 } });
  await expect(page.getByRole('dialog', { name: '视图选项' })).toHaveCount(0);
});

test('planet size mode is shared between 2D and 3D and restored from the URL', async ({ page }) => {
  await page.goto('/?view=3d&size=real');
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.scene-options-btn')).toHaveClass(/has-indicator/);
  await page.getByRole('button', { name: '视图选项' }).click();
  const panel = page.getByRole('dialog', { name: '视图选项' });
  const sizeGroup = panel.getByRole('group', { name: '星球大小' });
  await expect(sizeGroup.getByRole('button', { name: '真实大小' })).toHaveAttribute('aria-pressed', 'true');
  await sizeGroup.getByRole('button', { name: '视觉' }).click();
  await expect(page).not.toHaveURL(/size=/);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: '2D 轨道图', exact: true }).click();
  await expect(page.locator('.view2d-canvas')).toBeVisible();
  await page.getByRole('button', { name: '视图选项' }).click();
  const panel2 = page.getByRole('dialog', { name: '视图选项' });
  const sizeGroup2 = panel2.getByRole('group', { name: '星球大小' });
  await expect(sizeGroup2.getByRole('button', { name: '视觉' })).toHaveAttribute('aria-pressed', 'true');
  await sizeGroup2.getByRole('button', { name: '真实大小' }).click();
  await expect(page).toHaveURL(/size=real/);
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.locator('.view2d-canvas')).toBeVisible();
  await page.getByRole('button', { name: '视图选项' }).click();
  await expect(
    page
      .getByRole('dialog', { name: '视图选项' })
      .getByRole('group', { name: '星球大小' })
      .getByRole('button', { name: '真实大小' }),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('clicking a planet body enters its system, filters missions, and returns', async ({ page }) => {
  await page.goto('/?view=3d');
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1100);
  await clickBody(page, 'jupiter');
  await expect(page).toHaveURL(/body=jupiter/);
  await expect(page).toHaveURL(/system=jupiter/);
  await expect(page.locator('.view3d')).toHaveAttribute('data-system', 'jupiter');
  await expect(page.locator('.system-nav')).toContainText('木星');
  await expect(page.locator('.system-overlay .mk-anchor[data-moon-id]')).toHaveCount(4);
  await expect(page.locator('.body-filter-chip')).toContainText('行星系 · 木星');
  const names = await page.locator('.mission-row .row-name').allTextContents();
  expect(names).toContain('朱诺号');
  expect(names).toContain('欧罗巴快船');
  expect(names).toHaveLength(4);
  expect(names).not.toContain('旅行者1号');

  await expect(page.locator('.system-back')).toHaveAttribute('aria-label', '返回太阳系');
  await page.locator('.system-back').click();
  await expect(page).not.toHaveURL(/system=/);
  await expect(page.locator('.system-nav')).toHaveCount(0);
  await expect(page).not.toHaveURL(/body=/);
  await expect(page.locator('.mission-row')).toHaveCount(TOTAL_MISSIONS);
});

test('restores the planetary system filter from the URL', async ({ page }) => {
  await page.goto('/?body=mars');
  await expect(page.locator('.body-filter-chip')).toContainText('行星系 · 火星');
  await expect(page.locator('.mission-row')).toHaveCount(MARS_MISSIONS);
  await expect(page).toHaveURL(/body=mars/);
});

test('enters Mars system from its body, focuses Phobos, and steps back with the Apple-style back control', async ({ page }) => {
  await page.goto('/?view=3d');
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1100);
  await clickBody(page, 'mars');
  await expect(page.locator('.view3d')).toHaveAttribute('data-system', 'mars');
  await expect(page.locator('.system-nav-title')).toHaveText('火星');
  await expect(page.locator('.system-overlay .mk-anchor[data-moon-id]')).toHaveCount(2);
  await expect(page.locator('.mission-row')).toHaveCount(MARS_MISSIONS);
  await page.waitForTimeout(900);

  await clickMoon(page, 'phobos');
  await expect(page).toHaveURL(/moon=phobos/);
  await expect(page.locator('.view3d')).toHaveAttribute('data-moon', 'phobos');
  await expect(page.locator('.system-nav-title')).toHaveText('火卫一');
  await expect(page.locator('.system-back')).toHaveAttribute('aria-label', '返回火星');

  await page.locator('.system-back').click();
  await expect(page.locator('.view3d')).not.toHaveAttribute('data-moon', /.+/);
  await expect(page.locator('.system-nav-title')).toHaveText('火星');
  await page.locator('.system-back').click();
  await expect(page.locator('.view3d')).not.toHaveAttribute('data-system', /.+/);
  await expect(page.locator('.system-nav')).toHaveCount(0);
  await expect(page.locator('.mission-row')).toHaveCount(TOTAL_MISSIONS);
});

test('restores planet system and moon focus from the URL in 2D and 3D', async ({ page }) => {
  await page.goto('/?view=3d&system=mars&moon=phobos');
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.view3d')).toHaveAttribute('data-system', 'mars');
  await expect(page.locator('.view3d')).toHaveAttribute('data-moon', 'phobos');
  await expect(page.locator('.system-nav-title')).toHaveText('火卫一');
  await expect(page.locator('.body-filter-chip')).toContainText('行星系 · 火星');

  await page.goto('/?view=2d&system=saturn');
  await expect(page.locator('.view2d-canvas')).toBeVisible();
  await expect(page.locator('.system-nav-title')).toHaveText('土星');
  await expect(page.locator('.body-filter-chip')).toContainText('行星系 · 土星');
});

test('clicking Earth enters the Earth–Moon frame from its body', async ({ page }) => {
  await page.goto('/?view=3d');
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1100);
  await clickBody(page, 'earth');
  await expect(page.locator('.view3d')).toHaveAttribute('data-earth-moon', 'true');
  await expect(page.locator('.system-nav-title')).toHaveText('地月系');
  await expect(page.locator('.mission-row')).toHaveCount(MOON_MISSIONS);

  await page.goto('/?view=3d&frame=earthMoon&moon=moon');
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.view3d')).toHaveAttribute('data-moon', 'moon');
  await expect(page.locator('.system-nav-title')).toHaveText('月球');
  await expect(page.locator('.system-back')).toHaveAttribute('aria-label', '返回地月系');
});

test('true-distance full view fits the planets and offers compressed view for distant probes', async ({ page }) => {
  await page.goto('/?view=3d&scale=true&sel=voyager-1');
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  const notice = page.locator('.out-of-view-float');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('旅行者1号');
  await notice.getByRole('button', { name: '切到压缩距离' }).click();
  await expect(page).not.toHaveURL(/scale=true/);
  await expect(notice).toHaveCount(0);
  await expect(page.locator('.m3-probe.is-sel')).toBeVisible({ timeout: 15_000 });
});

test('sort popover reorders the list and closes after choosing an option', async ({ page }) => {
  await page.goto('/');
  await openList(page);
  const trigger = page.getByRole('button', { name: '排序方式' });
  await trigger.click();
  const panel = page.getByRole('dialog', { name: '排序方式' });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('menuitemradio', { name: '距地距离' })).toHaveAttribute('aria-checked', 'true');
  await panel.getByRole('menuitemradio', { name: '发射时间' }).click();
  await expect(page.getByRole('dialog', { name: '排序方式' })).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page).toHaveURL(/sort=launch/);
  await trigger.click();
  await expect(
    page.getByRole('dialog', { name: '排序方式' }).getByRole('menuitemradio', { name: '发射时间' }),
  ).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: '排序方式' })).toHaveCount(0);
});

test('renders textured solar-system bodies with monochrome probe glyphs', async ({ page }) => {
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
  await expect.poll(() => textureResponses.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(6);
  expect(textureResponses.every((r) => r.status === 200)).toBe(true);
  // Inner-system view only fetches the bodies it can actually show.
  expect(textureResponses.some((r) => /2k_(jupiter|saturn|uranus|neptune|pluto)/.test(r.url))).toBe(false);
  await expect(page.locator('.m3-dot')).toHaveCount(0);
  await expect(page.locator('.m3-body-wrap.sun .m3-label')).toHaveText('太阳');
  const totalMarkers = await page.locator('.m3-probe').count();
  expect(totalMarkers).toBeGreaterThan(20);
  expect(await page.locator('.m3-cluster:visible').count()).toBeGreaterThan(0);
  const visibleMarkers = await page
    .locator('.m3-probe')
    .evaluateAll((els) => els.filter((el) => getComputedStyle(el).visibility !== 'hidden').length);
  expect(visibleMarkers).toBeGreaterThan(0);
  expect(visibleMarkers).toBeLessThan(totalMarkers);
  await expect(page.locator('.m3-probe .m3-glyph')).toHaveCount(totalMarkers);
  await expect(page.locator('.m3-probe.has-model')).toHaveCount(0);
  expect(modelRequests).toEqual([]);
  const inlineStyle = await page.locator('.m3-probe').first().getAttribute('style');
  expect(inlineStyle ?? '').not.toContain('--c');
});

test('keeps line glyphs in the overview and shows the 3D model only in the close-up', async ({ page }) => {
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

  await openMission(page, '旅行者1号', '旅行者1号');
  const selected = page.locator('.m3-probe.is-sel');
  await expect(selected).toHaveAttribute('title', '旅行者1号', { timeout: 15_000 });
  await expect(selected).toHaveCount(1);
  await expect(page.locator('.m3-probe.has-model')).toHaveCount(0);
  await expect(page.locator('.m3-probe .m3-glyph')).toHaveCount(TOTAL_MISSIONS);
  // The GLB is still prefetched after selection, but stays hidden until "近看".
  await expect.poll(() => modelResponses.map((r) => r.url)).toEqual(['voyager.glb']);
  expect(modelResponses[0].status).toBe(200);
  expect(modelResponses[0].origin).toBe(new URL(page.url()).origin);

  const near = page.locator('.view3d-controls button', { hasText: '近看' });
  await expect(near).toBeEnabled();
  await expect(page.locator('.detail-model-btn')).toHaveText(/近看 3D 模型/);
  await near.click();
  await expect(page.locator('.view3d')).toHaveAttribute('data-inspect', 'voyager-1');
  // Model close-up is an isolated studio: map chrome disappears, one way back.
  await expect(page.locator('.detail-panel')).toBeHidden();
  await expect(page.locator('.view3d-controls')).toBeHidden();
  await expect(page.locator('.topbar')).toBeHidden();
  await expect(page.locator('.timebar')).toBeHidden();
  await expect(page.locator('.inspect-hud')).toBeVisible();
  await expect(page.locator('.inspect-caption')).toContainText('旅行者1号');
  await expect(page.locator('.inspect-caption')).toContainText('Voyager 1');
  // Deep-space context: real distance readout and the warm backdrop behind the WebGL canvas.
  await expect(page.locator('.inspect-caption .inspect-fact')).toContainText('距地球');
  await expect(page.locator('.inspect-caption .inspect-fact')).toContainText('距太阳');
  const inspectBackdrop = await page.locator('.view3d').evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(inspectBackdrop).toContain('radial-gradient');
  const back = page.getByRole('button', { name: '返回轨道图' });
  await expect(back).toBeVisible();
  await back.click();
  await expect(page.locator('.view3d')).not.toHaveAttribute('data-inspect', /.+/);
  await expect(page.locator('.inspect-hud')).toHaveCount(0);
  await expect(page.locator('.detail-panel')).toBeVisible();
  await expect(near).toBeVisible();
  await expect(near).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.detail-model-btn')).toHaveText(/近看 3D 模型/);

  await openMission(page, '新视野号', '新视野号');
  await expect(page.locator('.m3-probe.is-sel')).toHaveAttribute('title', '新视野号');
  await expect(page.locator('.m3-probe.has-model')).toHaveCount(0);
  await expect(page.locator('.m3-probe .m3-glyph')).toHaveCount(TOTAL_MISSIONS);
  await expect(near).toBeDisabled();
  await expect(page.locator('.detail-model-btn')).toHaveCount(0);
  expect(modelResponses.every((r) => r.origin === new URL(page.url()).origin)).toBe(true);
  expect(modelResponses.map((r) => r.url)).toEqual(['voyager.glb']);
  expect(errors).toEqual([]);
});

test('marks unmodeled approximate-orbit missions with a dashed glyph in list, summary, dossier and map', async ({ page }) => {
  await page.goto('/?sel=soho');
  await expect(page.locator('.detail-title')).toHaveText('太阳和日球层天文台');
  await expect(page.locator('.summary-flags .mode-chip')).toHaveText(/近似轨道/);
  await expect(page.locator('.summary-flags .mode-chip')).toHaveClass(/is-approx/);

  // Narrative details live in the dossier now.
  await page.locator('.detail-dossier-btn').click();
  await expect(page.locator('.detail-datanote.orbit-note')).toContainText('日地 L1 点');
  await expect(page.locator('.detail-section.coverage-section')).toContainText('近似外推');

  const row = page.locator('.mission-row.is-selected');
  await expect(row).toContainText('≈');
  await expect(row.locator('.row-glyph')).toHaveAttribute('stroke-dasharray', '2.4 2');

  await page.getByRole('button', { name: '3D 轨道图', exact: true }).click();
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  const marker = page.locator('.m3-probe.is-sel');
  await expect(marker).toHaveAttribute('title', 'SOHO', { timeout: 15_000 });
  await expect(marker).toHaveClass(/is-approx/);
  await expect(marker.locator('.m3-glyph')).toHaveAttribute('stroke-dasharray', '2.4 2');
  await expect(marker.locator('.m3-label')).toContainText('≈ SOHO');
});

test('routes a surface mission into its system, shows the Mars map, and opens its surface scene', async ({ page }) => {
  const modelRequests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/models/probes/')) modelRequests.push(r.url().split('/').pop() ?? r.url());
  });
  await page.goto('/?view=3d&sel=perseverance');
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.summary-flags .mode-chip')).toHaveText(/近似轨道/);
  await expect(page.locator('.view3d')).toHaveAttribute('data-system', 'mars');
  await expect(page.locator('.system-nav-title')).toHaveText('火星');
  await expect(page.locator('.detail-title')).toHaveText('毅力号火星车');
  await expect(page.locator('.detail-surface-card')).toContainText('45.22 km');
  await expect(page.locator('.detail-surface-card')).toContainText('截至 2026-10-11');
  // Surface rovers never float in the orbital system view or preload a GLB there.
  await expect(page.locator('.system-overlay [data-probe-id="perseverance"]')).toHaveCount(0);
  await expect(page.locator('.view3d-controls button', { hasText: '近看' })).toBeDisabled();
  await page.waitForTimeout(500);
  expect(modelRequests).toEqual([]);

  await page.getByRole('button', { name: '2D 轨道图', exact: true }).click();
  await expect(page.locator('.surface-map')).toHaveAttribute('data-body', 'mars');
  await expect(page.locator('.surface-popover')).toContainText('毅力号');
  await expect(page.locator('.surface-popover')).toContainText('45.22 km');
  await page.locator('.surface-popover').getByRole('button', { name: '进入地表' }).click();
  await expect(page.locator('.surface-scene canvas')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.surface-hud-title')).toHaveText('毅力号');
  await expect(page.locator('.surface-hud-metrics')).toContainText('45.22 km');
  await expect.poll(() => modelRequests).toContain('perseverance.glb');

  await page.getByRole('button', { name: '返回火星视图' }).click();
  await expect(page.locator('.surface-map')).toHaveAttribute('data-body', 'mars');
  await expect(page.locator('.surface-popover')).toContainText('毅力号');
});

test('clicking probes from the solar overview enters the system they are currently in', async ({ page }) => {
  await page.goto('/?view=3d');
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  await openMission(page, '朱诺号', '朱诺号');
  await expect(page.locator('.view3d')).toHaveAttribute('data-system', 'jupiter', { timeout: 15_000 });
  await expect(page.locator('.system-nav-title')).toHaveText('木星');
  await expect(page.locator('.system-overlay [data-probe-id="juno"] .m3-probe')).toHaveClass(/is-sel/);
  await expect(page.locator('.summary-flags')).toHaveCount(0);
  await expect(page).toHaveURL(/system=jupiter/);
  await expect(page).toHaveURL(/sel=juno/);

  // JUICE is still cruising near Venus, so clicking it leaves the Jupiter system.
  await openMission(page, 'JUICE', 'JUICE');
  await expect(page.locator('.view3d')).not.toHaveAttribute('data-system', /.+/, { timeout: 15_000 });
  await expect(page.locator('.system-nav')).toHaveCount(0);
  await expect(page.locator('.m3-probe.is-sel')).toHaveAttribute('title', 'JUICE');
  await expect(page).not.toHaveURL(/system=/);
});

test('2D switches between a planet orbital view and its flat landing map by selection', async ({ page }) => {
  await page.goto('/?view=2d');
  await expect(page.locator('.view2d-canvas')).toBeVisible();
  await openMission(page, '好奇号', '好奇号');
  await expect(page.locator('.surface-map')).toHaveAttribute('data-body', 'mars');
  await expect(page.locator('.mission-list')).not.toHaveClass(/is-open/);
  await expect(page.locator('.surface-popover')).toContainText('38.07 km');
  await expect(page.locator('.surface-popover')).toContainText('2026-10-11');

  // Switching to another landing pin updates the popover and the detail panel.
  await page.locator('.surface-pin').filter({ hasText: '毅力号' }).click();
  await expect(page.locator('.surface-popover')).toContainText('45.22 km');
  await expect(page.locator('.detail-title')).toHaveText('毅力号火星车');

  // Selecting an orbiter returns 2D to the Mars orbital view.
  await openMission(page, '火星勘测', '火星勘测轨道飞行器');
  await expect(page.locator('.surface-map')).toHaveCount(0);
  await expect(page.locator('.view2d-canvas')).toBeVisible();
  await expect(page.locator('.system-nav-title')).toHaveText('火星');
  await expect(page.locator('.body-filter-chip')).toContainText('行星系 · 火星');

  // Back from the orbital view returns to the solar overview; opening the map
  // again via a surface mission re-enters Mars and restores the landing card.
  await page.locator('.system-back').click();
  await expect(page.locator('.system-nav')).toHaveCount(0);
  await openMission(page, '好奇号', '好奇号');
  await expect(page.locator('.surface-map')).toHaveAttribute('data-body', 'mars');
});

test('drills from the Earth–Moon 2D view into the Moon landing map and switches co-located assets', async ({ page }) => {
  await page.goto('/?view=2d&frame=earthMoon');
  await expect(page.locator('.view2d-canvas')).toBeVisible();
  const list = page.locator('.mission-list');
  if (await list.evaluate((el) => el.classList.contains('is-open'))) {
    await page.locator('.topbar-actions').getByRole('button', { name: /关闭探测器列表/ }).click();
  }
  await expect(list).not.toHaveClass(/is-open/);
  await page.getByRole('button', { name: '打开月球全球平面图' }).click();
  await expect(page.locator('.surface-map')).toHaveAttribute('data-body', 'moon');
  await expect(page.locator('.system-nav-title')).toHaveText('月面');
  await expect(page.locator('.surface-pin')).toHaveCount(2);
  await expect(page.locator('.surface-pin').filter({ hasText: '嫦娥三号' })).toBeVisible();
  await expect(page.locator('.surface-pin').filter({ hasText: '嫦娥四号 / 玉兔二号' })).toBeVisible();

  await page.locator('.surface-pin').filter({ hasText: '嫦娥三号' }).click();
  await expect(page.locator('.surface-popover')).toContainText('嫦娥三号');
  await expect(page.locator('.surface-popover')).toContainText('44.13°N · 19.50°W');
  await expect(page.locator('.surface-popover')).toContainText('无行驶里程');
  await expect(page.locator('.surface-popover').getByRole('button', { name: '进入地表' })).toHaveCount(0);

  await page.locator('.surface-pin').filter({ hasText: '嫦娥四号 / 玉兔二号' }).click();
  await expect(page.locator('.surface-popover')).toContainText('嫦娥四号');
  await expect(page.locator('.surface-popover')).toContainText('45.44°S · 177.60°E');
  await page.locator('.surface-popover').getByRole('button', { name: /玉兔二号/ }).click();
  await expect(page.locator('.surface-popover')).toContainText('玉兔二号');
  await expect(page.locator('.surface-popover')).toContainText('1.69 km');
  await expect(page.locator('.surface-popover')).toContainText('截至 2025-12');

  await page.locator('.system-back').click();
  await expect(page.locator('.surface-map')).toHaveCount(0);
  await expect(page.locator('.view2d-canvas')).toBeVisible();
  await expect(page.locator('.system-nav-title')).toHaveText('地月系');
});

test('deep links to a surface mission or surface scene normalize to the Mars landing map', async ({ page }) => {
  await page.goto('/?sel=change-3&view=2d');
  await expect(page.locator('.surface-map')).toHaveAttribute('data-body', 'moon');
  await expect(page.locator('.surface-popover')).toContainText('嫦娥三号');
  await expect(page.locator('.detail-title')).toHaveText('嫦娥三号着陆器');
  await expect(page.locator('.app')).toHaveClass(/has-detail/);

  await page.goto('/?scene=curiosity');
  await expect(page.locator('.surface-scene canvas')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.surface-hud-title')).toHaveText('好奇号');
  await page.getByRole('button', { name: '返回火星视图' }).click();
  await expect(page.locator('.surface-map')).toHaveAttribute('data-body', 'mars');
  await expect(page.locator('.surface-popover')).toContainText('好奇号');
});

test('shows approximate lunar missions in the Earth–Moon frame', async ({ page }) => {
  await page.goto('/?frame=earthMoon&sel=chandrayaan-2');
  await expect(page.locator('.detail-title')).toHaveText('月船二号轨道器');
  await expect(page.locator('.summary-flags .mode-chip')).toHaveText(/近似轨道/);
  await expect(page.locator('.summary-value')).toHaveText(/km/);
  await page.getByRole('button', { name: '3D 轨道图', exact: true }).click();
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.m3-probe.is-sel')).toHaveClass(/is-approx/, { timeout: 15_000 });
  await expect(page.locator('.mk-local.moon')).toContainText('≈ 月船二号');
});

test('opens the Earth–Moon frame, selects LRO, and renders it in 2D and 3D', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '地月系', exact: true }).click();
  await expect(page.locator('.app.frame-earth-moon')).toBeVisible();
  await page.getByRole('button', { name: '视图选项' }).click();
  await expect(page.getByRole('dialog', { name: '视图选项' })).toContainText('地月系按真实距离与半径比显示');
  await expect(page.locator('.pop-segmented')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await openMission(page, '月球勘测', '月球勘测轨道飞行器');
  await expect(page.locator('.detail-title')).toHaveText('月球勘测轨道飞行器');
  const distanceText = await page.locator('.summary-value').innerText();
  const km = Number(distanceText.replace(/[^\d]/g, ''));
  expect(km).toBeGreaterThan(340_000);
  expect(km).toBeLessThan(420_000);
  await expect(page).toHaveURL(/frame=earthMoon/);
  await expect(page).toHaveURL(/sel=lro/);

  await page.getByRole('button', { name: '3D 轨道图', exact: true }).click();
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.m3-probe.is-sel')).toHaveAttribute('title', 'LRO', { timeout: 15_000 });
  await expect(page.locator('.m3-probe.is-sel .m3-glyph')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.m3-probe.has-model')).toHaveCount(0);
  await expect(page.locator('.mk-local.moon')).toContainText('月球', { timeout: 15_000 });
  await expect(page.locator('.mk-local.earth')).toContainText('地球');
  await expect(page.locator('.detail-title')).toHaveText('月球勘测轨道飞行器');
});

test('routes LRO into the Earth–Moon frame with its 3D model available', async ({ page }) => {
  const modelRequests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/models/probes/')) modelRequests.push(r.url().split('/').pop() ?? r.url());
  });
  await page.goto('/?view=3d&sel=lro');
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.app')).toHaveClass(/frame-earth-moon/);
  await expect(page.locator('.view3d')).toHaveAttribute('data-earth-moon', 'true');
  await expect(page.locator('.system-nav-title')).toHaveText('地月系');
  const marker = page.locator('.m3-probe.is-sel');
  await expect(marker).toHaveAttribute('title', 'LRO', { timeout: 15_000 });
  await expect(marker).not.toHaveClass(/has-model/);
  await expect(marker.locator('.m3-glyph')).toBeVisible();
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
  await expect(page.locator('.timebar .mode-chip')).toHaveCount(0);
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
  await expect(page.locator('.summary-flags .mode-chip')).toHaveText('无星历');
  await expect(page.locator('.summary-notice')).toContainText(dateInShanghai(HERA_COVERAGE_END));
  await expect(page.locator('.summary-notice')).toContainText('不做无依据的外推');
  await expect(page.locator('.summary-value')).toHaveText('—');
  for (const v of await page.locator('.summary-metric-value').allInnerTexts()) expect(v.trim()).toBe('—');
  await expect(page.locator('.mission-row').filter({ hasText: '赫拉号' })).toContainText('无星历');
  await expect(page.locator('.timebar .mode-chip')).toHaveText('未来预测');
});

test('opens the data notes dialog and closes it with Escape', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '数据说明' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: '数据、精度与比例说明' })).toBeVisible();
  await expect(dialog).toContainText('Deep Space Tracking & Records');
  await expect(dialog).toContainText('JPL Horizons System');
  await expect(dialog).toContainText('赫拉号');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('filters by category, searches, and clears filters from the chips', async ({ page }) => {
  await page.goto('/');
  await openList(page);
  await page.locator('.filter-chips .chip').filter({ hasText: '火星' }).click();
  await expect(page.locator('.mission-row')).toHaveCount(MARS_MISSIONS);
  await expect(page.locator('.list-count')).toHaveText(`${MARS_MISSIONS}/${TOTAL_MISSIONS}`);
  await expect(page).toHaveURL(/cat=mars/);
  await expect(page.locator('.mission-row').filter({ hasText: '希望号' })).toBeVisible();

  await page.locator('.filter-chips .chip').filter({ hasText: '全部' }).click();
  await expect(page.locator('.mission-row')).toHaveCount(TOTAL_MISSIONS);
  await expect(page.locator('.list-count')).toHaveText(String(TOTAL_MISSIONS));
  await expect(page).not.toHaveURL(/cat=mars/);

  await page.getByRole('searchbox', { name: '搜索探测器、目标或机构' }).fill('不存在的探测器');
  await expect(page.locator('.mission-row')).toHaveCount(0);
  await expect(page.locator('.list-empty')).toContainText('没有符合条件的探测器');
  await page.locator('.list-empty .link-btn').click();
  await expect(page.locator('.mission-row')).toHaveCount(TOTAL_MISSIONS);
});

test('keeps glass on chrome only, with solid content panels and no ambient wallpaper', async ({ page }) => {
  await page.goto('/?sel=voyager-1');
  await expect(page.locator('.detail-panel')).toBeVisible();
  const backdrop = (sel: string) =>
    page.locator(sel).evaluate((el) => getComputedStyle(el).backdropFilter);
  const backgroundImage = (sel: string) =>
    page.locator(sel).evaluate((el) => getComputedStyle(el).backgroundImage);
  const pseudo = (sel: string, p: '::before' | '::after') =>
    page.locator(sel).evaluate(
      (el, pseudo) => {
        const cs = getComputedStyle(el, pseudo);
        return { content: cs.content, background: cs.backgroundImage };
      },
      p,
    );

  // The colored drifting light field is gone; the canvas is simply near-black.
  const ambient = await page.locator('.map-frame').evaluate((el) => {
    const cs = getComputedStyle(el, '::before');
    return { content: cs.content, animation: cs.animationName };
  });
  expect(ambient.content).toBe('none');
  expect(ambient.animation).not.toContain('ambientDrift');

  // Chrome is the only translucent layer, and its highlight layer is there.
  for (const sel of ['.scene-pill', '.topbar-actions', '.timebar', '.zoom-controls']) {
    expect(await backdrop(sel), sel).not.toBe('none');
  }
  expect(await backdrop('.scene-pill')).toContain('saturate');
  const rim = await pseudo('.scene-pill', '::before');
  expect(rim.content).not.toBe('none');
  expect(rim.background).not.toBe('none');

  // Content is opaque: no blur, no specular layer, no glass on glass.
  for (const sel of ['.detail-panel', '.mission-list']) {
    expect(await backdrop(sel), sel).toBe('none');
  }
  await expect(page.locator('.detail-panel')).toHaveClass(/panel-surface/);
  expect(await backgroundImage('.detail-panel')).toBe('none');

  await openList(page);
  await expect(page.locator('.mission-list')).toHaveClass(/panel-surface/);
  expect(await backgroundImage('.mission-list')).toBe('none');

  await page.getByRole('button', { name: '排序方式' }).click();
  await expect(page.getByRole('dialog', { name: '排序方式' })).toBeVisible();
  await expect(page.locator('.popover-panel')).toHaveClass(/panel-surface/);
  expect(await backdrop('.popover-panel')).toBe('none');
  expect(await backgroundImage('.popover-panel')).toBe('none');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: '数据说明' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.locator('.about-modal')).toHaveClass(/panel-surface/);
  expect(await backdrop('.about-modal')).toBe('none');
  expect(await backgroundImage('.about-modal')).toBe('none');
  await page.keyboard.press('Escape');
  await expect(page.locator('.control-glass, .content-surface, .elevated-surface, .btn-glass')).toHaveCount(0);
});

test('drives the chrome rim from the Sun instead of the pointer, and turns it off without a Sun', async ({ page }) => {
  await page.goto('/');
  const pill = page.locator('.scene-pill');
  await expect
    .poll(() => pill.evaluate((el) => Number(el.style.getPropertyValue('--sun-light'))))
    .toBeGreaterThan(0.5);
  // Let the layout settle (open index + safe-area shift) before sampling the Sun signal.
  await page.waitForTimeout(700);
  const before = await pill.evaluate((el) => ({
    x: el.style.getPropertyValue('--sun-x'),
    y: el.style.getPropertyValue('--sun-y'),
    light: el.style.getPropertyValue('--sun-light'),
    angle: el.style.getPropertyValue('--sun-angle'),
  }));
  expect(before.x).toMatch(/%$/);
  expect(before.y).toMatch(/%$/);
  expect(before.angle).toMatch(/deg$/);

  // Moving the pointer must not create the old screen-blended sheen or change the Sun light.
  const box = await pill.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width * 0.7, box!.y + box!.height * 0.4);
  await page.mouse.move(40, 320);
  await page.waitForTimeout(120);
  expect(await pill.evaluate((el) => el.style.getPropertyValue('--sheen-o'))).toBe('');
  expect(
    await pill.evaluate((el) => ({
      x: el.style.getPropertyValue('--sun-x'),
      y: el.style.getPropertyValue('--sun-y'),
      light: el.style.getPropertyValue('--sun-light'),
      angle: el.style.getPropertyValue('--sun-angle'),
    })),
  ).toEqual(before);
  // The rendered rim uses that direction and is on while the Sun is visible.
  const rimOpacity = await pill.evaluate((el) => Number(getComputedStyle(el, '::before').opacity));
  expect(rimOpacity).toBeGreaterThan(0.5);
  expect(await pill.evaluate((el) => getComputedStyle(el, '::before').backgroundImage)).toContain('linear-gradient');

  // The Earth–Moon frame does not show the Sun, so the rim goes dark.
  await page.getByRole('button', { name: '地月系', exact: true }).click();
  await expect.poll(() => pill.evaluate((el) => el.style.getPropertyValue('--sun-light'))).toBe('0');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(100);
  expect(await pill.evaluate((el) => el.style.getPropertyValue('--sheen-o'))).toBe('');
  const animation = await page.locator('.map-frame').evaluate((el) => getComputedStyle(el, '::before').animationName);
  expect(animation).toBe('none');
});

test.describe('compact desktop', () => {
  test.use({ viewport: { width: 941, height: 700 } });

  test('keeps the selected 3D probe clear of the inspector and top controls', async ({ page }) => {
    await page.goto('/?view=3d&sel=voyager-1');
    await expect(page.locator('.m3-probe.is-sel')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.m3-probe.is-sel .m3-glyph')).toBeVisible();
    // Let the safe-area view offset settle.
    await page.waitForTimeout(800);
    const box = async (sel: string) => {
      const b = await page.locator(sel).boundingBox();
      expect(b, sel).not.toBeNull();
      return b!;
    };
    const probe = await box('.m3-probe.is-sel');
    const detail = await box('.detail-panel');
    const timebar = await box('.timebar');
    const scene = await box('.scene-pill');
    const brand = await box('.brand');
    const actions = await box('.topbar-actions');
    const overlaps = (a: typeof probe, b: typeof probe) =>
      !(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);

    expect(overlaps(probe, detail)).toBe(false);
    expect(overlaps(probe, timebar)).toBe(false);
    expect(overlaps(probe, scene)).toBe(false);
    expect(overlaps(probe, brand)).toBe(false);
    expect(overlaps(probe, actions)).toBe(false);
    expect(probe.x).toBeGreaterThanOrEqual(0);
    expect(probe.y).toBeGreaterThanOrEqual(0);
    expect(probe.x + probe.width).toBeLessThanOrEqual(941);
    expect(probe.y + probe.height).toBeLessThanOrEqual(700);
    expect(brand.x + brand.width).toBeLessThan(scene.x);
    expect(scene.x + scene.width).toBeLessThan(actions.x);
    expect(actions.x + actions.width).toBeLessThanOrEqual(941);
  });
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

  // The Mars surface scene degrades to data + explanation without WebGL.
  await page.goto(`${baseURL}/?scene=curiosity`);
  await expect(page.locator('.surface-scene')).toHaveClass(/is-fallback/);
  await expect(page.locator('.surface-hud-error')).toContainText('WebGL');
  await expect(page.locator('.surface-hud-title')).toHaveText('好奇号');
  await page.getByRole('button', { name: '返回火星视图' }).click();
  await expect(page.locator('.surface-map')).toHaveAttribute('data-body', 'mars');
  await context.close();
});

test('desktop time bar shows five dates, a speed menu opens upward, and speed changes', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.timeline-ticks span')).toHaveCount(3);
  await expect(page.locator('.timeline-labels span')).toHaveCount(2);
  await expect(page.locator('.timeline-ticks')).toBeVisible();
  await page.getByRole('button', { name: '回放速度' }).click();
  const menu = page.getByRole('dialog', { name: '回放速度' });
  await expect(menu).toBeVisible();
  const bar = (await page.locator('.timebar').boundingBox())!;
  const panel = (await menu.boundingBox())!;
  expect(panel.y + panel.height).toBeLessThanOrEqual(bar.y + bar.height);
  await menu.getByRole('menuitemradio', { name: '3 天/秒' }).click();
  await expect(menu).toHaveCount(0);
  await expect(page.locator('.speed-btn')).toContainText('3 天/秒');
});

test('clicks a dense 2D cluster to zoom in until its probes separate', async ({ page }) => {
  await page.goto('/');
  const canvas = page.locator('.view2d-canvas');
  await expect.poll(async () => ((await canvas.getAttribute('data-clusters')) ?? '').trim().length).toBeGreaterThan(0);
  // Let the initial inspector safe-shift animation and first sprite bakes settle;
  // cluster coordinates move with that animation and a click at a stale point
  // can land on the nearby planet instead of the badge.
  await page.waitForTimeout(900);
  const clusters = ((await canvas.getAttribute('data-clusters')) ?? '').trim();
  expect(clusters.length).toBeGreaterThan(0);
  const zoomK = () =>
    canvas.evaluate((c) => ((c as unknown as { __zoom?: { k: number } }).__zoom?.k ?? 1));
  await expect.poll(zoomK).toBeCloseTo(1, 5);
  const first = clusters.split(/\s+/)[0].split(',').map(Number);
  await canvas.click({ position: { x: first[0], y: first[1] } });
  await expect.poll(zoomK).toBeGreaterThan(2);
  await expect(page.locator('.detail-panel')).toHaveCount(0);
});

test('clusters crowded 3D probes, zooms on click, and honours the probe-label switch', async ({ page }) => {
  await page.goto('/?view=3d');
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  // Let the opening camera lerp settle so the projected cluster hit targets stop moving.
  await page.waitForTimeout(1100);
  const clusters = page.locator('.m3-cluster:visible');
  await expect(clusters.first()).toBeVisible({ timeout: 15_000 });
  const aria = await clusters.first().getAttribute('aria-label');
  expect(aria).toMatch(/\d+ 个探测器，点击放大/);
  const visibleLabels = () =>
    page.locator('.m3-probe .m3-label').evaluateAll((els) => els.filter((el) => getComputedStyle(el).display !== 'none').length);
  // Overview stays calm: no labels for unselected probes.
  await expect.poll(visibleLabels).toBe(0);
  await clusters.first().click();
  await page.waitForTimeout(900);
  await expect.poll(visibleLabels).toBeGreaterThan(0);

  const trigger = page.getByRole('button', { name: '视图选项' });
  await trigger.click();
  const labelsSwitch = page.getByRole('dialog', { name: '视图选项' }).getByRole('switch', { name: '探测器标签' });
  await labelsSwitch.click();
  await expect.poll(visibleLabels).toBe(0);
  await labelsSwitch.click();
  await expect.poll(visibleLabels).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
});

test('clicking the DSTR wordmark returns home and resets the 2D zoom', async ({ page }) => {
  await page.goto('/?view=3d&sel=voyager-1');
  await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
  await page.locator('.brand-home').click();
  await expect(page.locator('.app')).toHaveClass(/view-2d/);
  await expect(page.locator('.app')).toHaveClass(/frame-solar/);
  await expect(page.locator('.detail-panel')).toHaveCount(0);
  await expect(page).not.toHaveURL(/sel=|view=3d/);
  const canvas = page.locator('.view2d-canvas');
  const zoomK = () =>
    canvas.evaluate((c) => ((c as unknown as { __zoom?: { k: number } }).__zoom?.k ?? 1));
  await expect.poll(zoomK).toBeCloseTo(1, 5);
  await page.getByRole('button', { name: '放大', exact: true }).click();
  await expect.poll(zoomK).toBeGreaterThan(1.3);
  await page.locator('.brand-home').click();
  await expect.poll(zoomK).toBeCloseTo(1, 5);
});

test.describe('mobile layout', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('fits the viewport, opens the probe drawer, and shows summary + dossier sheets', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.app.view-2d')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.getByRole('button', { name: '打开探测器列表' })).toBeVisible();
    await expect(page.locator('.mission-list')).not.toHaveClass(/is-open/);
    await expect(page.locator('.mission-list')).toBeHidden();
    await expect(page.locator('.detail-panel')).toHaveCount(0);
    // Phones hide the middle ticks but keep the start/end dates readable.
    await expect(page.locator('.timeline-ticks')).toBeHidden();
    await expect(page.locator('.timeline-labels')).toBeVisible();
    await expect(page.locator('.timeline-labels')).toContainText(/\d{2}\.\d{2} \d{2}:\d{2}/);

    await openList(page);
    await expect(page.locator('.mission-row')).toHaveCount(TOTAL_MISSIONS);
    await page.getByRole('searchbox', { name: '搜索探测器、目标或机构' }).fill('月球勘测');
    await page.locator('.mission-row').filter({ hasText: '月球勘测轨道飞行器' }).click();
    await expect(page.locator('.mission-list')).not.toHaveClass(/is-open/);
    await expect(page.locator('.detail-panel')).toBeVisible();
    await expect(page.locator('.detail-panel')).toHaveClass(/is-summary/);
    await expect(page.locator('.detail-title')).toHaveText('月球勘测轨道飞行器');

    await expect(page.locator('.detail-panel')).toBeFocused();
    const summary = await page.locator('.detail-panel').boundingBox();
    await page.locator('.detail-dossier-btn').click();
    await expect(page.locator('.detail-panel')).toHaveClass(/is-dossier/);
    await expect(page.locator('.dossier-back')).toBeFocused();
    await expect
      .poll(async () => (await page.locator('.detail-panel').boundingBox())!.height)
      .toBeGreaterThan(844 * 0.75);
    const dossier = await page.locator('.detail-panel').boundingBox();
    expect(dossier!.height).toBeGreaterThan(summary!.height);
    await page.getByRole('button', { name: '返回摘要' }).click();
    await expect(page.locator('.detail-panel')).toHaveClass(/is-summary/);
    await expect(page.locator('.detail-dossier-btn')).toBeFocused();

    await page.getByRole('button', { name: '关闭详情面板' }).click();
    await expect(page.locator('.detail-panel')).toHaveCount(0);

    await page.getByRole('button', { name: '3D 轨道图', exact: true }).click();
    await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.view3d-controls')).toBeVisible();
  });

  test('uses the DSTR wordmark and keeps the probe action labelled', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.brand-name')).toBeVisible();
    await expect(page.locator('.brand-name')).toHaveText('DSTR');
    await expect(page.locator('.brand-home')).toHaveAttribute('aria-label', 'DSTR · 回到初始视图');
    await expect(page.locator('.brand-full')).toHaveCount(0);
    const label = page.locator('.topbar-actions .top-action-label');
    await expect(label).toBeVisible();
    await expect(label).toHaveText('探测器');
    await expect(page.locator('.topbar-actions .top-action-count')).toBeHidden();
    const sizes = await page.evaluate(() =>
      ['.topbar-actions .top-action', '.scene-pill .segmented button', '.play-btn', '.zoom-controls button']
        .map((sel) => {
          const r = document.querySelector(sel)!.getBoundingClientRect();
          return { sel, w: Math.round(r.width), h: Math.round(r.height) };
        }),
    );
    for (const s of sizes) {
      expect(s.h, s.sel).toBeGreaterThanOrEqual(44);
      expect(s.w, s.sel).toBeGreaterThanOrEqual(44);
    }
  });

  test('opens the data notes dialog from the floating top bar', async ({ page }) => {
    await page.goto('/');
    const trigger = page.getByRole('button', { name: '数据说明' });
    await trigger.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Deep Space Tracking & Records');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('traps focus in the data notes dialog and restores it to the trigger', async ({ page }) => {
    await page.goto('/');
    const trigger = page.getByRole('button', { name: '数据说明' });
    await trigger.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: '关闭数据说明' })).toBeFocused();
    // Background is inert while the dialog is open.
    expect(await page.locator('.topbar').evaluate((el) => (el as HTMLElement).inert)).toBe(true);
    expect(await page.locator('.workspace').evaluate((el) => (el as HTMLElement).inert)).toBe(true);
    // Shift+Tab wraps to the last focusable control inside the dialog.
    await page.keyboard.press('Shift+Tab');
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    const wrapped = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.textContent?.trim() ?? '');
    expect(wrapped).toContain('知道了');
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: '关闭数据说明' })).toBeFocused();
    // Repeated Tab never escapes the dialog.
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    expect(await page.locator('.topbar').evaluate((el) => (el as HTMLElement).inert)).toBe(false);
  });

  test('loads bundled 1k textures on phones', async ({ page }) => {
    const textureRequests: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/textures/')) textureRequests.push(r.url().split('/').pop() ?? r.url());
    });
    await page.goto('/?view=3d&preset=inner');
    await expect(page.locator('.view3d canvas')).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => textureRequests.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(6);
    expect(textureRequests.every((name) => name.startsWith('1k_'))).toBe(true);
    expect(textureRequests.some((name) => /jupiter|saturn|pluto/.test(name))).toBe(false);
  });

  test('shows the Mars landing card in the detail sheet and opens the surface scene on a phone', async ({ page }) => {
    await page.goto('/?view=2d&sel=curiosity');
    await expect(page.locator('.surface-map')).toHaveAttribute('data-body', 'mars');
    await expect(page.locator('.surface-popover')).toBeHidden();
    await expect(page.locator('.detail-surface-card')).toContainText('38.07 km');
    await expect(page.locator('.detail-surface-card')).toContainText('截至 2026-10-11');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    await page.locator('.detail-panel .detail-model-btn').click();
    await expect(page.locator('.surface-scene canvas')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.surface-hud-title')).toHaveText('好奇号');
    await expect(page.locator('.surface-hud-metrics')).toContainText('38.07 km');
    const sceneOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(sceneOverflow).toBeLessThanOrEqual(0);
    expect(await page.locator('.surface-scene').evaluate((el) => el.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);

    await page.getByRole('button', { name: '返回火星视图' }).click();
    await expect(page.locator('.surface-map')).toBeVisible();
    await expect(page.locator('.detail-panel')).toBeVisible();
  });

  test('opens and leaves a 3D model close-up from the detail sheet', async ({ page }) => {
    await page.goto('/?view=3d&sel=jwst');
    await expect(page.locator('.m3-probe.is-sel')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.m3-probe.is-sel .m3-glyph')).toBeVisible();
    const detailButton = page.locator('.detail-model-btn');
    await expect(detailButton).toBeVisible();
    await expect(detailButton).toHaveText(/近看 3D 模型/);
    await detailButton.click();

    await expect(page.locator('.view3d')).toHaveAttribute('data-inspect', 'jwst');
    await expect(page.locator('.detail-panel')).toBeHidden();
    await expect(page.locator('.view3d-controls')).toBeHidden();
    await expect(page.locator('.inspect-hud')).toBeVisible();

    await page.getByRole('button', { name: '返回轨道图' }).click();
    await expect(page.locator('.view3d')).not.toHaveAttribute('data-inspect', /.+/);
    await expect(page.locator('.inspect-hud')).toHaveCount(0);
    await expect(page.locator('.detail-panel')).toBeVisible();
    await expect(page.locator('.detail-model-btn')).toHaveText(/近看 3D 模型/);
  });
});

test.describe('360px layout', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test('keeps the top row and control capsule on one line with clear map controls', async ({ page }) => {
    await page.goto('/');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    const rect = async (sel: string) => {
      const b = await page.locator(sel).boundingBox();
      expect(b, sel).not.toBeNull();
      return b!;
    };
    const brand = await rect('.brand');
    const actions = await rect('.topbar-actions');
    expect(Math.abs(brand.y - actions.y)).toBeLessThan(2);
    expect(brand.x + brand.width).toBeLessThan(actions.x);
    expect(actions.x + actions.width).toBeLessThanOrEqual(360);
    expect(brand.height).toBeGreaterThanOrEqual(44);
    expect(actions.height).toBeGreaterThanOrEqual(44);
    await expect(page.locator('.brand-name')).toHaveText('DSTR');

    const scene = await rect('.scene-pill');
    expect(scene.height).toBeLessThanOrEqual(44);
    expect(scene.x).toBeGreaterThanOrEqual(0);
    expect(scene.x + scene.width).toBeLessThanOrEqual(360);
    await expect(page.locator('.scene-toolbar .view-segmented')).toBeVisible();
    const segmented = await page.locator('.scene-pill .segmented button').evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { w: r.width, h: r.height };
      }),
    );
    for (const b of segmented) {
      expect(b.w).toBeGreaterThanOrEqual(44);
      expect(b.h).toBeGreaterThanOrEqual(44);
    }
    for (const sel of ['.play-btn', '.live-btn', '.zoom-controls button', '.scene-options-btn']) {
      const b = await page.locator(sel).first().boundingBox();
      expect(b, sel).not.toBeNull();
      expect(b!.height, sel).toBeGreaterThanOrEqual(44);
      expect(b!.width, sel).toBeGreaterThanOrEqual(44);
    }

    const zoom = await rect('.zoom-controls');
    const timebar = await rect('.timebar');
    expect(zoom.y + zoom.height).toBeLessThanOrEqual(timebar.y - 4);

    await page.getByRole('button', { name: '视图选项' }).click();
    const pop = await rect('.popover-panel');
    expect(pop.x).toBeGreaterThanOrEqual(0);
    expect(pop.x + pop.width).toBeLessThanOrEqual(360);
    expect(pop.y).toBeGreaterThanOrEqual(0);
    expect(pop.y + pop.height).toBeLessThanOrEqual(800);
    await page.keyboard.press('Escape');

    await openList(page);
    await expect(page.locator('.mission-list')).toBeVisible();
    const list = await rect('.mission-list');
    expect(list.x).toBe(0);
    expect(list.width).toBeCloseTo(360, 0);
    const chips = await rect('.filter-chips');
    const chipBox = await page.locator('.chip').first().boundingBox();
    expect(chipBox).not.toBeNull();
    const chip = chipBox!;
    expect(chips.height).toBeGreaterThanOrEqual(chip.height);
    const firstRowBox = await page.locator('.mission-row').first().boundingBox();
    expect(firstRowBox).not.toBeNull();
    const firstRow = firstRowBox!;
    expect(firstRow.height).toBeGreaterThanOrEqual(48);
    const close = await rect('.list-close');
    expect(close.width).toBeGreaterThanOrEqual(44);
    expect(close.height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press('Escape');
    await expect(page.locator('.mission-list')).toBeHidden();
    await expect(page.getByRole('button', { name: '打开探测器列表' })).toBeFocused();
  });
});
