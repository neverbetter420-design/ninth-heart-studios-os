import { test, expect } from "@playwright/test";
import { previewCSS, renderNocturne } from "../helpers/nocturne-render.mjs";
import { createHash } from "node:crypto";

function expectApprovedChapterOne(background, width) {
  const images = [...background.matchAll(/url\(["']?(data:image\/[^"')]+)["']?\)/g)];
  expect(images).toHaveLength(1);
  const source = images[0][1];
  expect(source.startsWith("data:image/png;base64,")).toBe(true);
  const digest = createHash("sha256").update(Buffer.from(source.split(",")[1], "base64")).digest("hex");
  expect(digest).toBe(width <= 740 ? "700e06d16362e15d3a10500acedf5470d2d1011e6883126ec45e816bb3c0866e" : "e7e59728a863cf96287109481e04653654aa6d9c5104a4a96b45172be8ee5411");
}


// Actual page/shell markup, synthetic reads only. All network traffic is denied.
async function show(page, role, scenario = "normal", view = "home", section = "") {
  await page.route("**/*", (route) => route.abort());
  const { html } = await renderNocturne(role, scenario, view, section);
  await page.setContent(`<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${html}</body></html>`);
  await page.addStyleTag({ content: previewCSS });
  await page.evaluate(() => document.fonts.ready);
}
async function contrast(locator, backgroundSelector) {
  return locator.evaluate((el, selector) => {
    const rgb = (color) => color.match(/[\d.]+/g).slice(0, 3).map(Number);
    const luminance = (values) => values.map((n) => { n /= 255; return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; }).reduce((sum, n, i) => sum + n * [.2126, .7152, .0722][i], 0);
    const a = luminance(rgb(getComputedStyle(el).color));
    const b = luminance(rgb(getComputedStyle(selector ? el.closest(selector) : el).backgroundColor));
    return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
  }, backgroundSelector);
}

test("Muse NHS room remains fixed behind scrolling content at desktop and phone widths", async ({ page }) => {
  await show(page, "admin", "populated", "muse");
  const main = page.locator(".main-shell");
  await expect(page.locator("#workspace-content .muse-workroom")).toBeVisible();
  await expect(page.locator(".nhs-room-identity")).toHaveAttribute("data-room", "velvet");
  for (const width of [1440, 740, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => scrollTo(0, 0));
    const art = await main.evaluate((el) => {
      const decoration = getComputedStyle(el, "::before");
      return {
        artImage: decoration.backgroundImage,
        repeat: decoration.backgroundRepeat,
        attachment: decoration.backgroundAttachment,
        position: decoration.position,
        positionImage: decoration.backgroundPosition,
        imageSize: decoration.backgroundSize,
        decorationHeight: Number.parseFloat(decoration.height),
        pointerEvents: decoration.pointerEvents,
        animation: decoration.animationName,
      };
    });
    expect(art.artImage).toContain("data:image/svg+xml");
    expect(art.artImage).toContain("data:image/webp;base64");
    // The artwork and both NHS flourishes are one stationary composition.
    expect(art.repeat).toBe("no-repeat, no-repeat, no-repeat, no-repeat, no-repeat");
    expect(art.attachment).not.toContain("fixed");
    expect(art.position).toBe("fixed");
    expect(art.pointerEvents).toBe("none");
    expect(art.animation).toBe("none");
    expect(Math.abs(art.decorationHeight - 900)).toBeLessThanOrEqual(2);
    const sizes = art.imageSize.split(",").map(part => part.trim());
    expect(sizes).toHaveLength(5);
    expect(sizes[0]).toBe("100% 100%");
    expect(sizes[4]).toBe("100% 100%");
    for (const size of sizes.slice(1, 3))
      expect(size, "Decorative ornaments must preserve proportions").toMatch(/^\d+(?:\.\d+)?px(?: auto)?$/);
    expect(sizes[3]).toBe("contain");
    expect(await page.evaluate(() => document.documentElement.scrollWidth),
      "Muse must not overflow at " + width + "px").toBeLessThanOrEqual(width);

    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    const after = await main.evaluate(el => {
      const layer = getComputedStyle(el, "::before");
      return {
        artImage: layer.backgroundImage,
        repeat: layer.backgroundRepeat,
        attachment: layer.backgroundAttachment,
        position: layer.position,
        positionImage: layer.backgroundPosition,
        imageSize: layer.backgroundSize,
        decorationHeight: Number.parseFloat(layer.height),
        pointerEvents: layer.pointerEvents,
        animation: layer.animationName,
      };
    });
    expect(after, "Room scene must stay stable as content moves").toEqual(art);
  }
});

test("Muse keeps focus, drafting and saved work separate across narrow screens", async ({ page }) => {
  test.setTimeout(90000);
  for (const scenario of ["normal", "long", "empty", "error", "risk-error", "drafts-error", "preview", "invalid-target", "email-configured", "risk-order"]) {
    await show(page, "admin", scenario, "muse");
    const saved = page.locator("details.studio-saved-draft").first();
    if (await saved.count()) await saved.locator(":scope > summary").press("Enter");
    if (scenario === "email-configured") {
      await saved.locator(".studio-send > summary").press("Enter");
      await expect(saved.getByLabel("Recipient address", { exact: true })).toBeVisible();
      await expect(saved.getByRole("button", { name: "Confirm send", exact: true })).toBeVisible();
    } else await expect(page.locator(".studio-send")).toHaveCount(0);
    for (const width of [1440, 1024, 860, 620, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `Muse ${scenario} at ${width}px`).toBeLessThanOrEqual(width);
    }
    await expect(page.getByLabel("Draft kind", { exact: true })).toHaveValue("follow_up");
    if (scenario === "empty") await expect(page.getByRole("button", { name: "Generate draft", exact: true })).toBeDisabled();
    if (["error", "risk-error"].includes(scenario)) {
      await expect(page.getByRole("region", { name: "Top recommendation" })).toContainText("picture is incomplete");
      await expect(page.getByRole("link", { name: "Take the next step" })).toHaveCount(0);
    }
    if (scenario === "risk-order") await expect(page.getByRole("region", { name: "Top recommendation" })).toContainText("Unblock Critical project");
    if (scenario === "drafts-error") await expect(page.getByRole("region", { name: "Saved drafts", exact: true })).toContainText("Saved drafts could not load");
    if (scenario === "invalid-target") {
      await expect(page.getByRole("button", { name: "Save draft", exact: true })).toHaveCount(0);
      await expect(page.getByRole("alert")).toContainText("draft target is unavailable");
    }
    if (["preview", "long"].includes(scenario)) {
      await expect(page.getByLabel("Draft text", { exact: true })).toBeVisible();
      await expect(page.getByLabel("Target", { exact: true })).toHaveValue("lead:synthetic-muse-lead");
      await page.getByLabel("Draft text", { exact: true }).fill("A revised synthetic draft.");
      const button = page.getByRole("button", { name: "Save draft", exact: true });
      await button.scrollIntoViewIfNeeded(); await button.focus();
      expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
      expect(await button.evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe("none");
    }
    await page.getByRole("navigation", { name: "Muse destinations" }).getByRole("link", { name: "Saved drafts", exact: true }).click();
    await expect(page.locator("#muse-saved h3")).toBeInViewport();
  }
});

test("Settings distinguishes read checks, configuration presence and manual releases", async ({ page }) => {
  for (const scenario of ["normal", "long", "error", "email-configured"]) {
    await show(page, "admin", scenario, "settings");
    for (const width of [1440, 1024, 860, 620, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `Settings ${scenario} at ${width}px`).toBeLessThanOrEqual(width);
    }
    const services = page.getByRole("region", { name: "Connections", exact: true });
    await expect(services).toContainText(scenario === "error" ? "Read check unavailable" : "Read check passed");
    await expect(services).toContainText(scenario === "email-configured" ? "Settings present" : "Not configured");
    await expect(services).toContainText("Manual release");
    await expect(services).not.toContainText("Deployed");
    await expect(page.locator('.studio-page input[type="password"]')).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Save|Deploy|Enable/ })).toHaveCount(0);
    await page.getByRole("navigation", { name: "Settings destinations" }).getByRole("link", { name: "Connections", exact: true }).click();
    await expect(page.locator("#studio-connections h3")).toBeInViewport();
  }
});

test("Document directories keep creation, archives, filters and errors readable", async ({ page }) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const view of ["contracts", "forms", "templates"]) {
    for (const scenario of ["populated", "long", "empty", "archived", "filtered", "error", "form-error"]) {
      await show(page, "admin", scenario, view);
      const nav = page.getByRole("navigation", { name: "Document tools" });
      await expect(nav.locator('a[aria-current="page"]')).toHaveCount(1);
      await expect(nav.getByRole("link")).toHaveCount(3);
      const creators = page.locator(".nocturne-create-panel");
      for (const create of await creators.all()) {
        if (scenario === "form-error") await expect(create).toHaveAttribute("open", "");
        else { await expect(create).not.toHaveAttribute("open", ""); await create.locator("summary").press("Enter"); }
        for (const input of await create.locator("input:not([type=hidden]), select, textarea").all()) {
          expect(await input.evaluate(el => !!el.labels?.length), `${view} has a visible field label`).toBe(true);
          const label = await input.evaluate(el => el.labels[0].querySelector("span").textContent.trim());
          await expect(input).toHaveAccessibleName(label);
        }
      }
      for (const width of [1440, 1024, 860, 620, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${view} ${scenario} at ${width}px`).toBeLessThanOrEqual(width);
      }
      if (scenario === "error") {
        await expect(page.getByRole("alert").last()).toContainText("could not load");
        await expect(page.locator(".metric-card strong").first()).toHaveText("—");
        await expect(page.locator(".paperwork-row")).toHaveCount(0);
      }
      if (scenario === "archived" && view !== "contracts") {
        await expect(page.locator(".paperwork-row")).toHaveCount(1);
        await expect(page.locator(".paperwork-row > a")).toHaveAttribute("href", new RegExp(`^/${view}/synthetic-`));
        const category = page.getByRole("navigation", { name: view === "forms" ? "Form category" : "Template category" });
        await expect(category.getByRole("link", { name: "Contracts", exact: true })).toHaveAttribute("href", /state=archived/);
      }
      if (scenario === "filtered" && view === "forms") await expect(page.locator(".paperwork-row")).toHaveCount(0);
      const button = creators.first().getByRole("button").first();
      await button.scrollIntoViewIfNeeded();
      expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
      if (await button.isEnabled()) { await button.focus(); expect(await button.evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe("none"); }
    }
  }
});

test("Contract workspaces keep sent terms locked and signature evidence legible", async ({ page }) => {
  for (const scenario of ["normal", "long", "sent", "signed", "voided", "template-choices-error", "opportunity"]) {
    await show(page, "admin", scenario, "contract-detail");
    for (const details of await page.locator(".paperwork-page details").all()) await details.locator("summary").press("Enter");
    for (const width of [1440, 1024, 860, 620, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `contract ${scenario} at ${width}px`).toBeLessThanOrEqual(width);
    }
    const editable = ["normal", "long", "template-choices-error", "opportunity"].includes(scenario);
    await expect(page.getByRole("button", { name: "Save draft", exact: true })).toHaveCount(editable ? 1 : 0);
    await expect(page.getByRole("button", { name: "Send for signature", exact: true })).toHaveCount(editable ? 1 : 0);
    await expect(page.locator('textarea[name="body"]')).toHaveCount(editable ? 1 : 0);
    if (editable) await expect(page.getByLabel("Terms", { exact: true })).toBeVisible();
    if (scenario === "signed") {
      await expect(page.getByRole("region", { name: "Signature audit" })).toContainText("Jamie Morgan");
      await expect(page.locator("#contract-signature code")).toHaveText("a".repeat(64));
      await expect(page.locator(".paperwork-controls")).toHaveCount(0);
    }
    if (scenario === "template-choices-error") await expect(page.getByRole("alert")).toContainText("Text templates could not load");
    if (scenario === "opportunity") {
      await expect(page.getByRole("link", { name: "Open project" })).toHaveCount(0);
      await expect(page.getByRole("region", { name: "Send contract" })).toContainText("Client signing requires a project with portal access");
    } else await expect(page.getByRole("link", { name: "Open project" })).toHaveAttribute("href", "/projects/synthetic-a?section=documents#workspace-resources");
  }
});

test("Form and text editors keep inactive sending, field controls and private references clear", async ({ page }) => {
  test.setTimeout(90000);
  for (const view of ["form-detail", "template-detail"]) {
    const scenarios = view === "form-detail" ? ["normal", "long", "no-fields", "archived", "imported", "source-error", "projects-error", "submissions-error", "quiet"] : ["normal", "long", "archived"];
    for (const scenario of scenarios) {
      await show(page, "admin", scenario, view);
      for (const details of await page.locator(".paperwork-page details").all()) if (!await details.getAttribute("open").then(v => v !== null)) await details.locator("summary").press("Enter");
      for (const width of [1440, 1024, 860, 620, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${view} ${scenario} at ${width}px`).toBeLessThanOrEqual(width);
      }
      if (view === "form-detail") {
        const send = page.getByRole("region", { name: "Send form", exact: true });
        const disabled = ["archived", "imported", "source-error", "projects-error", "quiet"].includes(scenario);
        if (disabled) await expect(send.getByRole("button", { name: "Send form", exact: true })).toBeDisabled();
        else await expect(send.getByRole("button", { name: "Send form", exact: true })).toBeEnabled();
        await expect(page.getByLabel("Field type", { exact: true })).toHaveValue("text");
        await expect(page.getByLabel("Field type", { exact: true }).locator("option")).toHaveCount(8);
        await expect(page.locator('input[name="template_id"]')).not.toHaveCount(0);
        if (scenario === "imported") {
          await expect(page.getByRole("link", { name: /Brand reference.pdf/ })).toHaveAttribute("target", "_blank");
          await expect(page.getByRole("button", { name: "Activate form", exact: true })).toBeVisible();
        }
        if (scenario === "source-error") await expect(page.getByRole("alert")).toContainText("source PDF link is unavailable");
        if (scenario === "submissions-error") await expect(page.getByRole("alert")).toContainText("Submissions could not load");
        const nav = page.getByRole("navigation", { name: "Form workspace destinations" });
        await nav.getByRole("link", { name: "Fields", exact: true }).click();
        await expect(page.locator("#form-fields h3")).toBeInViewport();
      } else {
        await expect(page.getByRole("button", { name: scenario === "archived" ? "Restore template" : "Archive template", exact: true })).toBeVisible();
        await expect(page.getByLabel("Reusable text", { exact: true })).toHaveValue(/Project scope|UnbrokenTemplateBody/);
      }
    }
  }
});

test("Unavailable document records use recovery boundaries instead of false not-found states", async () => {
  for (const view of ["contract-detail", "form-detail", "template-detail"]) {
    await expect(renderNocturne("admin", "error", view)).rejects.toThrow("could not load");
    await expect(renderNocturne("admin", "empty", view)).rejects.toThrow("Synthetic project not found");
  }
});

test("Client directory and workspaces keep projects and access controls usable", async ({ page }) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const view of ["clients", "client-detail"]) {
    for (const scenario of view === "clients" ? ["normal", "long", "empty", "form-error"] : ["normal", "long", "quiet", "members-error", "error", "archived"]) {
      await show(page, "admin", scenario, view);
      for (const width of [1440, 1024, 860, 620, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${view} ${scenario} at ${width}px`).toBeLessThanOrEqual(width);
      }
      if (view === "clients") {
        const create = page.locator('details[aria-label="New client"]');
        if (scenario !== "form-error") await create.locator("summary").press("Enter");
        await expect(create.getByLabel("Client / business name")).toBeVisible();
        if (scenario !== "empty") await expect(page.locator(".management-client-row .management-text-link").first()).toHaveAttribute("href", "/clients/synthetic-client");
      } else {
        const email = page.getByLabel("Member's account email");
        if (scenario === "members-error") {
          await expect(email).toBeDisabled();
          await expect(page.getByRole("button", { name: "Add member", exact: true })).toBeDisabled();
          await expect(page.getByRole("alert")).toContainText("Could not load portal members");
          await expect(page.getByRole("button", { name: "Remove", exact: true })).toHaveCount(0);
        } else await expect(email).toBeEnabled();
        if (scenario === "error") await expect(page.getByRole("alert")).toContainText("Projects could not load");
        if (scenario === "archived") {
          await expect(page.getByRole("link", { name: "New project" })).toHaveCount(0);
          await expect(page.getByRole("button", { name: "Restore client" })).toBeVisible();
        }
        await page.getByRole("navigation", { name: "Client workspace destinations" }).getByRole("link", { name: "Portal access" }).click();
        await expect(page.locator("#client-access h3")).toBeInViewport();
      }
    }
  }
});

test("Pipeline keeps real phases, bounded progress and move controls in view", async ({ page }) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const scenario of ["populated", "long", "stages", "empty", "error", "context", "form-error", "client-choices-error"]) {
    await show(page, "admin", scenario, "pipeline");
    for (const width of [1440, 1024, 860, 620, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${scenario} pipeline at ${width}px`).toBeLessThanOrEqual(width);
    }
    const create = page.locator('details[aria-label="New project"]');
    if (["context", "form-error"].includes(scenario)) await expect(create).toHaveAttribute("open", "");
    if (scenario === "context") await expect(create.getByLabel("Client", { exact: true })).toHaveValue("synthetic-client");
    if (scenario === "client-choices-error") {
      await create.locator("summary").press("Enter");
      await expect(create.getByRole("button", { name: "Create project" })).toBeDisabled();
      await expect(create.getByRole("alert")).toContainText("Client choices could not load");
    }
    if (scenario === "error") {
      await expect(page.getByRole("alert")).toContainText("Project data could not load");
      await expect(page.locator(".pipeline-board")).toHaveCount(0);
      await expect(page.locator(".metric-card strong").first()).toHaveText("—");
    }
    if (scenario === "stages") {
      await expect(page.locator(".pipeline-phase")).toHaveCount(9);
      await expect(page.locator("#phase-unassigned")).toContainText("Sample legacy_phase project");
      await expect(page.locator("#phase-discovery")).not.toContainText("legacy_phase");
      await expect(page.locator("#phase-on_hold .management-due-overdue")).toHaveCount(0);
      await expect(page.locator("#phase-discovery [role=progressbar]")).toHaveAttribute("aria-valuenow", "100");
      await page.locator("#phase-unassigned summary").press("Enter");
      await expect(page.locator("#phase-unassigned select")).toHaveValue("");
    }
    const move = page.locator(".pipeline-move-disclosure").first();
    if (await move.count()) {
      await move.locator("summary").press("Enter");
      await move.locator("select").selectOption("build");
      const button = move.getByRole("button", { name: "Move", exact: true });
      await button.scrollIntoViewIfNeeded();
      await button.focus();
      expect(await button.evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe("none");
      expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
      expect(await move.locator("form").evaluate(el => new FormData(el).get("status"))).toBe("build");
    }
  }
});

test("Scanner glass workspaces retain safety, scoring and manual Deep Scan across screens", async ({ page }) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const scenario of ["normal", "long", "empty", "error"]) {
    await show(page, "admin", scenario, "scanner");
    await expect(page.getByRole("heading", { name: "Scan studio.", exact: true })).toBeVisible();
    const workspaces = page.getByRole("navigation", { name: "Scanner workspaces" });
    await expect(workspaces.getByRole("link")).toHaveCount(4);
    await expect(workspaces.getByRole("link", { name: "Scan studio" })).toHaveAttribute("aria-current", "page");
    const scan = page.getByRole("button", { name: "Scan", exact: true });
    await scan.focus();
    expect((await scan.boundingBox()).height).toBeGreaterThanOrEqual(44);
    expect(await scan.evaluate(el => getComputedStyle(el).backgroundImage)).toContain("gradient");
    const radius = await page.getByRole("region", { name: "Run a scan" })
      .evaluate(el => parseFloat(getComputedStyle(el).borderTopLeftRadius));
    expect(radius, "Glass scanner geometry remains rounded").toBeGreaterThanOrEqual(19);
    expect(radius).toBeLessThanOrEqual(30);
    const deep = page.getByRole("region", { name: "Resumable deep scan jobs" });
    if (["normal", "long"].includes(scenario)) {
      const readyJob = deep.locator(".scanner-deep-job").filter({ hasText: "Puyallup, WA" });
      await expect(readyJob).toContainText("12/25");
      await expect(readyJob.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "12");
      await expect(readyJob.getByRole("progressbar")).toHaveAttribute("aria-valuemax", "25");
      await expect(readyJob.getByRole("button", { name: "Process next six" })).toBeVisible();
      await expect(readyJob.getByRole("button", { name: "Cancel" })).toBeVisible();
      const paused = deep.locator(".scanner-deep-job").filter({ hasText: "Lakewood, WA" });
      await expect(paused.getByRole("button", { name: "Resume" })).toBeVisible();
      await expect(paused.getByRole("button", { name: "Cancel" })).toBeVisible();
      const expired = deep.locator(".scanner-deep-job").filter({ hasText: "Tacoma, WA" });
      await expect(expired).toContainText("Expired · retry or cancel");
      await expect(expired.getByRole("button", { name: "Retry expired batch" })).toBeVisible();
      await expect(expired.getByRole("button", { name: "Cancel" })).toBeVisible();
      await expect(expired.getByRole("button", { name: "Pause" })).toHaveCount(0);
    }
    const deepDetails = page.locator(".scanner-deep-disclosure");
    await expect(deepDetails).not.toHaveAttribute("open", "");
    await deepDetails.locator("summary").press("Enter");
    await expect(page.getByRole("button", { name: "Create resumable deep scan" })).toBeVisible();
    for (const width of [1440, 1024, 620, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `Scan studio ${scenario} at ${width}px`).toBeLessThanOrEqual(width);
    }

    // Saved prospects are a distinct task, not a stacked section of Scan Studio.
    await show(page, "admin", scenario, "scanner", "prospects");
    await expect(page.getByRole("heading", { name: "Saved prospects." })).toBeVisible();
    const prospects = page.locator("article.prospect-card");
    if (["normal", "long"].includes(scenario)) {
      const studio = prospects.filter({ hasText: "Mira Studio" });
      // Social verification is intentionally collapsed until requested.
      // Locate the record by its disclosure content, then open it before
      // asserting keyboard-accessible links inside the disclosure.
      const unverified = prospects.filter({
        has: page.locator('a[href="https://www.facebook.com/cedarandstone/"]'),
      });
      await unverified.locator(".nhs-social-disclosure summary").click();
      await expect(studio).toHaveCount(1);
      await expect(unverified).toHaveCount(1);
      await expect(page.getByRole("link", { name: "Newest scans" })).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("link", { name: "Highest opportunity" })).toBeVisible();
      await expect(unverified.locator(".score")).toHaveText("10");
      await expect(unverified).toContainText("Needs verification");
      await expect(unverified).toContainText("Website unconfirmed · low priority");
      await expect(unverified.getByRole("link", { name: "Facebook ↗", exact: true }))
        .toHaveAttribute("href", "https://www.facebook.com/cedarandstone/");
      await expect(unverified.getByRole("link", { name: "Search Instagram ↗", exact: true }))
        .toHaveAttribute("href", /site%3Ainstagram.com/);
      await expect(unverified.getByRole("button", { name: "Re-analyze & check socials" }))
        .toBeVisible();
    } else {
      await expect(prospects).toHaveCount(0);
      if (scenario === "error") {
        await expect(page.getByRole("alert")).toContainText("Prospects could not load");
        await expect(page.locator(".section-head .count")).toHaveText("—");
        await expect(page.getByText(/No prospects yet/)).toHaveCount(0);
      }
    }
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `Saved prospects ${scenario} at ${width}px`).toBeLessThanOrEqual(width);
    }

    // Best Fits uses the same qualified shortlist safety logic in its own view.
    await show(page, "admin", scenario, "scanner", "best");
    await expect(page.getByRole("heading", { name: "Best fits." })).toBeVisible();
    const challenger = page.getByRole("region", { name: "Qualified category challengers" });
    const depth = challenger.getByRole("navigation", { name: "Best-fit shortlist length" });
    await expect(depth.getByRole("link", { name: "3", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(depth.getByRole("link", { name: "10", exact: true }))
      .toHaveAttribute("href", "/leads/discover?workspace=best&shortlist=10#qualified-shortlists");
    await expect(depth.getByRole("link", { name: "20", exact: true }))
      .toHaveAttribute("href", "/leads/discover?workspace=best&shortlist=20#qualified-shortlists");
    if (["normal", "long"].includes(scenario)) {
      await expect(challenger).toContainText("Mira Studio");
      await expect(challenger).toContainText("Salons & Barbers");
      await expect(challenger).not.toContainText("Cedar & Stone");
    }
    await expect(page.locator(".scanner-controls")).toHaveCount(0);
  }
});

test("Lead Intelligence keeps capture, queue and error states usable at every width", async ({ page }) => {
  for (const scenario of ["populated", "long", "empty", "error", "form-error"]) {
    await show(page, "admin", scenario, "leads");
    const capture = page.getByRole("region", { name: "Quick capture" });
    const extras = capture.locator("details");
    if (scenario === "form-error") await expect(extras).toHaveAttribute("open", "");
    else await expect(extras).not.toHaveAttribute("open", "");
    if (scenario !== "form-error") await extras.locator("summary").press("Enter");
    await expect(capture.getByLabel("Business email")).toBeVisible();
    await capture.getByLabel("Business email").fill("preview@example.invalid");
    for (const width of [1440, 1024, 860, 620, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${scenario} lead queue at ${width}px`).toBeLessThanOrEqual(width);
      const button = capture.getByRole("button", { name: "Capture lead" });
      await button.scrollIntoViewIfNeeded();
      await button.focus();
      expect(await button.evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe("none");
      expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    if (scenario === "error") {
      await expect(page.getByRole("alert")).toContainText("Lead data could not load");
      await expect(page.getByText("No active leads.", { exact: true })).toHaveCount(0);
      await expect(page.locator(".metric-card strong").first()).toHaveText("—");
    }
    if (scenario === "empty") await expect(page.getByText("No active leads.", { exact: true })).toBeVisible();
    if (scenario === "populated") {
      await expect(page.locator(".lead-open-link")).toHaveCount(3);
      await expect(page.locator(".lead-open-link").first()).toHaveAttribute("href", "/leads/synthetic-lead-0");
    }
    await extras.locator("summary").press("Enter");
    expect(await capture.locator("form").evaluate(el => new FormData(el).get("email"))).toBe("preview@example.invalid");
  }
});

test("Lead conversation retains all outcomes, scheduling and deliberate conversion on mobile", async ({ page }) => {
  for (const scenario of ["populated", "long", "normal"]) {
    await show(page, "admin", scenario, "lead-detail");
    await expect(page.locator(".quick-outcome-grid form")).toHaveCount(6);
    const conversion = page.locator("details.lead-conversion");
    await conversion.locator("summary").press("Enter");
    for (const width of [1440, 1024, 860, 620, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${scenario} lead detail at ${width}px`).toBeLessThanOrEqual(width);
      for (const button of await page.locator(".nocturne-leads button").all()) {
        await button.scrollIntoViewIfNeeded();
        expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
      }
    }
    await expect(page.getByLabel("Project name (optional)")).toBeVisible();
    await expect(page.getByLabel("Pacific time")).toHaveAttribute("type", "datetime-local");
    for (const id of await page.locator('input[name="lead_id"]').all()) await expect(id).toHaveValue("synthetic-lead-0");
    expect(await contrast(page.locator(".lead-detail-list dt").first(), ".app-shell")).toBeGreaterThanOrEqual(4.5);
    await expect(page.locator(".timeline-row")).toHaveCount(scenario === "populated" ? 3 : 0);
  }
});

test("Atelier top navigation retains readable identity and sign out", async ({ page }) => {
  await show(page, "client");
  expect(await contrast(page.locator(".nhs-room-brand"), ".nhs-context-bar")).toBeGreaterThanOrEqual(4.5);
  const signOut = page.locator(".nhs-sign-out");
  await signOut.scrollIntoViewIfNeeded();
  expect(await contrast(signOut)).toBeGreaterThanOrEqual(4.5);
  await signOut.hover();
  expect(await contrast(signOut)).toBeGreaterThanOrEqual(4.5);
  await signOut.focus();
  expect(await signOut.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe("none");
  expect((await signOut.boundingBox()).height).toBeGreaterThanOrEqual(44);
});

for (const role of ["client", "admin"]) {
  test(role + " project journey and open file workspace fit at narrow widths", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const scenario of ["normal", "long", "populated"]) {
      await show(page, role, scenario, "project", "files");
      await expect(page.getByRole("region", { name: "Project journey" })).toBeVisible();
      await expect(page.locator('.studio-journey li[aria-current="step"]')).toHaveCount(1);
      await expect(page.getByRole("navigation", { name: "Project destinations" })).toBeVisible();
      await expect(page.locator(role === "client" ? "details#project-resources" : "details#workspace-resources")).toHaveAttribute("open", "");
      await expect(page.locator(".studio-gallery-images img")).toHaveCount(scenario === "populated" ? 1 : 0);
      for (const width of [1440, 1024, 860, 620, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${role} ${scenario} project fits at ${width}px`).toBeLessThanOrEqual(width);
        for (const link of await page.getByRole("navigation", { name: "Project destinations" }).getByRole("link").all()) {
          await link.scrollIntoViewIfNeeded();
          await link.focus();
          expect(await link.evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe("none");
        }
      }
    }
  });
}

test("Command Center progress and disclosure fit at desktop and narrow widths", async ({ page }) => {
  await show(page, "admin", "populated");
  const rows = page.locator(".nocturne-command-center .velvet-project-journey");
  await expect(rows).toHaveCount(3);
  await expect(rows.locator(".velvet-project-journey__number")).toHaveText(["01", "02", "03"]);
  await expect(page.getByRole("progressbar", { name: "Recorded progress for Cedar & Stone Website" })).toHaveAttribute("aria-valuenow", "72");
  await expect(page.getByRole("progressbar", { name: "Recorded progress for Mira Studio" })).toHaveAttribute("aria-valuenow", "46");
  await expect(page.getByRole("progressbar", { name: "Recorded progress for Northline Editions" })).toHaveAttribute("aria-valuenow", "18");
  await show(page, "admin", "long");
  for (const width of [1440, 1280, 1024, 900, 860, 620, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const panel = await page.locator(".project-panel").boundingBox();
    const percentage = await page.locator(".project-row b").boundingBox();
    expect(percentage.x + percentage.width, `100% fits inside Project Pulse at ${width}px`).toBeLessThanOrEqual(panel.x + panel.width - 10);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const toggle = page.locator(".nocturne-insights-toggle");
    expect(await toggle.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const summary = page.locator(".nocturne-insights > summary");
    await summary.scrollIntoViewIfNeeded();
    await summary.click();
    await expect(page.locator(".nocturne-insights")).toHaveAttribute("open", "");
    await summary.press("Enter");
    await expect(page.locator(".nocturne-insights")).not.toHaveAttribute("open", "");
  }
  expect(await contrast(page.locator(".living-status__metric dt").first(), ".main-shell")).toBeGreaterThanOrEqual(4.5);
});

test("Atelier long titles, empty and error states fit at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  for (const scenario of ["long", "empty", "error"]) {
    await show(page, "client", scenario);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await expect(page.locator(".atelier-welcome-cta")).toBeVisible();
    if (scenario === "long") await expect(page.getByRole("link", { name: "Review approval" })).toBeVisible();
    if (scenario === "long") {
      const compass = page.locator(".nhs-atelier-compass");
      await expect(compass).toBeVisible();
      await expect(compass.locator('button[aria-pressed="true"]')).toContainText("Next");
      await expect(compass.getByRole("button", { name: /Journey/ })).toBeVisible();
      await expect(compass.getByRole("button", { name: /Connect/ })).toBeVisible();
      await expect(compass.getByRole("link", { name: "Review approval" })).toHaveAttribute("href", "/portal/approvals");
      // Offline preview renders static HTML. Interaction switching requires a hydrated React runtime.
    }
    if (scenario === "empty") await expect(page.getByRole("heading", { name: "Your story begins here." })).toBeVisible();
    if (scenario === "error") await expect(page.getByRole("alert")).toContainText("Projects are temporarily unavailable.");
  }
});

test("Nocturne Priority Halo keeps all three ranked leads readable and reachable", async ({ page }) => {
  await show(page, "admin", "populated");
  const halo = page.locator(".nhs-priority-halo");
  const nodes = halo.locator(".nhs-priority-halo__node");
  const link = halo.locator(".nhs-priority-halo__open");
  await expect(halo).toBeVisible();
  await expect(nodes).toHaveCount(3);
  await expect(nodes.nth(0)).toHaveAttribute("aria-pressed", "true");
  await expect(halo.locator(".nhs-priority-halo__detail h4")).not.toBeEmpty();
  await expect(link).toHaveAttribute("href", /\/leads\/synthetic-lead-0$/);

  for (const width of [1440, 900, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), "Halo page overflow at " + width).toBeLessThanOrEqual(width);
    for (const node of await nodes.all()) {
      await node.scrollIntoViewIfNeeded();
      await expect(node).toBeInViewport();
      const box = await node.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(40);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(40);
    }
    await expect(halo.locator(".nhs-priority-halo__detail")).toBeVisible();
    expect(await contrast(halo.locator(".nhs-priority-halo__detail strong"), ".nhs-command-surface")).toBeGreaterThanOrEqual(4.5);
    await link.scrollIntoViewIfNeeded();
    await expect(link).toBeInViewport();
    await link.focus();
    expect(await link.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe("none");
  }
});

test("Radar shortlist keeps intake, bid stages and loaded metrics clear", async ({ page }) => {
  for (const scenario of ["populated", "long", "empty", "error", "filtered", "invalid-stage", "form-error", "unsafe-url"]) {
    await show(page, "admin", scenario, "opportunities");
    const intake = page.locator(".nocturne-create-panel");
    if (!(await intake.getAttribute("open") === "")) await intake.locator(":scope > summary").press("Enter");
    await expect(page.getByLabel("Opportunity title", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Source", { exact: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Bid stage filter" }).locator('[aria-current="page"]')).toHaveCount(1);
    for (const width of [1440, 1024, 860, 620, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `Radar ${scenario} at ${width}px`).toBeLessThanOrEqual(width);
    }
    if (scenario === "filtered") {
      await expect(page.locator(".radar-row")).toHaveCount(1);
      await expect(page.locator(".metric-card strong").first()).toHaveText("2");
      await expect(page.getByRole("link", { name: "Qualified", exact: true })).toHaveAttribute("aria-current", "page");
    }
    if (scenario === "error") {
      await expect(page.getByRole("alert")).toContainText("could not load");
      await expect(page.locator(".metric-card strong").first()).toHaveText("—");
      await expect(page.locator(".radar-row")).toHaveCount(0);
      await expect(page.getByText("Room for the right work.", { exact: true })).toHaveCount(0);
    }
    if (scenario === "unsafe-url") await expect(page.getByRole("link", { name: "View listing", exact: true })).toHaveCount(0);
    if (scenario === "invalid-stage") await expect(page.getByRole("alert")).toContainText("Showing all loaded");
    const submit = page.getByRole("button", { name: "Track opportunity", exact: true });
    await submit.scrollIntoViewIfNeeded(); await submit.focus();
    expect((await submit.boundingBox()).height).toBeGreaterThanOrEqual(44);
    expect(await submit.evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe("none");
  }
});

test("Opportunity workspaces separate scoring, saved proposals and bid records", async ({ page }) => {
  for (const scenario of ["normal", "long", "empty", "error", "proposals-error", "sent", "unscored", "unsafe-url"]) {
    await show(page, "admin", scenario, "opportunity-detail");
    if (scenario === "error") {
      await expect(page.getByRole("alert")).toContainText("details could not load");
      await expect(page.getByRole("button", { name: "Move stage", exact: true })).toHaveCount(0);
      continue;
    }
    for (const details of await page.locator(".radar-page details").all()) await details.locator(":scope > summary").press("Enter");
    for (const width of [1440, 1024, 860, 620, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `Opportunity ${scenario} at ${width}px`).toBeLessThanOrEqual(width);
    }
    await expect(page.getByLabel("Project fit (0–20)", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Bid stage", { exact: true })).toHaveValue("qualified");
    await expect(page.getByRole("region", { name: "Proposal workspace", exact: true })).toContainText("does not deliver it");
    if (scenario === "sent") {
      await expect(page.getByRole("button", { name: "Save proposal draft", exact: true })).toHaveCount(0);
      await expect(page.locator(".studio-draft-body")).toContainText("clear scope");
    } else if (!["empty", "proposals-error"].includes(scenario)) {
      await expect(page.getByLabel("Proposal text", { exact: true })).toBeVisible();
      await page.getByLabel("Proposal text", { exact: true }).fill("A careful synthetic proposal.");
    }
    if (scenario === "proposals-error") {
      await expect(page.getByRole("alert")).toContainText("Proposal drafts could not load");
      await expect(page.getByRole("button", { name: "Create draft", exact: true })).toHaveCount(0);
    }
    if (scenario === "unsafe-url") await expect(page.getByRole("link", { name: "View original listing", exact: true })).toHaveCount(0);
    const nav = page.getByRole("navigation", { name: "Opportunity destinations" });
    await nav.getByRole("link", { name: "Bid record", exact: true }).click();
    await expect(page.locator("#radar-record h3")).toBeInViewport();
  }
});

test("Automation workroom distinguishes availability, history and partial read failures", async ({ page }) => {
  test.setTimeout(90000);
  for (const scenario of ["normal", "long", "empty", "error", "runs-error", "notifications-error", "enabled", "failed-run", "read", "email-configured"]) {
    await show(page, "admin", scenario, "automations");
    for (const details of await page.locator(".engine-controls").all()) await details.locator(":scope > summary").press("Enter");
    for (const width of [1440, 1024, 860, 620, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `Automations ${scenario} at ${width}px`).toBeLessThanOrEqual(width);
    }
    const registry = page.getByRole("region", { name: "Automation registry", exact: true });
    await expect(registry).toContainText("even when the flag is off");
    await expect(page.getByRole("region", { name: "External integrations", exact: true })).toContainText(scenario === "email-configured" ? "Settings present" : "Not configured");
    if (scenario === "error") {
      await expect(registry.getByRole("alert")).toContainText("registry could not load");
      await expect(page.getByRole("button", { name: "Run now", exact: true })).toHaveCount(0);
      await expect(page.locator(".metric-card strong").first()).toHaveText("—");
    }
    if (scenario === "runs-error") {
      await expect(page.getByRole("region", { name: "Run history", exact: true }).getByRole("alert")).toContainText("could not load");
      await expect(page.getByRole("button", { name: "Run now", exact: true })).toBeVisible();
    }
    if (scenario === "notifications-error") await expect(page.getByRole("button", { name: "Mark all notifications read", exact: true })).toHaveCount(0);
    if (scenario === "enabled") await expect(page.getByRole("button", { name: "Disable automation", exact: true })).toBeVisible();
    if (scenario === "read") {
      await expect(page.getByRole("button", { name: "Mark read", exact: true })).toHaveCount(0);
      await expect(page.locator(".engine-signal h4 a")).toHaveAttribute("href", "/leads");
    }
    if (scenario === "failed-run") await expect(page.locator(".engine-run .studio-status")).toHaveText("Error");
    // Inspect manual-run and enabled controls, never invoke either in source previews.
    const run = page.getByRole("button", { name: "Run now", exact: true });
    if (await run.count()) { await run.scrollIntoViewIfNeeded(); await run.focus(); expect((await run.boundingBox()).height).toBeGreaterThanOrEqual(44); expect(await run.evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe("none"); }
    await page.getByRole("navigation", { name: "Automation destinations" }).getByRole("link", { name: "Run history", exact: true }).click();
    await expect(page.locator("#engine-history h3")).toBeInViewport();
  }
});

test("Shared navigation keeps workspace names, nested paperwork and return paths aligned", async ({ page }) => {
  test.setTimeout(90000);
  const cases = [
    ["admin", "/", "Command Center", "/", []],
    ["admin", "/leads/discover", "Lead Scanner", "/leads/discover", ["/"]],
    ["admin", "/clients/synthetic-client", "Client workspace", "/clients", ["/", "/clients"]],
    ["admin", "/leads/synthetic-lead", "Lead workspace", "/leads", ["/", "/leads"]],
    ["admin", "/opportunities/synthetic-opportunity", "Opportunity workspace", "/opportunities", ["/", "/opportunities"]],
    ["admin", "/projects/synthetic-project", "Project workspace", "/projects", ["/", "/projects"]],
    ["admin", "/templates", "Text templates", "/templates", ["/"]],
    ["admin", "/templates/synthetic-template", "Template workspace", "/templates", ["/", "/templates"]],
    ["admin", "/forms/synthetic-form", "Form workspace", "/forms", ["/", "/forms"]],
    ["admin", "/contracts/synthetic-contract", "Contract workspace", "/contracts", ["/", "/contracts"]],
    ["admin", "/settings", "Settings", "/settings", ["/"]],
    ["client", "/portal", "Home", "/portal", []],
    ["client", "/portal/projects/synthetic-project", "Project workspace", "/portal/projects", ["/portal", "/portal/projects"]],
    ["client", "/portal/messages", "Messages", "/portal/messages", ["/portal"]],
    ["client", "/portal/files", "Files", "/portal/files", ["/portal"]],
    ["client", "/portal/approvals", "Approvals", "/portal/approvals", ["/portal"]],
    ["client", "/portal/documents", "Documents", "/portal/documents", ["/portal"]],
    ["client", "/portal/contracts", "Contracts", "/portal/documents", ["/portal", "/portal/documents"]],
    ["client", "/portal/forms", "Forms", "/portal/documents", ["/portal", "/portal/documents"]],
  ];
  for (const [role, path, current, active, returns] of cases) {
    await show(page, role, "normal", "navigation", path);
    await expect(page.locator(".nhs-room-brand img")).toHaveJSProperty("naturalWidth", 160);
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb", exact: true });
    await expect(crumbs.locator('[aria-current="page"]')).toHaveText(current);
    expect(await crumbs.locator("a").evaluateAll(links => links.map(a => a.getAttribute("href")))).toEqual(returns);
    await expect(page.locator('.nhs-directory-grid a[aria-current="page"]')).toHaveAttribute("href", active);
    if (role === "client") await expect(page.locator('.nhs-directory-grid a[href="/leads"]')).toHaveCount(0);
    for (const width of [1440, 860, 390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path} at ${width}px`).toBeLessThanOrEqual(width);
    }
  }
});


test("Decorative welcome artwork stays in the entrance, not over working surfaces", async ({ page }, testInfo) => {
  test.setTimeout(90000);
  const welcomeCases = [
    ["admin", ".nocturne-overview", ".nhs-command-surface", "#f9f4ee"],
    ["client", ".atelier-hero", ".atelier-feature-project", "#fffaf7"],
  ];
  for (const [role, heroSelector, workSelector, paperColor] of welcomeCases) {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await show(page, role, "populated", "home");
      const shell = page.locator(".app-shell.nhs-theme-" + role);
      await expect(shell).toHaveCount(1);
      const hero = page.locator(heroSelector);
      await expect(hero).toBeVisible();
      const heroImage = await hero.evaluate(() => getComputedStyle(document.querySelector(".main-shell"), "::before").backgroundImage);
      if (role === "admin") {
        expectApprovedChapterOne(heroImage, width);
        expect(heroImage, "Observatory atmospheric scrim must remain visible").toContain("radial-gradient");
      } else {
        expect(heroImage, "Client arrival keeps photographic atmosphere").toContain("data:image/webp;base64");
      }
      // The percent-encoded SVG includes literal parentheses from gradient functions.
      // Capture the complete quoted CSS URL; ending at the first ")" corrupts the image.
      const decoded = await hero.evaluate(async (el,isClient) => {
        const source = getComputedStyle(document.querySelector(".main-shell"), "::before").backgroundImage;
        const match = source.match(/url\(["'](data:image\/(?:svg\+xml|webp|png)[^"']+)["']\)/);
        if (!match) return false;
        const artwork = new Image();
        artwork.src = match[1];
        await artwork.decode();
        return artwork.naturalWidth > 0 && artwork.naturalHeight > 0;
      },role==="client");
      // Both entrances must decode their approved local artwork.
      expect(decoded, role + " entrance image state").toBe(true);
      await expect(page.locator(".nhs-room-brand img")).toHaveJSProperty("naturalWidth", 160);
      const work = page.locator(workSelector);
      await expect(work).toBeVisible();
      await expect(work).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      const workBackdrop = await work.evaluate(el => getComputedStyle(el).backgroundImage);
      expect(workBackdrop, "Keep busy workspace free of floral artwork").not.toContain("data:image/svg+xml");
      expect(workBackdrop, "Keep the photographic hero out of working surfaces").not.toContain("data:image/webp;base64");
      expect(workBackdrop).not.toContain("data:image/png;base64");
      expect(await page.evaluate(() => document.documentElement.scrollWidth), role + " overflow at " + width).toBeLessThanOrEqual(width);
      const capture = testInfo.outputPath(role + "-soft-atelier-" + width + ".png");
      await page.screenshot({ path: capture, fullPage: true, animations: "disabled" });
      await testInfo.attach(role + "-soft-atelier-" + width, { path: capture, contentType: "image/png" });
    }
  }
  // Project layouts use calm papers and dividers, not a giant page-filling flower.
  for (const role of ["admin", "client"]) {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await show(page, role, "populated", "project");
      await expect(page.locator(".studio-workspace")).toBeVisible();
      await expect(page.locator(".nhs-room-brand img")).toHaveJSProperty("naturalWidth", 160);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (role === "admin") await expect(page.locator(".studio-workspace-admin")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    }
  }
  for (const preference of [{ contrast: "more" }, { contrast: "no-preference", forcedColors: "active" }]) {
    await page.emulateMedia(preference);
    for (const role of ["admin", "client"]) {
      await show(page, role, "populated", "home");
      const hero = page.locator(role === "admin" ? ".nocturne-overview" : ".atelier-hero");
      await expect(hero).toHaveCSS("background-image", "none");
    }
  }
});

test("Project communication, feedback pins and invoice fields remain readable on both canvases", async ({ page }, testInfo) => {
  for (const role of ["admin", "client"]) {
    await show(page, role, "populated", "controls");
    await page.getByRole("article", { name: "Forms", exact: true }).locator("details > summary").press("Enter");
    for (const sender of await page.locator(".studio-message-sender").all()) {
      expect(await contrast(sender, ".app-shell")).toBeGreaterThanOrEqual(4.5);
    }
    for (const pin of await page.locator(".studio-feedback-pin").all()) {
      expect(await contrast(pin)).toBeGreaterThanOrEqual(4.5);
    }
    const frame = page.getByRole("button", { name: "Deliverable preview — click to place a feedback pin", exact: true });
    await frame.focus();
    expect(await frame.evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe("none");
    for (const width of [1440, 1024, 860, 768, 620, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${role} controls at ${width}px`).toBeLessThanOrEqual(width);
      expect((await page.getByRole("textbox", { name: "Line 1 description", exact: true }).boundingBox()).width).toBeGreaterThan(100);
      for (const input of await page.locator(".studio-line-item-row input, .studio-line-item-row button").all()) {
        const box = await input.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
    }
    const capture = testInfo.outputPath(`${role}-workspace-controls.png`);
    await page.screenshot({ path: capture, fullPage: true });
    await testInfo.attach(`${role}-workspace-controls`, { path: capture, contentType: "image/png" });
  }
});

// Keep all destination assertions and captures, but bound each test to a small batch.
const atmosphereScreens = {
    admin: ["home", "leads", "lead-detail", "scanner", "clients", "client-detail", "pipeline", "project", "contracts", "contract-detail", "forms", "form-detail", "templates", "template-detail", "muse", "opportunities", "opportunity-detail", "automations", "settings"],
    client: ["home", "portal-projects", "project", "portal-documents", "portal-messages", "portal-files", "portal-approvals", "portal-contracts", "portal-forms"],
  };
for (const [role, views] of Object.entries(atmosphereScreens)) {
  for (let offset = 0; offset < views.length; offset += 5) {
    const batch = views.slice(offset, offset + 5);
    test(`The shared atmosphere carries across ${role} destinations: ${batch.join(", ")}`, async ({ page }, testInfo) => {
      test.setTimeout(90000);
      const width = testInfo.project.name.startsWith("mobile") ? 390 : 1440;
      await page.setViewportSize({ width, height: 900 });
      for (const view of batch) {
        await show(page, role, "populated", view);
        await expect(page.locator(`.nhs-theme-${role}`)).toHaveCSS("color-scheme", "dark");
        const room = await page.locator(".nhs-room-identity").getAttribute("data-room");
        // Every room now uses one viewport-fixed, passive photo layer,
        // including the Observatory. No room photograph belongs to the
        // scrolling main-shell background anymore.
        const stageBackground = await page.locator(".main-shell").evaluate(el =>
          getComputedStyle(el, "::before").backgroundImage);
        if (role === "admin" && room === "observatory") {
          expectApprovedChapterOne(stageBackground, width);
          expect(stageBackground).toContain("radial-gradient");
        } else {
          expect(stageBackground,`${view} must retain its original NHS room photograph`).toContain("data:image/webp;base64");
        }
        await expect(page.locator(".main-shell")).toHaveCSS("position", "relative");
        expect(await page.locator(".main-shell").evaluate(el => {
          const layer = getComputedStyle(el, "::before");
          return { position: layer.position, pointerEvents: layer.pointerEvents, repeat: layer.backgroundRepeat };
        }), `${view} must have a stationary, non-interactive background`).toMatchObject({
          position: "fixed", pointerEvents: "none",
        });
        expect(await page.locator(".main-shell").evaluate(el =>
          getComputedStyle(el, "::before").backgroundRepeat), `${view} must not tile its photograph`).not.toContain("repeat-y");
        if (role === "admin") {
          expect(await page.locator(".main-shell").evaluate(el=>getComputedStyle(el).backgroundColor.match(/\d+/g).slice(0,3).map(Number).every(v=>v<32))).toBe(true);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${role} ${view} at ${width}px`).toBeLessThanOrEqual(width);
        const capture = testInfo.outputPath(`${role}-${view}-${width}.png`);
        await page.screenshot({ path: capture, fullPage: true, animations: "disabled" });
        await testInfo.attach(`${role}-${view}-${width}`, { path: capture, contentType: "image/png" });
      }
    });
  }
}


// The Admin Client Workspace must visibly differ from the former all-black workspace.
test("Client Management retains the photographic hero and an ink directory", async ({ page }) => {
  await show(page, "admin", "populated", "clients");
  const header = page.locator(".management-clients > .management-heading");
  await expect(header).toBeVisible();
  const photo = await page.locator(".main-shell").evaluate(el=>getComputedStyle(el,"::before").backgroundImage);
  expect(photo, "Client Management should display the shared Dark Rose photo").toContain("webp");
  expect(await header.locator("h2").evaluate(el=>getComputedStyle(el).color.match(/[0-9]+/g).slice(0,3).map(Number).every(v=>v>200))).toBe(true);
  const directory = page.locator(".management-clients .management-directory");
  await expect(directory).toBeVisible();
  expect(await directory.evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe("rgb(3, 3, 9)");
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test("NHS relationship Atelier shares the dark editorial work canvas", async ({ page }) => {
  await show(page, "admin", "populated", "client-detail");
  const layout = page.locator(".management-client-workspace");
  await expect(layout).toBeVisible();
  const hero = layout.locator(".management-heading");
  const canvas = layout.locator(".management-client-grid");
  await expect(hero).toBeVisible();
  await expect(canvas).toBeVisible();
  expect(await canvas.evaluate(el=>getComputedStyle(el).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  expect(await hero.evaluate(el=>getComputedStyle(el).backgroundColor.match(/\d+/g).slice(0,3).map(Number).every(v=>v<32))).toBe(true);
  expect(await page.locator(".main-shell").evaluate(el=>getComputedStyle(el,"::before").backgroundImage), "Client detail must retain its fixed NHS photo").toContain("webp");
  expect(await canvas.evaluate(el=>getComputedStyle(el).color)).toBe("rgb(241, 237, 245)");
  for (const width of [1440, 1024, 620, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `Relationship Atelier overflow at ${width}px`).toBeLessThanOrEqual(width);
  }
});

test("Midnight Observatory uses a borderless scene and readable NHS glass instruments", async ({ page }) => {
  await show(page, "admin", "populated", "home");
  const hero = page.locator(".nocturne-command-center .nocturne-overview");
  const work = page.locator(".nocturne-command-center .nhs-command-surface");
  await expect(hero).toBeVisible();
  await expect(work).toBeVisible();
  // The approved cinematic layout is open and atmospheric, not a photo
  // inside one rectangle above another giant opaque dashboard box.
  const cinematicArtwork = await page.locator(".main-shell").evaluate(el=>getComputedStyle(el,"::before").backgroundImage);
  // The approved border artwork has not been imported yet. The temporary
  // atmospheric fallback must never be the rejected Observatory photograph.
  expect(cinematicArtwork).not.toContain("data:image/webp;base64");
  expect(cinematicArtwork).toContain("radial-gradient");
  // The approved two-chapter design deliberately removes the second frame.
  await expect(hero).toHaveCSS("border-top-width", "0px");
  await expect(hero).toHaveCSS("background-image", "none");
  const copyScrim = await hero.locator(".nocturne-welcome-copy").evaluate(el => getComputedStyle(el).backgroundImage);
  expect(copyScrim).toContain("linear-gradient");
  await expect(work).toHaveCSS("border-top-width", "0px");
  // Reference composition: hero-integrated real-data Studio Pulse and
  // four icon-based functional destinations, not the old 620px orbital stage.
  const studio = hero.locator(".living-studio");
  const instruments = studio.locator(".living-status__metric");
  const hub = studio.getByRole("navigation", { name: "Studio command hub" });
  await expect(studio).toBeVisible();
  await expect(instruments).toHaveCount(4);
  const instrumentAlpha = await instruments.first().evaluate(el => {
    const value = getComputedStyle(el).backgroundColor;
    return value === "rgba(0, 0, 0, 0)" ? 0 : Number(value.match(/rgba?\([^)]*,\s*([\d.]+)\)/)?.[1] ?? 1);
  });
  expect(instrumentAlpha, "Studio Pulse data remains readable over very transparent glass").toBeLessThanOrEqual(.25);
  await expect(studio).toContainText("Active Leads");
  await expect(studio.locator(".nhs-command-pulse-dial__core strong")).toHaveText("45%");
  await expect(studio.locator(".living-status__eyebrow")).toHaveText("Studio Pulse");
  await expect(hero.locator(".nocturne-welcome-copy h2")).toHaveText("The Command Center");
  await expect(hub.getByRole("link")).toHaveCount(4);
  for (const [label, href] of [["Leads", "/leads"], ["Projects", "/projects"], ["Clients", "/clients"], ["Opportunities", "/opportunities"]]) {
    await expect(hub.getByRole("link", { name: label })).toHaveAttribute("href", href);
  }
  const mark = studio.locator(".living-orbit__core img");
  await expect(mark).toHaveAttribute("alt", "Ninth Heart Studios");
  expect(await mark.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  await expect(studio.getByRole("progressbar", { name: "Average progress of up to four recent projects" })).toHaveAttribute("aria-valuenow", "45");
  await expect(work.locator(".dashboard-grid")).toContainText("Next 3 actions");
  await expect(work.locator(".dashboard-grid")).toContainText("Project pulse");
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({width,height:850});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth),
      `Nocturne Soft Atelier overflows at ${width}px`).toBeLessThanOrEqual(width);
  }
});

test("Client Sanctuary has genuine blue-rose art and glass without changing the admin project palette", async ({ page }) => {
  await show(page, "client", "populated", "home");
  const shell = page.locator(".app-shell.nhs-theme-client");
  const hero = page.locator(".atelier-home .nhs-color-hero");
  const project = page.locator(".atelier-home .atelier-feature-project");
  const compass = page.locator(".atelier-home .nhs-atelier-compass");
  await expect(shell).toBeVisible();
  await expect(hero).toBeVisible();
  await expect(project).toBeVisible();
  await expect(compass).toBeVisible();
  // One approved image is embedded by the isolated reviewer behind the room,
  // not duplicated inside project panels. The source guard pins the SHA-256.
  const background = await page.locator(".main-shell").evaluate(el=>getComputedStyle(el,"::before").backgroundImage);
  expect(background).toContain("data:image/webp;base64");
  expect(background).toContain("gradient");
  expect(await hero.evaluate(el=>getComputedStyle(el).backgroundImage)).toContain("gradient");
  const border = await project.evaluate(el=>getComputedStyle(el).borderTopWidth);
  expect(Number.parseFloat(border)).toBeGreaterThan(0);
  const projectArtwork = await project.evaluate(el=>getComputedStyle(el).backgroundImage);
  expect(projectArtwork).toContain("gradient");
  expect(projectArtwork).not.toContain("data:image/webp;base64");
  const controls = compass.getByRole("button");
  await expect(controls).toHaveCount(3);
  await expect(controls.first()).toHaveAttribute("aria-pressed", "true");
  await expect(controls.nth(1)).toHaveAttribute("aria-pressed", "false");
  await expect(controls.nth(2)).toHaveAttribute("aria-pressed", "false");
  for (const control of await controls.all()) {
    expect((await control.boundingBox()).height, "Compass touch target").toBeGreaterThanOrEqual(44);
  }
  // This gallery uses static server-rendered HTML with JavaScript disabled;
  // interaction state changes are verified separately in the hydrated app.
  // At smaller widths the approved sculpture recedes and controls stay reachable.
  for (const width of [1440, 740, 390, 320]) {
    await page.setViewportSize({width,height:850});
    const scrollWidth = await page.evaluate(()=>document.documentElement.scrollWidth);
    expect(scrollWidth, "Client Sanctuary horizontal overflow at " + width + "px").toBeLessThanOrEqual(width);
  }
  await show(page, "admin", "populated", "project");
  await expect(page.locator(".studio-workspace-admin")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
});


test("Seven studio rooms are distinct, readable and captured at desktop and phone widths", async ({ page }, testInfo) => {
  test.setTimeout(180000);
  const rooms=[
    ["observatory","admin","home","#d32c5a"],
    ["electric","admin","scanner","#6cbadd"],
    ["rose","admin","clients","#b87f99"],
    ["artist","admin","pipeline","#d4b18a"],
    ["archive","admin","contracts","#b69a68"],
    ["velvet","admin","muse","#c9a0e6"],
    ["private","client","home","#c18ca3"]
  ];
  const roomAccents = new Set();
  for(const [room,role,view,accent] of rooms){
    for(const [size,width] of [["desktop",1440],["phone",390]]){
      await page.setViewportSize({width,height:900});
      await show(page,role,"populated",view);
      const roomIdentity=page.locator(".nhs-room-identity");
      await expect(roomIdentity).toHaveAttribute("data-room",room);
      if (width > 430) await expect(roomIdentity).toBeVisible();
      expect(await page.locator(".app-shell").evaluate(el=>getComputedStyle(el).getPropertyValue("--room-accent").trim())).toBe(accent);
      const back=await page.locator(".main-shell").evaluate(el=>getComputedStyle(el,"::before").backgroundImage);
      const position=await page.locator(".main-shell").evaluate(el=>getComputedStyle(el,"::before").position);
      expect(position,room+" must keep backdrop stationary").toBe("fixed");
      expect(back,room+" "+size+" background").toContain("gradient");
      if (room === "observatory") {
        expect(back, "Observatory awaits exact approved art, not retired photography").not.toContain("webp");
        expect(back).toContain("radial-gradient");
      } else if (role === "admin") {
        expect(back, room + " retains its existing distinct atmosphere").toContain("webp");
      }
      if(size==="desktop")roomAccents.add(accent);
      const screenWidth=await page.evaluate(()=>document.documentElement.scrollWidth);
      expect(screenWidth,room+" "+size+" horizontal overflow").toBeLessThanOrEqual(width);
      const output=testInfo.outputPath("room-"+room+"-"+size+".png");
      await page.screenshot({path:output,fullPage:false,animations:"disabled"});
      await testInfo.attach(room+" / "+size,{path:output,contentType:"image/png"});
    }
  }
  // Shared photographic atmosphere is intentional. Rooms retain their
  // own accent semantics and readable working canvases, not seven incompatible brands.
  expect(roomAccents.size).toBe(7);
});


test("Every NHS room has its own etched visual motif, with working responsive pages", async ({ page }, testInfo) => {
  test.setTimeout(180000);
  const identities = [
    ["electric", "admin", "scanner", "#7dd5f2"],
    ["rose", "admin", "clients", "#f4aac5"],
    ["artist", "admin", "pipeline", "#efd0a1"],
    ["archive", "admin", "templates", "#e5c69a"],
    ["velvet", "admin", "muse", "#e0bbff"],
    ["private", "client", "home", null],
  ];
  const distinctIllustrations = new Set();
  const width = testInfo.project.name.startsWith("mobile") ? 390 : 1440;
  await page.setViewportSize({ width, height: 900 });
  for (const [room, role, view, accent] of identities) {
    await show(page, role, "populated", view);
    const shell = page.locator(".app-shell");
    await expect(shell.locator(".nhs-room-identity")).toHaveAttribute("data-room", room);
    const motif = await shell.evaluate((el, isClient) =>
      getComputedStyle(el).getPropertyValue(isClient ? "--nhs-client-motif" : "--nhs-room-art").trim(), role === "client");
    expect(motif, room + " must use NHS-specific original room artwork").toContain("data:image/svg+xml");
    const match = motif.match(/(data:image\/svg\+xml,[^"']+)/);
    expect(match, room + " should have an embedded local SVG illustration").not.toBeNull();
    const asset = decodeURIComponent(match[1]);
    expect(asset).toContain("<svg");
    distinctIllustrations.add(asset);
    const main = page.locator(".main-shell");
    const background = await main.evaluate(el => getComputedStyle(el,"::before").backgroundImage);
    expect(background, room + " must display its own cinematic self-hosted photo").toContain("data:image/webp;base64");
    // All six rooms now use distinct photography; historical SVG motif variables remain available only for small decorative marks.
    if (role === "admin") {
      expect(background).toContain("data:image/webp;base64");
      expect(await shell.evaluate(el => getComputedStyle(el).getPropertyValue("--nhs-room-accent").trim())).toBe(accent);
    } else {
      await expect(shell).toHaveCSS("color-scheme", "dark");
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth), room + " horizontal overflow").toBeLessThanOrEqual(width);
    const capture = testInfo.outputPath("nhs-" + room + "-" + width + ".png");
    await page.screenshot({ path: capture, fullPage: false, animations: "disabled" });
    await testInfo.attach("NHS " + room + " room", { path: capture, contentType: "image/png" });
  }
  expect(distinctIllustrations.size, "Rooms must not repeat the same illustration").toBe(identities.length);
});


test("Studio Chronicle preserves chronological activity, accessible timestamps and responsive reading order", async ({ page }) => {
  await show(page, "admin", "populated", "home");
  const timeline = page.getByRole("list", { name: "Recent studio activity" });
  const entries = timeline.getByRole("listitem");
  await expect(entries).toHaveCount(3);
  await expect(entries.first()).toContainText("Homepage concept shared with Cedar & Stone");
  await expect(entries.nth(1)).toContainText("Mira Studio moved into development");
  await expect(entries.last()).toContainText("Northline Editions discovery notes updated");
  await expect(timeline.locator("time[datetime]")).toHaveCount(3);

  for (const width of [1440, 1024, 760, 430, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const rowBox = await entries.first().boundingBox();
    const listBox = await timeline.boundingBox();
    expect(rowBox.x, `Timeline starts inside its list at ${width}px`).toBeGreaterThanOrEqual(listBox.x);
    expect(rowBox.x + rowBox.width, `Timeline stays inside its list at ${width}px`).toBeLessThanOrEqual(listBox.x + listBox.width + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `Timeline must not overflow at ${width}px`).toBeLessThanOrEqual(width);
  }
  await show(page, "admin", "empty", "home");
  await expect(page.getByRole("list", { name: "Recent studio activity" }).getByRole("listitem")).toHaveCount(0);
  await expect(page.locator(".velvet-chronicle-state--quiet")).toBeVisible();
  await expect(page.locator(".velvet-chronicle-state--quiet .velvet-chronicle-state__mark svg")).toHaveCount(1);
  await expect(page.locator(".nocturne-activity")).toContainText("A quiet moment.");
  for (const width of [1024, 430, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `Chronicle empty state at ${width}px`).toBeLessThanOrEqual(width);
  }
  await show(page, "admin", "activity-error", "home");
  await expect(page.getByRole("list", { name: "Recent studio activity" }).getByRole("listitem")).toHaveCount(0);
  await expect(page.locator(".velvet-chronicle-state--unavailable")).toBeVisible();
  await expect(page.locator(".velvet-chronicle-state--unavailable [role=status]")).toHaveText("Studio activity unavailable. Refresh to retry.");
  await expect(page.locator(".nocturne-activity")).toContainText("Studio activity unavailable.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth), "Chronicle unavailable state at 320px").toBeLessThanOrEqual(320);
});

test("Living Dashboard remains usable in empty, populated, narrow and reduced-motion states", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const scenario of ["empty", "populated"]) {
    await show(page, "admin", scenario, "home");
    const studio = page.locator(".nocturne-command-center .living-studio");
    // Hiding the desktop <br> on tablet/phone must not fuse the two words.
    await expect(studio.locator("#living-studio-title")).toHaveText(/A living\s+studio\./);
    await expect(studio.locator(".living-status__metric--cyan dt")).toHaveText("Total Projects");
    const hub = studio.getByRole("navigation", { name: "Studio command hub" });
    const links = hub.getByRole("link");
    await expect(links).toHaveCount(4);
    await expect(hub.locator(".living-orbit__ring--inner")).toHaveCSS("animation-name", "none");
    if (scenario === "populated") {
      await expect(studio.locator(".living-status__metric--violet")).toContainText("3 replies needed");
    }
    if (scenario === "empty") {
      await expect(studio.getByRole("progressbar")).toHaveCount(0);
      await expect(studio).toContainText("No recent projects");
      await expect(studio.getByRole("link", { name: "Open pipeline" })).toHaveAttribute("href", "/projects");
    } else {
      await expect(studio.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "45");
    }
    for (const width of [1440, 1024, 760, 430, 390, 375, 320]) {
      await page.setViewportSize({ width, height: 900 });
      // Reference-locked layout: headline left, real Studio Pulse right,
      // luminous room-action strip underneath both on desktop.
      if (width >= 1024) {
        const orbitBox = await studio.locator(".living-orbit").boundingBox();
        const heroCopyBox = await page.locator(".nocturne-welcome-copy").boundingBox();
        const statusBox = await studio.locator(".living-status").boundingBox();
        expect(statusBox.x).toBeGreaterThan(heroCopyBox.x + 100);
        expect(orbitBox.y).toBeGreaterThan(statusBox.y + 70);
        expect(orbitBox.width).toBeGreaterThan(350);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `Living Dashboard ${scenario} overflows at ${width}px`).toBeLessThanOrEqual(width);
      for (const link of await links.all()) {
        const box = await link.boundingBox();
        expect(box, `Missing command link at ${width}px`).not.toBeNull();
        expect(box.width, `Command link too small at ${width}px`).toBeGreaterThanOrEqual(44);
        expect(box.height, `Command link too small at ${width}px`).toBeGreaterThanOrEqual(44);
        expect(box.x, `Command link outside viewport at ${width}px`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `Command link outside viewport at ${width}px`).toBeLessThanOrEqual(width + 1);
      }
      // Opportunities is the longest hub label. It must stay one line
      // rather than breaking its last character at 320/390px.
      if (width <= 760) {
        const label = hub.getByRole("link", { name: "Opportunities" }).locator(".living-orbit__label");
        const metrics = await label.evaluate(el => ({
          height: el.getBoundingClientRect().height,
          lineHeight: parseFloat(getComputedStyle(el).lineHeight),
        }));
        expect(metrics.height, `The Opportunities label wraps at ${width}px`).toBeLessThanOrEqual(metrics.lineHeight + 1);
      }
    }
    await page.setViewportSize({ width: 320, height: 640 });
    await expect(page.getByRole("navigation", { name: "Mobile quick navigation" })).toHaveCount(0);
    for (const link of await links.all()) {
      await link.click({ trial: true });
    }
    await links.first().focus();
    expect(await links.first().evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe("none");
  }
  // A failed project-count read must never appear as a misleading zero.
  await show(page, "admin", "error", "home");
  const projectsMetric = page.locator(".nocturne-command-center .living-status__metric--cyan");
  await expect(projectsMetric.locator("dd strong")).toHaveText("—");
  await expect(projectsMetric).toContainText("Data unavailable");
  for (const tone of ["violet", "pink"]) {
    const leadMetric = page.locator(`.nocturne-command-center .living-status__metric--${tone}`);
    await expect(leadMetric.locator("dd strong")).toHaveText("—");
    await expect(leadMetric).toContainText("Data unavailable");
  }
  await expect(page.locator(".nocturne-command-center .action-panel")).toContainText("Lead data unavailable.");
  await expect(page.locator(".nocturne-command-center .project-panel")).toContainText("Project data unavailable.");
  const studio = page.locator(".nocturne-command-center .living-studio");
  await expect(studio.getByRole("progressbar")).toHaveCount(0);
  await expect(studio).toContainText("Project progress unavailable.");
  await expect(page.locator(".nocturne-command-center .muse-panel")).toContainText("Lead recommendations are unavailable.");
  await expect(page.locator(".nocturne-command-center")).not.toContainText("No lead actions yet.");
  await expect(page.locator(".nocturne-command-center")).not.toContainText("No recent projects.");

  // The other two dashboard reads must also distinguish errors from empty lists.
  await show(page, "admin", "radar-error", "home");
  const radar = page.locator(".nocturne-command-center .radar-panel");
  await expect(radar).toContainText("Opportunity data unavailable. Refresh to retry.");
  await expect(radar).not.toContainText("No open opportunities.");

  await show(page, "admin", "activity-error", "home");
  const activity = page.locator(".nocturne-command-center .nocturne-activity");
  await expect(activity).toContainText("Studio activity unavailable. Refresh to retry.");
  await expect(activity).not.toContainText("A quiet moment.");
});


test("Each non-Observatory room has a different self-hosted photographic backdrop",async ({page})=>{
 const rooms=[["admin","scanner","electric"],["admin","clients","rose"],["admin","pipeline","artist"],
  ["admin","contracts","archive"],["admin","muse","velvet"],["client","home","private"]];
 for(const width of [1440,390]){
   await page.setViewportSize({width,height:900});
   const artworks=new Set();
   for(const [role,view,name] of rooms){
     await show(page,role,"populated",view);
     const stage=await page.locator(".main-shell").evaluate(el=>getComputedStyle(el,"::before").backgroundImage);
     const matches=[...stage.matchAll(new RegExp("data:image/webp;base64,([A-Za-z0-9+/=]+)", "g"))];
     expect(matches.length,name+" must have one photographic source").toBe(1);
     artworks.add(matches[0][1]);
     // Muse uses two approved, local NHS SVGs plus its unique WebP photo;
     // the other rooms are deliberately photo-only.
     const svgLayers = [...stage.matchAll(/data:image\/svg\+xml/g)].length;
     expect(svgLayers, name + " decorative SVG layer count").toBe(name === "velvet" ? 2 : 0);
     expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
   }
   expect(artworks.size,"Each room has its own scene, not a repeated crop").toBe(6);
 }
});

// The fixed NHS artwork must remain visible through frosted glass, not be
// replaced by opaque dashboard boxes or duplicated inside their surfaces.
test("Atelier crystal glass stays highly translucent and blurred in all three pilot rooms", async ({ page }) => {
  const samples = [
    ["admin", "home", ".nocturne-command-center .action-panel"],
    ["admin", "muse", ".muse-workroom .studio-focus"],
    ["client", "home", ".atelier-home .atelier-feature-project"],
  ];
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 850 });
    for (const [role, view, selector] of samples) {
      await show(page, role, "populated", view);
      const glass = page.locator(selector).first();
      await expect(glass).toBeVisible();
      const styles = await glass.evaluate(el => {
        const css = getComputedStyle(el);
        const bg = getComputedStyle(el.closest(".main-shell"), "::before");
        return {
          blur: css.backdropFilter || css.webkitBackdropFilter,
          background: css.backgroundImage,
          backgroundColor: css.backgroundColor,
          fixedBackgroundPosition: bg.position,
          fixedBackgroundSize: bg.backgroundSize,
        };
      });
      expect(styles.blur, selector + " must actually frost what is behind it").toMatch(/blur\(28px\)/);
      expect(styles.background, selector + " should have lightly tinted glass").toContain("gradient");
      expect(styles.background, selector + " should not duplicate the room photo").not.toContain("data:image/webp");
      expect(styles.fixedBackgroundPosition, selector + " must keep its room in place").toBe("fixed");
      expect(styles.fixedBackgroundSize, selector + " must preserve all artwork edging").toContain("contain");
      expect(await page.evaluate(() => document.documentElement.scrollWidth),
        selector + " must fit at " + width + "px").toBeLessThanOrEqual(width);
    }
  }
});


test("NHS typography maps Single Ghost headers and Anger Styles titles without changing body text", async ({ page }) => {
  const scenes = [
    ["admin", "home", ".nocturne-overview h2", ".nocturne-command-center .action-panel h3"],
    ["admin", "muse", ".muse-workroom > .management-heading h2", ".muse-workroom .studio-focus h3"],
    ["client", "home", ".atelier-home .nhs-color-hero h2", ".atelier-home .atelier-feature-project h3"],
  ];
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [role, view, headerSelector, titleSelector] of scenes) {
      await show(page, role, "populated", view);
      const header = page.locator(headerSelector).first();
      const title = page.locator(titleSelector).first();
      await expect(header).toBeVisible();
      await expect(title).toBeVisible();
      const headerFamily = await header.evaluate(el => getComputedStyle(el).fontFamily);
      const titleFamily = await title.evaluate(el => getComputedStyle(el).fontFamily);
      expect(headerFamily, role + "/" + view + " display header").toContain("NHS Single Ghost Local");
      expect(titleFamily, role + "/" + view + " section title").toContain("NHS Anger Styles Local");
      // This is a CSS family-mapping assertion; local font installation
      // and commercial web-embedding license are separate prerequisites.
      const bodyFamily = await page.locator("body").evaluate(el => getComputedStyle(el).fontFamily);
      expect(bodyFamily).toContain("DM Sans");
      expect(await page.evaluate(() => document.documentElement.scrollWidth),
        "Typography must not overflow at " + width + "px").toBeLessThanOrEqual(width);
    }
  }
});


test("Verified NHS AT2 room artwork stays fixed, full-frame and separate per room", async ({ page }) => {
  test.setTimeout(180000);
  const cases = [
    // Observatory is covered by the two-chapter suite instead: its old
    // imported image is intentionally not the active background.
    ["admin", "muse", "velvet", "--nhs-at2-room-photo"],
    ["admin", "pipeline", "artist", "--nhs-cinematic-room-photo"],
    ["admin", "scanner", "electric", "--nhs-cinematic-room-photo"],
    ["client", "home", "private", "--nhs-cinematic-room-photo"],
  ];
  for (const width of [1440, 740, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const seen = new Set();
    for (const [role, view, room, property] of cases) {
      await show(page, role, "populated", view);
      await expect(page.locator(".nhs-room-identity")).toHaveAttribute("data-room", room);
      const art = await page.locator(".app-shell").evaluate((el, prop) =>
        getComputedStyle(el).getPropertyValue(prop).trim(), property);
      expect(art, room + " has the imported SHA-pinned WebP").toContain("data:image/webp;base64,");
      seen.add(art);
      const shell = page.locator(".main-shell");
      const before = await shell.evaluate(el => {
        const s = getComputedStyle(el, "::before");
        return {
          position: s.position,
          repeat: s.backgroundRepeat,
          size: s.backgroundSize,
          image: s.backgroundImage,
          pointerEvents: s.pointerEvents,
        };
      });
      expect(before.position, room + " photo remains pinned").toBe("fixed");
      expect(before.pointerEvents, room + " photo does not block controls").toBe("none");
      expect(before.repeat, room + " must not tile").not.toContain("repeat-y");
      expect(before.size.split(",").map(x => x.trim()),
        room + " must fit the entire image without cutting borders").toContain("contain");
      expect(before.image, room + " uses imported image").toContain("data:image/webp;base64,");
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      const after = await shell.evaluate(el => getComputedStyle(el, "::before").backgroundImage);
      expect(after, room + " art must remain stable while content scrolls").toBe(before.image);
      expect(await page.evaluate(() => document.documentElement.scrollWidth),
        room + " must not overflow at " + width + "px").toBeLessThanOrEqual(width);
    }
    expect(seen.size, "Every artwork-backed room uses a distinct imported image").toBe(cases.length);
  }
});
