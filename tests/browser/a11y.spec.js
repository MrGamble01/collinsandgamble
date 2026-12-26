import fs from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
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
      if (!name.endsWith(".html")) continue;
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (rel === "index.html") found.push("/");
      else if (rel === "404.html") found.push("/404.html");
      else found.push("/" + rel.replace(/\/index\.html$/, "").replace(/\.html$/, ""));
    }
  };
  walk(root);
  return found.sort();
}

const pages = sitePages();

test("pages have no serious accessibility violations", async ({ page }) => {
  test.setTimeout(180_000);
  expect(pages.length).toBeGreaterThanOrEqual(18);
  const failures = [];
  for (const route of pages) {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(route);
    await page.evaluate(() => {
      document.querySelectorAll(".reveal").forEach((el) => el.classList.add("in"));
    });
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const serious = results.violations.filter((item) => item.impact === "serious" || item.impact === "critical");
    if (serious.length) {
      failures.push(
        `${route}\n` +
          serious
            .map((item) => `  ${item.id}: ${item.help} (${item.nodes.slice(0, 2).map((node) => node.target.join(" ")).join("; ")})`)
            .join("\n"),
      );
    }
  }
  expect(failures, failures.join("\n\n")).toEqual([]);
});

test("the search dialog is named, focused, and free of serious violations", async ({ page }) => {
  await page.goto("/");
  await page.locator("[data-palette-trigger]").click();
  const dialog = page.getByRole("dialog", { name: "Search Collins and Gamble" });
  await expect(dialog).toBeVisible();
  const input = dialog.getByRole("combobox", { name: "Search the site" });
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("aria-expanded", "true");
  await expect(dialog.getByRole("listbox", { name: "Suggestions" })).toBeVisible();

  await page.keyboard.press("?");
  const shortcutsDialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  const shortcuts = shortcutsDialog.getByRole("region", { name: "Keyboard shortcuts" });
  await expect(shortcuts).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(shortcutsDialog.getByRole("button", { name: "Hide keyboard shortcuts" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(shortcutsDialog.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(shortcuts).toBeFocused();
  const shortcutAxe = await new AxeBuilder({ page })
    .include("#cg-palette-dialog")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const shortcutSerious = shortcutAxe.violations.filter((item) => item.impact === "serious" || item.impact === "critical");
  expect(shortcutSerious.map((item) => item.id)).toEqual([]);
  await page.keyboard.press("?");
  await expect(dialog).toBeVisible();
  await expect(input).toBeFocused();
  await expect(shortcuts).toBeHidden();

  await input.fill("storefront");
  await expect(dialog.getByRole("option").first()).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Show keyboard shortcuts" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(input).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.locator("[data-palette-trigger]")).toBeFocused();

  await page.locator("[data-palette-trigger]").click();
  await expect(dialog).toBeVisible();
  const results = await new AxeBuilder({ page })
    .include("#cg-palette-dialog")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const serious = results.violations.filter((item) => item.impact === "serious" || item.impact === "critical");
  expect(serious.map((item) => item.id)).toEqual([]);
});

test("the contact form names its fields and keeps a keyboard path", async ({ page }) => {
  await page.goto("/contact");
  await page.keyboard.press("Tab");
  await expect(page.locator(".skip-link")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeFocused();

  for (const id of ["name", "email", "message"]) {
    const field = page.locator(`#${id}`);
    const label = page.locator(`label[for="${id}"]`);
    await expect(label).toBeVisible();
    await field.focus();
    await expect(field).toBeFocused();
  }

  await page.locator("#name").fill("Ada");
  await page.locator("#email").fill("not-an-email");
  await page.locator("form button[type=submit]").click();
  const message = await page.locator("#email").evaluate((input) => input.validationMessage);
  expect(message.length).toBeGreaterThan(0);
  await expect(page.locator("#email")).toBeFocused();
  await expect(page.locator("#email")).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("[data-status]")).toBeVisible();
  await expect(page.locator("[data-status]")).toHaveText(message);
});
