import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const viewports = [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 744, height: 1133 },
  { width: 390, height: 844 },
];

const forms = [
  { route: "/contact", fields: ["name", "email", "side"], submit: "Send note" },
  { route: "/apply", fields: ["name", "email", "storefront"], submit: "Send application" },
  { route: "/brands", fields: ["company", "name", "email", "listing"], submit: "Send inquiry" },
];

async function watchErrors(page) {
  const failures = [];
  page.on("pageerror", (err) => failures.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") failures.push(msg.text());
  });
  return failures;
}

test("conversion pages stay usable and labeled across desktop, tablet, and phone", async ({ page }) => {
  test.setTimeout(180_000);
  const failures = await watchErrors(page);
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    for (const route of ["/apply", "/brands", "/brief", "/contact", "/check"]) {
      failures.length = 0;
      const response = await page.goto(route);
      expect(response?.status(), route).toBe(200);
      await expect(page.locator("h1")).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${route} at ${viewport.width}px`).toBeLessThanOrEqual(1);
      expect(failures, `${route} at ${viewport.width}px`).toEqual([]);
    }
  }
});

test("contact, apply, and brand forms validate, announce errors, and submit from the keyboard", async ({ page }) => {
  test.setTimeout(120_000);
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    for (const form of forms) {
      await page.goto(form.route);
      for (const id of form.fields) {
        await expect(page.locator(`label[for="${id}"]`)).toBeVisible();
        await expect(page.locator(`#${id}`)).toHaveAttribute("aria-required", "true");
      }

      await page.locator("form button[type=submit]").click();
      const invalid = page.locator("form :invalid").first();
      await expect(invalid).toBeFocused();
      await expect(invalid).toHaveAttribute("aria-invalid", "true");
      await expect(page.locator("#form-status")).toBeVisible();
      expect((await page.locator("#form-status").innerText()).length).toBeGreaterThan(0);

      if (form.route === "/contact") {
        await page.locator("#name").fill("Ada Lovelace");
        await page.locator("#email").fill("ada@example.com");
      } else if (form.route === "/apply") {
        await page.locator("#name").fill("Ada Lovelace");
        await page.locator("#email").fill("ada@example.com");
        await page.locator("#storefront").fill("https://www.amazon.com/shop/example");
      } else {
        await page.locator("#company").fill("Example Brand");
        await page.locator("#name").fill("Ada Lovelace");
        await page.locator("#email").fill("ada@example.com");
        await page.locator("#listing").fill("https://www.amazon.com/dp/B000000000");
      }

      await page.route("**/api/submit", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true }),
        });
      });
      await page.locator("#email").focus();
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/thanks$/);
      await page.unroute("**/api/submit");
    }
  }
});

test("the brief builder and fit check stay labeled and keyboard reachable", async ({ page }) => {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);

    await page.goto("/brief");
    for (const id of ["b-brand", "b-product", "b-description", "b-audience"]) {
      await expect(page.locator(`label[for="${id}"]`)).toBeVisible();
      await page.locator(`#${id}`).focus();
      await expect(page.locator(`#${id}`)).toBeFocused();
    }
    await page.locator("#b-product").fill("Brass opener");
    await expect(page.locator("[data-doc-title]")).toHaveText("Brass opener");
    await page.getByRole("button", { name: "Copy as text" }).focus();
    await expect(page.getByRole("button", { name: "Copy as text" })).toBeFocused();

    await page.goto("/check");
    await expect(page.locator("[data-question]")).toBeVisible();
    await page.locator(".quiz-option").first().focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("[data-step]")).toHaveText("Question 2 of 5");
    await page.locator("[data-back]").focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("[data-step]")).toHaveText("Question 1 of 5");
  }
});

test("conversion forms have no serious accessibility violations", async ({ page }) => {
  for (const route of ["/apply", "/brands", "/brief", "/contact", "/check"]) {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(route);
    await page.evaluate(() => {
      document.querySelectorAll(".reveal").forEach((el) => el.classList.add("in"));
    });
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const serious = results.violations.filter((item) => item.impact === "serious" || item.impact === "critical");
    expect(serious.map((item) => item.id), route).toEqual([]);
  }
});
