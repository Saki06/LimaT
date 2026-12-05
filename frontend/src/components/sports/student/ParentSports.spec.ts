import { expect, test } from "@playwright/test";

const baseUrl = process.env.TEST_BASE_URL || "http://localhost:3000";

test("parent sports shows linked children's achievements without sports navigation", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("lms_token", "test-token");
    localStorage.setItem("lms_user", JSON.stringify({
      id: "parent-test",
      email: "parent@example.invalid",
      firstName: "Test",
      lastName: "Parent",
      role: "PARENT",
    }));
  });
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/parents/sports-achievements") {
      await route.fulfill({ json: { success: true, data: [
        { childId: "child-1", studentIdNo: "STU-1", name: "First Child", sportsInterests: [], achievements: [{ id: "award-1", title: "Swimming Gold" }] },
        { childId: "child-2", studentIdNo: "STU-2", name: "Second Child", sportsInterests: [], achievements: [{ id: "award-2", title: "Running Silver" }] },
      ] } });
    } else {
      await route.fulfill({ json: { success: true, data: [] } });
    }
  });

  await page.goto(`${baseUrl}/?portal=parent&view=sports`);
  await expect(page.getByRole("heading", { name: "Children's Sports Achievements" })).toBeVisible();
  await expect(page.getByText("Swimming Gold")).toBeVisible();
  await page.getByRole("button", { name: "Second Child" }).click();
  await expect(page.getByText("Running Silver")).toBeVisible();
  await expect(page.getByText("Swimming Gold")).toHaveCount(0);

  for (const label of [
    "Tournaments & Championships", "Teams & Squads", "Online Registration",
    "Check My Registration", "Fixtures & Schedule", "League Standings",
  ]) {
    await expect(page.getByRole("button", { name: label })).toHaveCount(0);
  }
});

test("parent sports displays a loading error instead of an empty-child message", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("lms_token", "test-token");
    localStorage.setItem("lms_user", JSON.stringify({
      id: "parent-test",
      email: "parent@example.invalid",
      firstName: "Test",
      lastName: "Parent",
      role: "PARENT",
    }));
  });
  await page.route("**/api/**", async (route) => {
    if (new URL(route.request().url()).pathname === "/api/parents/sports-achievements") {
      await route.fulfill({ status: 500, json: { success: false, message: "Achievements unavailable" } });
    } else {
      await route.fulfill({ json: { success: true, data: [] } });
    }
  });

  await page.goto(`${baseUrl}/?portal=parent&view=sports`);
  await expect(page.getByRole("alert").filter({ hasText: "Achievements unavailable" })).toBeVisible();
  await expect(page.getByText("No linked children found")).toHaveCount(0);
});
