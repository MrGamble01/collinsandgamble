import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { parse } from "node-html-parser";

const root = path.resolve(import.meta.dirname, "..");
const ORIGIN = "https://www.collinsgamble.com";
const IMAGE = `${ORIGIN}/assets/img/og.jpg`;
const COMPANY_PROFILES = [
  "https://www.instagram.com/collinsandgamble/",
  "https://www.facebook.com/collinsandgamble",
  "https://www.linkedin.com/company/collinsandgamble",
];
const PROFILE_LABELS = {
  "https://www.instagram.com/collinsandgamble/": "Collins & Gamble on Instagram (opens in a new tab)",
  "https://www.facebook.com/collinsandgamble": "Collins & Gamble on Facebook (opens in a new tab)",
  "https://www.linkedin.com/company/collinsandgamble": "Collins & Gamble on LinkedIn (opens in a new tab)",
};

function htmlFiles(dir = root, out = []) {
  for (const name of fs.readdirSync(dir)) {
    if (name === "node_modules" || name === "tests" || name === ".git") continue;
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) htmlFiles(full, out);
    else if (name.endsWith(".html")) out.push(full);
  }
  return out.sort();
}

function meta(page, attr, key) {
  return page.querySelector(`meta[${attr}="${key}"]`)?.getAttribute("content") || "";
}

test("every page has its own title, description, and share cards on the site domain", () => {
  const titles = new Set();
  const descriptions = new Set();
  for (const file of htmlFiles()) {
    const where = path.relative(root, file);
    const page = parse(fs.readFileSync(file, "utf8"));
    const title = page.querySelector("title")?.text.trim();
    const description = meta(page, "name", "description");
    assert.ok(title && title.length >= 10 && title.length <= 60, `${where} title length ${title?.length}`);
    assert.ok(description && description.length >= 70 && description.length <= 160, `${where} description length ${description?.length}`);
    assert.equal(titles.has(title), false, `duplicate title ${title}`);
    assert.equal(descriptions.has(description), false, `duplicate description on ${where}`);
    titles.add(title);
    descriptions.add(description);

    const canonical = page.querySelector('link[rel="canonical"]')?.getAttribute("href");
    const ogUrl = meta(page, "property", "og:url");
    if (where !== "404.html") {
      assert.ok(canonical?.startsWith(ORIGIN), `${where} canonical ${canonical}`);
      assert.equal(ogUrl, canonical, where);
    }
    assert.equal(meta(page, "property", "og:title").length > 0, true, where);
    assert.equal(meta(page, "property", "og:description").length > 0, true, where);
    assert.equal(meta(page, "property", "og:image"), IMAGE, where);
    assert.equal(meta(page, "name", "twitter:card"), "summary_large_image", where);
    assert.equal(meta(page, "name", "twitter:title"), meta(page, "property", "og:title"), where);
    assert.equal(meta(page, "name", "twitter:description"), meta(page, "property", "og:description"), where);
    assert.equal(meta(page, "name", "twitter:image"), IMAGE, where);
    assert.equal(meta(page, "property", "og:locale"), "en_US", where);
    assert.equal(meta(page, "property", "og:site_name"), "Collins & Gamble", where);
    assert.equal(fs.readFileSync(file, "utf8").includes("https://collinsgamble.com"), false, where);
  }
});

test("the homepage publishes Organization data and the sitemap matches robots", () => {
  const home = parse(fs.readFileSync(path.join(root, "index.html"), "utf8"));
  const blocks = home.querySelectorAll('script[type="application/ld+json"]').map((node) => JSON.parse(node.text));
  const org = blocks.find((block) => block["@type"] === "Organization");
  assert.ok(org, "Organization JSON-LD");
  assert.equal(org.name, "Collins & Gamble");
  assert.equal(org.url, `${ORIGIN}/`);
  assert.equal(org.logo, `${ORIGIN}/assets/img/icon-512.png`);
  assert.equal(org.contactPoint[0].email, "hello@collinsgamble.com");
  assert.deepEqual(org.sameAs, COMPANY_PROFILES);
  const practice = blocks.find((block) => block["@type"] === "ProfessionalService");
  assert.ok(practice, "ProfessionalService JSON-LD");
  assert.equal(practice.name, "Collins & Gamble");
  assert.equal(practice.url, `${ORIGIN}/`);
  assert.equal(practice.logo, `${ORIGIN}/assets/img/icon-512.png`);
  assert.equal(practice.email, "hello@collinsgamble.com");
  assert.deepEqual(practice.sameAs, COMPANY_PROFILES);
  assert.equal(practice.founder, undefined);
  assert.equal(practice.employee, undefined);

  const robots = fs.readFileSync(path.join(root, "robots.txt"), "utf8");
  assert.match(robots, new RegExp(`Sitemap: ${ORIGIN}/sitemap.xml`));
  const sitemap = fs.readFileSync(path.join(root, "sitemap.xml"), "utf8");
  assert.equal(sitemap.includes("https://collinsgamble.com"), false);
  assert.ok(sitemap.includes(`${ORIGIN}/`));
});

function canonicalFor(where) {
  const route = where.split(path.sep).join("/");
  if (route === "index.html") return `${ORIGIN}/`;
  if (route.endsWith("/index.html")) return `${ORIGIN}/${route.slice(0, -"/index.html".length)}`;
  return `${ORIGIN}/${route.slice(0, -".html".length)}`;
}

function walkJson(node, visit) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) walkJson(item, visit);
    return;
  }
  visit(node);
  for (const value of Object.values(node)) walkJson(value, visit);
}

test("structured data names the agency and never a person", () => {
  const agencyTypes = new Set(["Organization", "ProfessionalService"]);
  for (const file of htmlFiles()) {
    const where = path.relative(root, file);
    const page = parse(fs.readFileSync(file, "utf8"));
    if (where !== "404.html") {
      const canonical = page.querySelector('link[rel="canonical"]')?.getAttribute("href");
      assert.equal(canonical, canonicalFor(where), where);
    }
    const headings = page.querySelectorAll("h1,h2,h3,h4,h5,h6").map((node) => Number(node.tagName.replace(/\D/g, "")));
    let prev = 0;
    for (const level of headings) {
      if (prev) assert.ok(level <= prev + 1, `${where} heading skips from h${prev} to h${level}`);
      prev = level;
    }
    for (const img of page.querySelectorAll("img")) {
      const alt = (img.getAttribute("alt") ?? "").trim();
      assert.equal(/[@]|https?:|linkedin\.com\/in\/|\.(?:png|jpe?g|svg|webp|gif|avif)$/i.test(alt), false, `${where} alt ${alt}`);
      if (alt) assert.ok(alt.length >= 12, `${where} alt is too thin`);
    }
    for (const script of page.querySelectorAll('script[type="application/ld+json"]')) {
      walkJson(JSON.parse(script.text), (node) => {
        const types = [].concat(node["@type"] ?? []);
        assert.equal(types.includes("Person"), false, `${where} Person`);
        for (const key of ["founder", "employee", "employees", "alumni"]) {
          assert.equal(node[key], undefined, `${where} ${key}`);
        }
        if (types.some((type) => type === "BlogPosting" || type === "Article" || type === "Blog")) {
          assert.ok(agencyTypes.has(node.author?.["@type"]), `${where} author`);
          assert.equal(node.author.name, "Collins & Gamble", where);
        }
        if (node["@type"] === "WebApplication") {
          assert.equal(node.provider?.["@type"], "ProfessionalService", where);
          assert.equal(node.provider.name, "Collins & Gamble", where);
          assert.equal(node.offers?.price, "0", where);
        }
      });
    }
  }
});

test("the service catalog lists the capabilities on the page", () => {
  const page = parse(fs.readFileSync(path.join(root, "services.html"), "utf8"));
  const blocks = page.querySelectorAll('script[type="application/ld+json"]').map((node) => JSON.parse(node.text));
  const service = blocks.find((block) => block["@type"] === "Service");
  const names = service.hasOfferCatalog.itemListElement.map((offer) => offer.itemOffered.name);
  const visible = page.querySelectorAll("#capabilities h3").map((node) => node.text.trim());
  assert.deepEqual(names, visible);
});

function routeOf(where) {
  const route = where.split(path.sep).join("/");
  if (route === "index.html") return "/";
  if (route.endsWith("/index.html")) return `/${route.slice(0, -"/index.html".length)}`;
  return `/${route.slice(0, -".html".length)}`;
}

test("robots.txt allows the site, blocks only the 404, and points at the www sitemap", () => {
  const robots = fs.readFileSync(path.join(root, "robots.txt"), "utf8").replace(/\r\n/g, "\n").trim();
  const lines = robots.split("\n").map((line) => line.trim()).filter(Boolean);
  assert.deepEqual(lines, [
    "User-agent: *",
    "Allow: /",
    "Disallow: /404.html",
    `Sitemap: ${ORIGIN}/sitemap.xml`,
  ]);
  assert.equal(robots.includes("https://collinsgamble.com"), false);
});

test("canonicals are clean www URLs and noindex pages stay out of the sitemap", () => {
  const sitemap = fs.readFileSync(path.join(root, "sitemap.xml"), "utf8");
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.equal(new Set(locs).size, locs.length, "duplicate sitemap loc");
  for (const loc of locs) {
    assert.ok(loc.startsWith(`${ORIGIN}/`) || loc === `${ORIGIN}/`, loc);
    assert.equal(loc.includes("https://collinsgamble.com"), false, loc);
    assert.equal(/[?#]/.test(loc), false, loc);
    assert.equal(loc.endsWith(".html"), false, loc);
  }
  const listed = new Set(locs.map((loc) => loc.slice(ORIGIN.length) || "/"));

  for (const file of htmlFiles()) {
    const where = path.relative(root, file);
    const page = parse(fs.readFileSync(file, "utf8"));
    const canonical = page.querySelector('link[rel="canonical"]')?.getAttribute("href") || "";
    const robots = meta(page, "name", "robots");
    const route = routeOf(where);
    if (where === "404.html") {
      assert.equal(canonical, "");
      assert.equal(robots, "noindex");
      assert.equal(listed.has("/404.html") || listed.has("/404"), false);
      continue;
    }
    assert.equal(canonical, `${ORIGIN}${route === "/" ? "/" : route}`, where);
    assert.equal(canonical.endsWith(".html"), false, where);
    if (route !== "/") assert.equal(canonical.endsWith("/"), false, where);
    if (robots.includes("noindex")) {
      assert.equal(listed.has(route), false, `${where} is noindex but listed`);
    } else {
      assert.equal(listed.has(route), true, `${where} missing from sitemap`);
    }
  }
  assert.equal(listed.has("/journal/feed.xml"), true);
});

test("structured data stays on the www host and describes the agency, not a person", () => {
  const home = parse(fs.readFileSync(path.join(root, "index.html"), "utf8"));
  const homeBlocks = [...home.querySelectorAll('script[type="application/ld+json"]')].map((node) => JSON.parse(node.text));
  const site = homeBlocks.find((block) => block["@type"] === "WebSite");
  assert.equal(site?.potentialAction?.["@type"], "SearchAction");
  assert.equal(site.potentialAction.target, `${ORIGIN}/search?q={search_term_string}`);
  const org = homeBlocks.find((block) => block["@type"] === "Organization");
  for (const link of [].concat(org.sameAs ?? [])) {
    const url = new URL(link);
    assert.equal(url.protocol, "https:");
    assert.notEqual(url.pathname.split("/").filter(Boolean)[0], "in", link);
  }

  for (const file of htmlFiles()) {
    const where = path.relative(root, file);
    const page = parse(fs.readFileSync(file, "utf8"));
    for (const script of page.querySelectorAll('script[type="application/ld+json"]')) {
      const block = JSON.parse(script.text);
      assert.equal(block["@context"], "https://schema.org", where);
      walkJson(block, (node) => {
        const types = [].concat(node["@type"] ?? []);
        assert.equal(types.includes("Person"), false, `${where} Person`);
        for (const value of Object.values(node)) {
          if (typeof value !== "string" || !/^https?:\/\//.test(value)) continue;
          if (!value.includes("collinsgamble.com")) continue;
          assert.equal(value.startsWith(ORIGIN), true, `${where} ${value}`);
        }
      });
    }
  }
});

function retiredDomain() {
  return ["collins", "and", "gamble.com"].join("");
}

function assertCompanyLink(link, href, where) {
  assert.ok(link, `${where} missing ${href}`);
  assert.equal(link.getAttribute("target"), "_blank", `${where} ${href}`);
  assert.equal(link.getAttribute("rel"), "noopener noreferrer", `${where} ${href}`);
  assert.equal(link.getAttribute("aria-label"), PROFILE_LABELS[href], `${where} ${href}`);
}

function xmlText(xml, tag) {
  return [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`, "g"))].map((match) => match[1]);
}

test("JSON-LD is valid, uses breadcrumbs on inner pages, and never fabricates ratings", () => {
  const banned = ["Review", "AggregateRating", "Rating", "OfferReview"];
  for (const file of htmlFiles()) {
    const where = path.relative(root, file);
    const page = parse(fs.readFileSync(file, "utf8"));
    const blocks = [...page.querySelectorAll('script[type="application/ld+json"]')].map((node) => JSON.parse(node.text));
    assert.ok(blocks.length >= 1, `${where} JSON-LD`);
    const types = new Set();
    for (const block of blocks) {
      assert.equal(block["@context"], "https://schema.org", where);
      walkJson(block, (node) => {
        for (const type of [].concat(node["@type"] ?? [])) types.add(type);
        for (const key of ["review", "reviews", "aggregateRating", "ratingValue", "reviewCount", "streetAddress", "telephone"]) {
          assert.equal(node[key], undefined, `${where} fabricated ${key}`);
        }
      });
    }
    for (const type of banned) assert.equal(types.has(type), false, `${where} ${type}`);
    if (where === "index.html" || where === "404.html") {
      assert.equal(types.has("BreadcrumbList"), false, `${where} breadcrumbs`);
      continue;
    }
    const crumbs = blocks.find((block) => block["@type"] === "BreadcrumbList");
    assert.ok(crumbs, `${where} BreadcrumbList`);
    const items = crumbs.itemListElement;
    assert.ok(Array.isArray(items) && items.length >= 2, `${where} crumb length`);
    assert.equal(items[0].item, `${ORIGIN}/`, where);
    const canonical = page.querySelector('link[rel="canonical"]')?.getAttribute("href");
    assert.equal(items.at(-1).item, canonical, `${where} last crumb`);
    items.forEach((item, index) => {
      assert.equal(item["@type"], "ListItem", where);
      assert.equal(item.position, index + 1, where);
      assert.ok(item.name, `${where} crumb name`);
      assert.ok(String(item.item).startsWith(ORIGIN), `${where} crumb host`);
    });
  }
});

test("the journal feed lists every essay with matching dates and permalinks", () => {
  const feed = fs.readFileSync(path.join(root, "journal/feed.xml"), "utf8");
  assert.match(feed, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(feed, /<rss version="2.0"/);
  assert.match(feed, /<atom:link href="https:\/\/www\.collinsgamble\.com\/journal\/feed\.xml" rel="self" type="application\/rss\+xml" \/>/);
  assert.equal(feed.includes("https://collinsgamble.com"), false);
  const links = xmlText(feed, "link").filter((link) => link.includes("/journal/"));
  const guids = xmlText(feed, "guid");
  const essays = htmlFiles().filter((file) => {
    const where = path.relative(root, file).split(path.sep).join("/");
    return where.startsWith("journal/") && !where.endsWith("index.html");
  });
  assert.equal(links.length, essays.length);
  assert.deepEqual(guids, links);
  for (const file of essays) {
    const where = path.relative(root, file).split(path.sep).join("/");
    const page = parse(fs.readFileSync(file, "utf8"));
    const posting = [...page.querySelectorAll('script[type="application/ld+json"]')]
      .map((node) => JSON.parse(node.text))
      .find((block) => block["@type"] === "BlogPosting");
    const url = `${ORIGIN}/${where.slice(0, -".html".length)}`;
    assert.ok(links.includes(url), `feed missing ${url}`);
    assert.equal(page.querySelector('meta[property="article:published_time"]')?.getAttribute("content"), posting.datePublished, where);
    assert.equal(page.querySelector('meta[property="article:modified_time"]')?.getAttribute("content"), posting.dateModified, where);
    const published = new Date(`${posting.datePublished}T12:00:00Z`).toUTCString().replace("GMT", "+0000");
    assert.ok(feed.includes(`<link>${url}</link>`), url);
    assert.ok(feed.includes(`<pubDate>${published}</pubDate>`), `${url} pubDate ${published}`);
  }
});

test("the sitemap is well-formed www XML and robots stays aligned", () => {
  const sitemap = fs.readFileSync(path.join(root, "sitemap.xml"), "utf8");
  assert.match(sitemap, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.match(sitemap, /<\/urlset>\s*$/);
  assert.equal((sitemap.match(/<url>/g) || []).length, (sitemap.match(/<\/url>/g) || []).length);
  assert.equal(sitemap.includes("& "), false);
  const robots = fs.readFileSync(path.join(root, "robots.txt"), "utf8");
  assert.match(robots, /^User-agent: \*\nAllow: \/\nDisallow: \/404\.html\n\nSitemap: https:\/\/www\.collinsgamble\.com\/sitemap\.xml\n?$/);
});

test("the retired domain is absent and company profiles are linked", () => {
  const retired = retiredDomain();
  const hits = [];
  for (const rel of fs.readdirSync(root, { recursive: true, encoding: "utf8" })) {
    const relPath = String(rel);
    if (relPath === "node_modules" || relPath.startsWith(`node_modules${path.sep}`) || relPath === ".git" || relPath.startsWith(`.git${path.sep}`)) continue;
    const full = path.join(root, relPath);
    if (!fs.statSync(full).isFile()) continue;
    if (fs.readFileSync(full).includes(retired)) hits.push(relPath.split(path.sep).join("/"));
  }
  assert.deepEqual(hits, []);

  for (const file of htmlFiles()) {
    const where = path.relative(root, file);
    const page = parse(fs.readFileSync(file, "utf8"));
    const connect = page.querySelector('nav[aria-labelledby="footer-connect"]');
    for (const href of COMPANY_PROFILES) {
      const link = [...connect.querySelectorAll("a")].find((node) => node.getAttribute("href") === href);
      assertCompanyLink(link, href, where);
    }
    const email = [...connect.querySelectorAll("a")].find((node) => node.getAttribute("href")?.startsWith("mailto:"));
    assert.equal(email?.getAttribute("href"), "mailto:hello@collinsgamble.com", where);
  }

  const contactLabels = {
    "https://www.instagram.com/collinsandgamble/": "Collins & Gamble on Instagram: instagram.com/collinsandgamble (opens in a new tab)",
    "https://www.facebook.com/collinsandgamble": "Collins & Gamble on Facebook: facebook.com/collinsandgamble (opens in a new tab)",
    "https://www.linkedin.com/company/collinsandgamble": "Collins & Gamble on LinkedIn: linkedin.com/company/collinsandgamble (opens in a new tab)",
  };
  const contact = parse(fs.readFileSync(path.join(root, "contact.html"), "utf8"));
  const aside = contact.querySelector("aside.contact-info");
  for (const href of COMPANY_PROFILES) {
    const link = [...aside.querySelectorAll("a")].find((node) => node.getAttribute("href") === href);
    assert.ok(link, `contact.html missing ${href}`);
    assert.equal(link.getAttribute("target"), "_blank", href);
    assert.equal(link.getAttribute("rel"), "noopener noreferrer", href);
    assert.equal(link.getAttribute("aria-label"), contactLabels[href], href);
    assert.ok(link.getAttribute("aria-label").includes(link.text.replace(/\s+/g, "")), href);
  }
});
