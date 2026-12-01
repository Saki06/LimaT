import { expect, test } from "@playwright/test";

const baseUrl = process.env.TEST_BASE_URL || "http://localhost:3000";

test("gateway renders the 3D scene", async ({ page }) => {
  await page.goto(baseUrl);
  await expect(page.locator(".gateway-scene canvas")).toBeVisible();
  await expect(page.locator(".gateway-scene")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const clearAlpha = await page.locator(".gateway-scene canvas").evaluate((canvas: HTMLCanvasElement) => {
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    return gl?.getParameter(gl.COLOR_CLEAR_VALUE)[3];
  });
  expect(clearAlpha).toBe(0);
  const scene = await page.locator(".gateway-scene-stage").boundingBox();
  const heading = await page.getByRole("heading", { name: "Welcome to Newtoz!" }).boundingBox();
  expect(scene).not.toBeNull();
  expect(heading).not.toBeNull();
  expect(heading!.y).toBeGreaterThanOrEqual(scene!.y + scene!.height);
});

test("gateway remains usable on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(baseUrl);
  const scene = await page.locator(".gateway-scene-stage").boundingBox();
  const heading = await page.getByRole("heading", { name: "Welcome to Newtoz!" }).boundingBox();
  expect(scene).not.toBeNull();
  expect(heading).not.toBeNull();
  expect(heading!.y).toBeGreaterThanOrEqual(scene!.y + scene!.height);
  await expect(page.getByRole("button", { name: "Student", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Admin", exact: true }).click();
  await expect(page.getByRole("button", { name: "Sign In to Admin Desk", exact: true })).toBeVisible();
});

test("leaving the gateway does not report renderer cleanup as WebGL context loss", async ({ page }) => {
  const contextWarnings: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Newtoz 3D scene lost its WebGL context")) {
      contextWarnings.push(message.text());
    }
  });
  await page.goto(baseUrl);
  await expect(page.locator(".gateway-scene canvas")).toBeVisible();
  await page.getByRole("button", { name: "Student", exact: true }).click();
  await expect(page.getByRole("button", { name: "Sign In", exact: true }).first()).toBeVisible();
  await page.waitForTimeout(1000);
  expect(contextWarnings).toEqual([]);
});

test("unexpected WebGL context loss requests recovery and is reported", async ({ page }) => {
  await page.goto(baseUrl);
  const canvas = page.locator(".gateway-scene canvas");
  await expect(canvas).toBeVisible();
  const warning = page.waitForEvent("console", {
    predicate: (message) => message.type() === "warning" && message.text().includes("Newtoz 3D scene lost its WebGL context"),
  });
  const recoveryRequested = await canvas.evaluate((element) => {
    const event = new Event("webglcontextlost", { cancelable: true });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(recoveryRequested).toBe(true);
  await warning;
});

for (const portal of [
  { button: "Student", destination: "Sign In" },
  { button: "Tutor", destination: "Tutor Sign In" },
  { button: "Parent", destination: "Register Parent Account" },
  { button: "Admin", destination: "Sign In to Admin Desk" },
]) {
  test(`${portal.button} gateway entry remains usable`, async ({ page }) => {
    await page.goto(baseUrl);
    await page.getByRole("button", { name: portal.button, exact: true }).click();
    await expect(page.getByRole("button", { name: portal.destination, exact: true }).first()).toBeVisible();
  });
}

test("gateway remains usable without WebGL and with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      value: function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
        if (type === "webgl" || type === "webgl2" || type === "experimental-webgl") {
          document.documentElement.dataset.webglAttempted = "true";
          return null;
        }
        return Reflect.apply(original, this, [type, ...args]);
      },
    });
  });
  await page.goto(baseUrl);
  await expect(page.locator("html")).toHaveAttribute("data-webgl-attempted", "true");
  await expect(page.locator(".gateway-scene canvas")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Welcome to Newtoz!" })).toBeVisible();
  await page.getByRole("button", { name: "Parent", exact: true }).click();
  await expect(page.getByRole("button", { name: "Register Parent Account", exact: true }).first()).toBeVisible();
});
