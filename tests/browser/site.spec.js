import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

function sitePages() {
  const root = path.resolve(import.meta.dirname, "../..");
  const found = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      if (name === "node_modules" || name === "tests" || name === ".git") continue;
      const full = path.join(dir, name);
      if (fs.statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (!name.endsWith(".html") || name === "404.html") continue;
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (rel === "index.html") found.push("/");
      else found.push("/" + rel.replace(/\/index\.html$/, "").replace(/\.html$/, ""));
    }
  };
  walk(root);
  return found.sort();
}

const pages = sitePages();

async function sameOriginFailures(page) {
  const failures = [];
  page.on("pageerror", (err) => failures.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") failures.push(msg.text());
  });
  page.on("response", (res) => {
    const url = new URL(res.url());
    if (res.status() >= 400 && url.origin === "http://127.0.0.1:4173") {
      failures.push(`${res.status()} ${url.pathname}`);
    }
  });
  return failures;
}

const viewports = [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 744, height: 1133 },
  { width: 390, height: 844 },
];

test("every page renders cleanly at desktop, tablet, and phone sizes", async ({ page }) => {
  test.setTimeout(180_000);
  expect(pages.length).toBeGreaterThanOrEqual(18);
  const failures = await sameOriginFailures(page);
  for (const route of pages) {
    for (const viewport of viewports) {
      failures.length = 0;
      await page.setViewportSize(viewport);
      const response = await page.goto(route);
      expect(response?.status(), route).toBeLessThan(400);
      await expect(page).toHaveTitle(/Collins/);
      await expect(page.locator("h1")).toBeVisible();
      expect((await page.locator("h1").innerText()).trim().length).toBeGreaterThan(3);
      await expect(page.locator("main")).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${route} at ${viewport.width}px`).toBeLessThanOrEqual(1);
      expect(failures, `${route} at ${viewport.width}px`).toEqual([]);
    }
  }
});

test("search landing keeps the heading below the sticky header", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/search");
  await expect(page.locator("[data-search-input]")).toBeFocused();
  const heading = await page.locator("h1").boundingBox();
  const header = await page.locator(".site-header").boundingBox();
  expect(heading).toBeTruthy();
  expect(header).toBeTruthy();
  expect(heading.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("unknown URLs use the 404 page", async ({ page }) => {
  const response = await page.goto("/this-page-does-not-exist");
  expect(response?.status()).toBe(404);
  await expect(page.locator("h1")).toHaveText("Not here.");
  await expect(page.getByRole("link", { name: "Back to home" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Get in touch" })).toBeVisible();
  await expect(page.locator("#primary-nav")).toBeVisible();
  const robots = await page.locator('meta[name="robots"]').getAttribute("content");
  expect(robots).toBe("noindex");
});

test("the closed phone menu is not a tab stop", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.locator(".skip-link")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Collins&Gamble home" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator(".nav-toggle")).toBeFocused();
  await expect(page.locator(".nav-toggle")).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Tab");
  const insideNav = await page.evaluate(() => Boolean(document.activeElement?.closest("#primary-nav")));
  expect(insideNav).toBe(false);
});

test("the phone nav opens and its links go somewhere", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  const toggle = page.locator(".nav-toggle");
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const playbook = page.locator("#primary-nav a[href='/playbook']");
  await expect(playbook).toBeVisible();
  await playbook.click();
  await expect(page).toHaveURL(/\/playbook$/);
  await expect(page.locator("h1")).toBeVisible();
});

test("Escape closes the phone menu and returns focus to the button", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const toggle = page.locator(".nav-toggle");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();
  await expect(page.locator("#primary-nav")).toHaveAttribute("inert", "");
});

test("without JavaScript the phone nav links stay available", async ({ browser }) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.locator(".nav-toggle")).toBeHidden();
  const playbook = page.locator("#primary-nav a[href='/playbook']");
  await expect(playbook).toBeVisible();
  await playbook.click();
  await expect(page).toHaveURL(/\/playbook$/);
  await expect(page.locator("h1")).toBeVisible();
  await context.close();
});

test("old home search URLs land on the search page", async ({ page }) => {
  await page.goto("/?q=storefront");
  await expect(page).toHaveURL(/\/search\?q=storefront$/);
  await expect(page.locator(".search-result-link").first()).toBeVisible();
});

test("search from the address bar returns a real page", async ({ page }) => {
  await page.goto("/search?q=storefront");
  const link = page.locator(".search-result-link").first();
  await expect(link).toBeVisible();
  const href = await link.getAttribute("href");
  expect(href).toMatch(/^\/journal\/storefront-is-the-store/);
  await link.click();
  await expect(page.locator("h1")).toContainText(/storefront/i);
});

test("search clear and Escape reset the query from the keyboard", async ({ page }) => {
  await page.goto("/search?q=storefront");
  await expect(page.locator(".search-result-link").first()).toBeVisible();
  await page.locator("[data-search-input]").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Clear search" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-search-input]")).toHaveValue("");
  await expect(page).toHaveURL(/\/search$/);

  await page.locator("[data-search-input]").fill("approval");
  await expect(page.locator(".search-result-link").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-search-input]")).toHaveValue("");
  await expect(page.locator("[data-search-suggestions]")).toBeVisible();
  await expect(page.locator("[data-search] button")).toHaveCount(1);
});

test("a search suggestion fills the field and lists matches", async ({ page }) => {
  await page.goto("/search");
  await page.getByRole("button", { name: "Storefront" }).click();
  await expect(page.locator("[data-search-input]")).toHaveValue("storefront");
  await expect(page.locator(".search-result-link").first()).toBeVisible();
  await expect(page).toHaveURL(/\/search\?q=storefront$/);
});

test("contact form blocks a blank name, prefixes a bare URL, and sends once", async ({ page }) => {
  await page.goto("/contact");
  await expect(page.locator("#looking-for")).toContainText("Join the roster");
  await page.locator("#side").selectOption("brand");
  await expect(page.locator("#looking-for")).toContainText("Single-product test campaign");

  await page.locator("#name").fill("   ");
  await page.locator("#email").fill("ada@example.com");
  await page.locator("form button[type=submit]").click();
  await expect(page.locator("#name")).toHaveValue("");
  expect(await page.locator("form").evaluate((form) => form.checkValidity())).toBe(false);

  let calls = 0;
  await page.route("**/api/submit", async (route) => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 250));
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true }),
    });
  });
  await page.locator("#name").fill("Ada Lovelace");
  await page.locator("#link").fill("amazon.com/shop/ada");
  const button = page.locator("form button[type=submit]");
  await button.click();
  await expect(button).toBeDisabled();
  await page.locator("form").evaluate((form) => form.requestSubmit());
  await page.waitForURL(/\/thanks$/);
  expect(calls).toBe(1);
});

test("contact form stays put when the server rejects or cannot send", async ({ page }) => {
  await page.goto("/contact");
  await page.route("**/api/submit", async (route) => {
    await route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ error: "Enter a valid email." }),
    });
  });
  await page.locator("#name").fill("Ada");
  await page.locator("#email").fill("ada@example.com");
  const button = page.locator("form button[type=submit]");
  await button.click();
  const status = page.locator("[data-status]");
  await expect(status).toHaveText("Enter a valid email.");
  await expect(status).toHaveClass(/is-error/);
  await expect(page).toHaveURL(/\/contact$/);
  await expect(button).toBeEnabled();

  await page.unroute("**/api/submit");
  await page.route("**/api/submit", async (route) => {
    await route.fulfill({
      status: 502,
      contentType: "application/json",
      body: JSON.stringify({ error: "Send failed" }),
    });
  });
  await button.click();
  await expect(status).toHaveText("We couldn't send that. Use the email address on this page.");
  await expect(page).toHaveURL(/\/contact$/);
  await expect(button).toBeEnabled();
});

test("the earnings slider fill follows the thumb", async ({ page }) => {
  await page.goto("/math");
  const slider = page.locator("#m-cadence");
  await expect(slider).toHaveAttribute("value", "3");
  await expect.poll(() => slider.evaluate((el) => el.style.getPropertyValue("--range-pct"))).toBe("15%");
  await slider.evaluate((el) => {
    el.value = "20";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect.poll(() => slider.evaluate((el) => el.style.getPropertyValue("--range-pct"))).toBe("100%");
  await expect(page.locator('[data-out="likely"]')).not.toHaveText("0");
  await slider.evaluate((el) => {
    el.value = "0";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect.poll(() => slider.evaluate((el) => el.style.getPropertyValue("--range-pct"))).toBe("0%");
});

test("the fit check reaches an honest result", async ({ page }) => {
  await page.goto("/check");
  for (let i = 0; i < 5; i += 1) {
    await page.locator(".quiz-option").first().click();
  }
  await expect(page.locator("[data-result-title]")).toHaveText("You're who we built this for.");
  await expect(page.locator("[data-result-primary]")).toHaveAttribute("href", "/apply");
});

test("the fit check can be answered and reversed from the keyboard", async ({ page }) => {
  await page.goto("/check");
  await page.locator(".quiz-option").first().focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-step]")).toHaveText("Question 2 of 5");
  await page.locator("[data-back]").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-step]")).toHaveText("Question 1 of 5");
  await expect(page.locator(".quiz-option.selected")).toBeVisible();
});

test("the brief builder updates the live document and survives a reload", async ({ page }) => {
  await page.goto("/brief");
  await page.locator("#b-product").fill("Brass opener");
  await expect(page.locator("[data-doc-title]")).toHaveText("Brass opener");
  await page.reload();
  await expect(page.locator("#b-product")).toHaveValue("Brass opener");
  await expect(page.locator("[data-doc-title]")).toHaveText("Brass opener");
});

test("the earnings slider updates from the keyboard", async ({ page }) => {
  await page.goto("/math");
  await page.locator("#m-cadence").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#m-cadence")).toHaveValue("4");
  await expect(page.locator('[data-out="cadence"]')).toHaveText("4");
});

test("FAQ answers open from the keyboard", async ({ page }) => {
  await page.goto("/services");
  const summary = page.locator("summary").first();
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("details").first()).toHaveJSProperty("open", true);
});
