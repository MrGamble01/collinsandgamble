import { expect, test } from "@playwright/test";

test("pages run their scripts under the content security policy", async ({ page }) => {
  const blocked = [];
  page.on("console", (msg) => {
    if (/content security policy/i.test(msg.text())) blocked.push(msg.text());
  });
  page.on("pageerror", (err) => blocked.push(err.message));

  const home = await page.goto("/");
  expect(home?.headers()["content-security-policy"] || "").toContain("default-src 'self'");
  expect(home?.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(home?.headers()["permissions-policy"] || "").toContain("camera=()");
  await expect(page.locator("h1")).toBeVisible();

  await page.goto("/search?q=storefront");
  await expect(page.locator(".search-result-link").first()).toBeVisible();

  const missing = await page.goto("/this-page-does-not-exist");
  expect(missing?.status()).toBe(404);
  expect(missing?.headers()["content-security-policy"] || "").toContain("default-src 'self'");
  await expect(page.locator("h1")).toHaveText("Not here.");

  const feed = await page.goto("/journal/feed.xml");
  expect(feed?.status()).toBe(200);
  expect(feed?.headers()["content-type"] || "").toContain("application/rss+xml");

  const sitemap = await page.goto("/sitemap.xml");
  expect(sitemap?.status()).toBe(200);
  expect(sitemap?.headers()["content-type"] || "").toMatch(/xml/);

  const robots = await page.goto("/robots.txt");
  expect(robots?.status()).toBe(200);
  expect(await robots?.text()).toContain("Sitemap: https://www.collinsgamble.com/sitemap.xml");

  expect(blocked).toEqual([]);
});
