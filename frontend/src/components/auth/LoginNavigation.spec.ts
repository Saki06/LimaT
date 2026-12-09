import { expect, test } from "@playwright/test";

const baseUrl = process.env.TEST_BASE_URL || "http://localhost:3000";

test.setTimeout(60000);

for (const portal of [
  { path: "student", button: "Sign In", role: "STUDENT", route: "student", workspace: /Newtoz Modern Learning Workspace/ },
  { path: "faculty", button: "Tutor Sign In", role: "TEACHER", route: "teacher", workspace: /Welcome back, Test User/ },
] as const) {
  test(`${portal.path} login opens its workspace`, async ({ page }) => {
    let submittedRole: string | undefined;
    await page.route("**/api/**", async (route) => {
      if (new URL(route.request().url()).pathname === "/api/auth/login") {
        submittedRole = route.request().postDataJSON().expectedRole;
        await route.fulfill({
          json: {
            success: true,
            token: "test-token",
            user: { id: "test-user", email: "test@example.invalid", firstName: "Test", lastName: "User", role: portal.role },
          },
        });
      } else {
        await route.fulfill({ json: { success: true, data: [] } });
      }
    });

    await page.goto(`${baseUrl}/${portal.path}?ref=history-test`);
    await page.getByRole("button", { name: portal.button, exact: true }).first().click();
    await page.getByPlaceholder(/e\.g\..*@/).fill("test@example.invalid");
    await page.getByPlaceholder("Enter password").fill("test-password");
    await page.locator("form").filter({ has: page.getByPlaceholder("Enter password") }).locator("button[type=submit]").click();

    await expect.poll(() => new URL(page.url()).searchParams.get("portal"), { timeout: 45000 }).toBe(portal.route);
    await expect(page.getByText(portal.workspace)).toBeVisible({ timeout: 15000 });
    expect(submittedRole).toBe(portal.role);
    expect(new URL(page.url()).searchParams.get("ref")).toBe("history-test");
    await page.goBack();
    await expect(page.getByPlaceholder("Enter password")).toBeVisible();
    await page.goForward();
    await expect(page.getByText(portal.workspace)).toBeVisible({ timeout: 15000 });
  });

  test(`${portal.path} Google login opens its workspace`, async ({ page }) => {
    let requestedRole: string | undefined;
    await page.addInitScript(`
      window.google = { accounts: { id: {
        initialize(config) { window.testGoogleCallback = config.callback; },
        renderButton(parent) {
          const button = document.createElement("button");
          button.textContent = "Mock Google login";
          button.onclick = () => window.testGoogleCallback({ credential: "test-credential" });
          parent.appendChild(button);
        }
      } } };
    `);
    await page.route("**/api/**", async (route) => {
      if (new URL(route.request().url()).pathname === "/api/auth/google") {
        requestedRole = route.request().postDataJSON().requestedRole;
        await route.fulfill({
          json: {
            success: true,
            token: "test-token",
            user: { id: "test-user", email: "test@example.invalid", firstName: "Test", lastName: "User", role: portal.role },
          },
        });
      } else {
        await route.fulfill({ json: { success: true, data: [] } });
      }
    });

    await page.goto(`${baseUrl}/${portal.path}`);
    await page.getByRole("button", { name: portal.button, exact: true }).first().click();
    await page.getByRole("button", { name: "Mock Google login" }).click();
    await expect(page).toHaveURL(new RegExp(`/\\?portal=${portal.route}(?:&|$)`), { timeout: 45000 });
    await expect(page.getByText(portal.workspace)).toBeVisible({ timeout: 15000 });
    expect(requestedRole).toBe(portal.route);
  });
}

test("failed login stays on the portal", async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    await route.fulfill({ json: { success: false, message: "Invalid credentials" } });
  });
  await page.goto(`${baseUrl}/student`);
  await page.getByRole("button", { name: "Sign In", exact: true }).first().click();
  await page.getByPlaceholder(/e\.g\..*@/).fill("test@example.invalid");
  await page.getByPlaceholder("Enter password").fill("bad-password");
  await page.locator("form").filter({ has: page.getByPlaceholder("Enter password") }).locator("button[type=submit]").click();
  await expect(page.getByText("Invalid credentials")).toBeVisible();
  await expect(page).toHaveURL(/\/student(?:\?|$)/);
});
