import { expect, test } from "@playwright/test";

const baseUrl = process.env.TEST_BASE_URL || "http://localhost:3000";

test.setTimeout(60000);

test("student timetable banner uses the navy palette", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("lms_token", "test-token");
    localStorage.setItem("lms_user", JSON.stringify({ id: "student", role: "STUDENT", firstName: "Test" }));
  });
  await page.route("**/api/**", (route) => route.fulfill({ json: { success: true, data: [] } }));
  await page.goto(`${baseUrl}/?portal=student&view=timetable`);
  const banner = page.getByRole("heading", { name: "Student Weekly Timetable" })
    .locator("xpath=ancestor::div[contains(@class, 'bg-gradient-to-br')][1]");
  await expect(banner).toHaveCSS("background-image", /rgb\(23,\s*55,\s*101\)/);
  await expect(banner).not.toHaveCSS("background-image", /rgb\((13,\s*74,\s*62|10,\s*56,\s*48)\)/);
  await expect(banner).not.toHaveCSS("box-shadow", /rgb\(13,\s*92,\s*77\)/);
});

test("gateway, login and registration follow browser history", async ({ page }) => {
  await page.goto(`${baseUrl}/?ref=history-test`);
  await page.getByRole("button", { name: "Student", exact: true }).click();
  await page.getByRole("button", { name: "Sign In", exact: true }).first().click();
  await expect(page.getByPlaceholder("Enter password")).toBeVisible();
  await page.goBack();
  await expect(page.getByPlaceholder("Enter password")).toHaveCount(0);
  await page.goForward();
  await expect(page.getByPlaceholder("Enter password")).toBeVisible();
  await page.goBack();
  await page.getByRole("button", { name: "Join as Student", exact: true }).first().click();
  await expect(page.getByText("Create Account (Sign Up)")).toBeVisible();
  await page.goBack();
  await expect(page.getByText("Create Account (Sign Up)")).toHaveCount(0);
  await page.goForward();
  await expect(page.getByText("Create Account (Sign Up)")).toBeVisible();
  expect(new URL(page.url()).searchParams.get("ref")).toBe("history-test");
});

for (const portal of [
  { role: "STUDENT", portal: "student", first: "My Courses", firstView: "courses", menu: "Assignments & Exams", second: "Assignments", secondView: "assignments" },
  { role: "TEACHER", portal: "teacher", first: "Packages & Syllabus", firstView: "syllabus", menu: null, second: "Live Classes", secondView: "live_schedule" },
  { role: "PARENT", portal: "parent", first: "Enrolled Tutors", firstView: "tuition_classes", menu: null, second: "Fees & Bank Slips", secondView: "fees" },
  { role: "ADMIN", portal: "admin", first: "Student Directory & Billing", firstView: "users", menu: null, second: "Referral Management", secondView: "referrals" },
  { role: "SUPER_ADMIN", portal: "super_admin", first: "Feature Flags Matrix", firstView: "super_admin_matrix", menu: null, second: "SaaS Packages Pricing", secondView: "super_admin_pricing" },
] as const) {
  test(`${portal.portal} navigation survives back, forward and reload`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(({ role }) => {
      localStorage.setItem("lms_token", "test-token");
      localStorage.setItem("lms_user", JSON.stringify({
        id: "history-user", email: "test@example.invalid", firstName: "Test", lastName: "User", role,
      }));
    }, { role: portal.role });
    await page.context().route("**/api/**", (route) => route.fulfill({
      json: { success: true, data: new URL(route.request().url()).pathname === "/api/admin/overview" ? null : [] },
    }));
    await page.goto(`${baseUrl}/?portal=${portal.portal}&ref=history-test`);
    const firstButton = page.getByRole("button", { name: portal.first, exact: true }).first();
    const inactiveClass = await firstButton.getAttribute("class");
    expect(inactiveClass).not.toBeNull();
    await firstButton.click();
    await expect.poll(() => new URL(page.url()).searchParams.get("view")).toBe(portal.firstView);
    await expect(firstButton).not.toHaveAttribute("class", inactiveClass!);
    const activeClass = await firstButton.getAttribute("class");
    expect(activeClass).not.toBeNull();
    await firstButton.click();
    if (portal.menu) await page.getByRole("button", { name: portal.menu, exact: true }).click();
    await page.getByRole("button", { name: portal.second, exact: true }).first().click();
    await expect.poll(() => new URL(page.url()).searchParams.get("view") || "dashboard").toBe(portal.secondView);
    await expect(firstButton).not.toHaveAttribute("class", activeClass!);
    await page.goBack();
    await expect.poll(() => new URL(page.url()).searchParams.get("view")).toBe(portal.firstView);
    await expect(firstButton).toHaveAttribute("class", activeClass!);
    await page.goBack();
    await expect.poll(() => new URL(page.url()).searchParams.get("view")).toBeNull();
    await page.goForward();
    await expect(firstButton).toHaveAttribute("class", activeClass!);
    await page.goForward();
    await expect.poll(() => new URL(page.url()).searchParams.get("view") || "dashboard").toBe(portal.secondView);
    await expect(firstButton).not.toHaveAttribute("class", activeClass!);
    await page.reload();
    await expect(page.getByRole("button", { name: portal.first, exact: true }).first()).toBeVisible();
    expect(new URL(page.url()).searchParams.get("ref")).toBe("history-test");
    const newTab = await page.context().newPage();
    await newTab.goto(page.url());
    await expect(newTab.getByRole("button", { name: portal.first, exact: true }).first()).toBeVisible();
    await expect.poll(() => new URL(newTab.url()).searchParams.get("view")).toBe(portal.secondView);
    await newTab.close();
  });
}

test("logout prevents returning to a previously visited workspace", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route("**/api/**", (route) => route.fulfill({ json: { success: true, data: [] } }));
    await page.goto(baseUrl);
    await page.evaluate(() => {
      localStorage.setItem("lms_token", "test-token");
      localStorage.setItem("lms_user", JSON.stringify({
        id: "history-user", email: "test@example.invalid", firstName: "Test", role: "STUDENT",
      }));
    });
    await page.goto(`${baseUrl}/?portal=student`);
    await page.getByRole("button", { name: "My Courses", exact: true }).click();
    await page.getByRole("button", { name: /Test.*Grade/ }).click();
    await page.getByRole("button", { name: /sign out/i }).first().click();
    await expect(page.getByRole("heading", { name: "Welcome to Newtoz!" })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("heading", { name: "Welcome to Newtoz!" })).toBeVisible();
    await expect(page.getByRole("button", { name: "My Courses", exact: true })).toHaveCount(0);
    await page.goForward();
    await expect(page.getByRole("heading", { name: "Welcome to Newtoz!" })).toBeVisible();
});

test("teacher connect tabs follow browser history", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("lms_token", "test-token");
    localStorage.setItem("lms_user", JSON.stringify({ id: "teacher", role: "TEACHER", firstName: "Test" }));
  });
  await page.route("**/api/**", (route) => route.fulfill({ json: { success: true, data: [] } }));
  await page.goto(`${baseUrl}/?portal=teacher&view=connect&ref=history-test#section`);
  const packages = page.getByRole("button", { name: /Fee Packages/ }).first();
  const subscribers = page.getByRole("button", { name: /Subscribed Students/ }).first();
  await expect(packages).toHaveClass(/bg-primary/);
  await subscribers.click();
  await expect(subscribers).toHaveClass(/bg-primary/);
  await page.goBack();
  await expect(packages).toHaveClass(/bg-primary/);
  await page.goForward();
  await expect(subscribers).toHaveClass(/bg-primary/);
  expect(new URL(page.url()).searchParams.get("ref")).toBe("history-test");
  expect(new URL(page.url()).hash).toBe("#section");
});

test("an unauthenticated or mismatched session cannot open a protected portal", async ({ page }) => {
  await page.goto(`${baseUrl}/?portal=admin&view=users`);
  await expect(page.getByRole("heading", { name: "Welcome to Newtoz!" })).toBeVisible();
  await page.evaluate(() => {
    localStorage.setItem("lms_token", "test-token");
    localStorage.setItem("lms_user", JSON.stringify({ id: "student", role: "STUDENT" }));
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Welcome to Newtoz!" })).toBeVisible();
});
