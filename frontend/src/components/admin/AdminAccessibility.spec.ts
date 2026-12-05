import { expect, test } from "@playwright/test";

const baseUrl = process.env.TEST_BASE_URL || "http://localhost:3000";

test.setTimeout(60000);

test("mascot is keyboard operable and respects reduced motion", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.route("**/api/**", (route) => route.fulfill({ json: { success: true, data: [] } }));
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  const mascot = page.getByRole("button", { name: "Give Tozy a friendly high-five" });
  await expect(mascot).toHaveAttribute("type", "button");
  await mascot.focus();
  await page.keyboard.press("Space");
  await expect(page.locator(".tozy-mascot .animate-bounce")).toBeVisible();
  for (const selector of [".animate-tozy-float", ".animate-tozy-wing-left", ".animate-tozy-wing-right", ".animate-tozy-sparkle", ".animate-tozy-glow", ".animate-bounce"]) {
    await expect(page.locator(`.tozy-mascot ${selector}`).first()).toHaveCSS("animation-name", "none");
  }
  await context.close();
});

test("keyboard users can open a hub row and use its modal", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("lms_token", "test-token");
    localStorage.setItem("lms_user", JSON.stringify({
      id: "admin", role: "ADMIN", firstName: "Test", lastName: "Admin",
      email: "admin@example.invalid", schoolId: "test-school",
    }));
  });
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/admin/staff") {
      await route.fulfill({ json: { success: true, data: [
        { id: "teacher-1", role: "teacher", name: "Test Teacher", schoolId: "test-school", status: "active", subjects: ["Math"] },
      ] } });
    } else {
      await route.fulfill({ json: { success: true, data: path === "/api/admin/students" ? [] : null } });
    }
  });
  await page.goto(`${baseUrl}/?portal=admin&view=connect_admin`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Teacher hubs" }).click();
  const trigger = page.getByRole("button", { name: "View Test Teacher subscribers" });
  await trigger.focus();
  await page.keyboard.press("Enter");

  const dialog = page.getByRole("dialog", { name: "Test Teacher subscribers" });
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  await expect(dialog).toBeFocused();
  await page.keyboard.press("Tab");
  const close = dialog.getByRole("button", { name: "Close modal" });
  await expect(close).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("sports banner keeps admin actions visible across screen sizes", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("lms_token", "test-token");
    localStorage.setItem("lms_user", JSON.stringify({
      id: "admin", role: "ADMIN", firstName: "Test", lastName: "Admin",
      email: "admin@example.invalid", schoolId: "test-school",
    }));
  });
  await page.route("**/api/**", (route) => route.fulfill({ json: { success: true, data: [] } }));
  await page.goto(`${baseUrl}/?portal=admin&view=sports`);

  const create = page.getByRole("button", { name: "Create Tournament", exact: true });
  const banner = create.locator("xpath=ancestor::div[contains(@class, 'overflow-hidden')][1]");
  for (const width of [320, 768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const name of ["Approvals Desk", "Schedule Match", "Create Tournament"]) {
      const button = page.getByRole("button", { name, exact: true });
      await expect(button).toBeVisible();
      const buttonBox = await button.boundingBox();
      const bannerBox = await banner.boundingBox();
      expect(buttonBox).not.toBeNull();
      expect(bannerBox).not.toBeNull();
      expect(buttonBox!.x).toBeGreaterThanOrEqual(bannerBox!.x);
      expect(buttonBox!.x + buttonBox!.width).toBeLessThanOrEqual(bannerBox!.x + bannerBox!.width);
      expect(buttonBox!.x + buttonBox!.width).toBeLessThanOrEqual(width);
      expect(buttonBox!.y).toBeGreaterThanOrEqual(bannerBox!.y);
      expect(buttonBox!.y + buttonBox!.height).toBeLessThanOrEqual(bannerBox!.y + bannerBox!.height);
    }
  }
  await create.click();
  await expect(page.getByRole("dialog", { name: /Create Inter-School Tournament/ })).toBeVisible();
});
