import { randomBytes } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

const RELAYS = /drand/;

/** 假信标：避免测试依赖外网，也不打扰公共服务。 */
async function beaconOnline(page: Page) {
  await page.route(RELAYS, (route) => {
    const tail = route.request().url().split("/").at(-1) ?? "";
    const latest = Math.floor((Date.now() / 1000 - 1692803367) / 3) + 1;
    const round = tail === "latest" ? latest : Number(tail);
    return route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { round, randomness: randomBytes(32).toString("hex") },
    });
  });
}

const altar = (page: Page) => page.locator("#altar");
const phase = (page: Page, name: string) =>
  expect(altar(page)).toHaveAttribute("data-phase", name, { timeout: 25_000 });

async function open(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await phase(page, "rest");
  return errors;
}

async function expectRevealed(page: Page, witnessed: boolean) {
  await phase(page, "reveal");
  const bit = await altar(page).getAttribute("data-bit");
  expect(bit).toMatch(/^[01]$/);
  await expect(altar(page)).toHaveAttribute("data-witnessed", String(witnessed));
  await expect(page.locator("#status")).toHaveText(bit ?? "");
  await expect(page.locator("link[rel=icon]")).toHaveAttribute("href", new RegExp(`${bit}\\.svg$`));
}

/** 除了给读屏器的播报，页面上不能有任何文字。 */
async function expectWordless(page: Page) {
  await expect(altar(page)).toHaveText("");
  const visible = await page.evaluate(() =>
    [...document.body.children]
      .filter((e) => e.id !== "status" && !["SCRIPT", "STYLE"].includes(e.tagName))
      .map((e) => e.textContent ?? "")
      .join("")
      .trim(),
  );
  expect(visible).toBe("");
  expect((await page.title()).replace(/[\s\u2800]/g, "")).toBe("");
  const status = await page.locator("#status").evaluate((e) => getComputedStyle(e).clipPath);
  expect(status).toBe("inset(50%)");
}

test("按住、松开、揭晓，然后再来一次；全程没有文字", async ({ page }) => {
  await beaconOnline(page);
  const errors = await open(page);
  for (let i = 0; i < 2; i++) {
    await expectWordless(page);
    await page.mouse.move(300, 300);
    await page.mouse.down();
    await phase(page, "gather");
    await page.mouse.move(305, 298, { steps: 4 });
    await page.mouse.up();
    await phase(page, "aloft");
    await expectRevealed(page, true);
    await expectWordless(page);
  }
  expect(errors).toEqual([]);
});

test("信标不可达时，硬币仍会落下", async ({ page }) => {
  await page.route(RELAYS, (route) => route.abort());
  await open(page);
  await page.mouse.click(200, 200);
  await expectRevealed(page, false);
});

test("键盘可用", async ({ page }) => {
  await beaconOnline(page);
  await open(page);
  await page.keyboard.down("Space");
  await phase(page, "gather");
  await page.keyboard.up("Space");
  await expectRevealed(page, true);
});

test("读屏器式的 click 可用", async ({ page }) => {
  await beaconOnline(page);
  await open(page);
  await altar(page).evaluate((e) => (e as HTMLElement).click());
  await expectRevealed(page, true);
});

test("没有 WebGL2 时改用 CSS 舞台", async ({ page }) => {
  await beaconOnline(page);
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  const errors = await open(page);
  await expect(page.locator(".css-stage")).toBeVisible();
  await page.mouse.click(200, 200);
  await expectRevealed(page, true);
  // 朝上的面必须与结果一致
  const bit = await altar(page).getAttribute("data-bit");
  const up = await page
    .locator(".css-stage .coin")
    .evaluate((e) => Math.sign(new DOMMatrix(getComputedStyle(e).transform).m33));
  expect(up).toBe(bit === "1" ? 1 : -1);
  expect(errors).toEqual([]);
});

test.describe("触摸", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test("轻点即可", async ({ page }) => {
    await beaconOnline(page);
    await open(page);
    await page.touchscreen.tap(195, 420);
    await expectRevealed(page, true);
  });
});

for (const [width, height] of [
  [240, 320],
  [320, 568],
  [844, 390],
  [1024, 1366],
  [2560, 1080],
] as const) {
  test(`铺满且不溢出 ${width}×${height}`, async ({ page }) => {
    await beaconOnline(page);
    await page.setViewportSize({ width, height });
    await open(page);
    const box = await page.locator("canvas").boundingBox();
    expect(box).toEqual({ x: 0, y: 0, width, height });
    const overflow = await page.evaluate(() => {
      const { scrollWidth, scrollHeight } = document.documentElement;
      return [scrollWidth - innerWidth, scrollHeight - innerHeight];
    });
    expect(Math.max(...overflow)).toBeLessThanOrEqual(0);
  });
}
