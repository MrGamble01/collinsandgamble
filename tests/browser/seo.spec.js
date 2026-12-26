import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const ORIGIN = "https://www.collinsgamble.com";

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
      if (!name.endsWith(".html")) continue;
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (rel === "index.html") found.push({ route: "/", file: rel });
      else if (rel === "404.html") found.push({ route: "/404.html", file: rel });
      else found.push({ route: "/" + rel.replace(/\/index\.html$/, "").replace(/\.html$/, ""), file: rel });
    }
  };
  walk(root);
  return found.sort((a, b) => a.route.localeCompare(b.route));
}

const pages = sitePages();

test("every page exposes a canonical, share tags, and valid JSON-LD", async ({ page }) => {
  test.setTimeout(120_000);
  expect(pages.length).toBeGreaterThanOrEqual(18);
  for (const { route, file } of pages) {
    const response = await page.goto(route);
    expect(response?.status(), route).toBeLessThan(500);
    await expect(page.locator("h1")).toHaveCount(1);
    const title = await page.title();
    expect(title.length, route).toBeGreaterThan(9);
    const description = await page.locator('meta[name="description"]').getAttribute("content");
    expect(description?.length, route).toBeGreaterThan(69);

    if (file === "404.html") {
      await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
    } else {
      const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
      const expected = route === "/" ? `${ORIGIN}/` : `${ORIGIN}${route}`;
      expect(canonical, route).toBe(expected);
      await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", canonical);
    }
    await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute("content", "en_US");
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", `${ORIGIN}/assets/img/og.jpg`);

    const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
    expect(blocks.length, route).toBeGreaterThan(0);
    const parsed = blocks.map((block) => JSON.parse(block));
    for (const block of parsed) {
      expect(block["@context"], route).toBe("https://schema.org");
    }
    if (file !== "index.html" && file !== "404.html") {
      const crumbs = parsed.find((block) => block["@type"] === "BreadcrumbList");
      expect(crumbs, route).toBeTruthy();
      const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
      expect(crumbs.itemListElement.at(-1).item, route).toBe(canonical);
    }
  }
});

test("sitemap, robots, and the journal feed are complete and reachable", async ({ request }) => {
  const robots = await request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  expect(await robots.text()).toContain(`${ORIGIN}/sitemap.xml`);

  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
  expect(sitemap.headers()["content-type"] || "").toMatch(/xml/);
  const xml = await sitemap.text();
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  expect(locs.length).toBeGreaterThan(10);
  for (const loc of locs) {
    expect(loc.startsWith(`${ORIGIN}/`) || loc === `${ORIGIN}/`).toBe(true);
    const route = loc.slice(ORIGIN.length) || "/";
    const response = await request.get(route);
    expect(response.status(), route).toBe(200);
  }

  const feed = await request.get("/journal/feed.xml");
  expect(feed.status()).toBe(200);
  expect(feed.headers()["content-type"] || "").toContain("application/rss+xml");
  const rss = await feed.text();
  const essays = pages.filter(({ file }) => file.startsWith("journal/") && file !== "journal/index.html");
  expect(essays.length).toBe(9);
  for (const { route } of essays) {
    expect(rss).toContain(`${ORIGIN}${route}`);
    const page = await request.get(route);
    expect(page.status(), route).toBe(200);
  }
});

test("journal essays keep working internal links to conversion pages", async ({ page }) => {
  const essays = pages.filter(({ file }) => file.startsWith("journal/") && file !== "journal/index.html");
  const conversion = ["/apply", "/brands", "/brief", "/contact", "/check"];
  for (const { route } of essays) {
    await page.goto(route);
    const hrefs = await page.locator("main a[href]").evaluateAll((links) =>
      links.map((link) => link.getAttribute("href").split("#")[0]),
    );
    expect(conversion.some((target) => hrefs.includes(target)), route).toBe(true);
    for (const href of hrefs.filter((value) => value.startsWith("/"))) {
      const response = await page.request.get(href);
      expect(response.status(), `${route} -> ${href}`).toBeLessThan(400);
    }
  }
});
