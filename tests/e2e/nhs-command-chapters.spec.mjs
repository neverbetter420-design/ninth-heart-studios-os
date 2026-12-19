import { mkdirSync, readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import ts from "typescript";
import { previewCSS, renderNocturne } from "../helpers/nocturne-render.mjs";

// Repeated embedded image bytes make action traces enormous. The suite emits
// focused review screenshots and retains ordinary failure screenshots instead.
test.use({ trace: "off", video: "off" });

// Real app components and exact committed artwork, with synthetic records only.
// The source hook harness below executes its actual effect and event listeners;
// this is an offline browser check, not authenticated React hydration acceptance.
const atmosphereCode = ts.transpileModule(readFileSync("components/CommandChapterAtmosphere.tsx", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const artDimensions = {
  desktop: [2560, 1440],
  tablet: [1536, 2048],
  mobile: [941, 1972],
};
const viewports = [
  { width: 1440, height: 900, art: "desktop" },
  { width: 1024, height: 1366, art: "tablet" },
  { width: 1180, height: 1540, art: "tablet" },
  { width: 1181, height: 1540, art: "desktop" },
  { width: 1024, height: 768, art: "desktop" },
  { width: 741, height: 1000, art: "tablet" },
  { width: 740, height: 1000, art: "mobile" },
  { width: 390, height: 844, art: "mobile" },
  { width: 320, height: 900, art: "mobile" },
];

async function show(page) {
  const { html } = await renderNocturne("admin", "populated", "home");
  await page.route("**/*", route => route.abort());
  await page.setContent('<!doctype html><html lang="en"><head><title>NHS OS Chapter II review</title><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>' + html + '</body></html>');
  await page.addStyleTag({ content: previewCSS });
  await page.evaluate(() => { document.documentElement.style.scrollBehavior = "auto"; scrollTo(0, 0); });
}

async function chapterArt(page) {
  return page.locator(".main-shell").evaluate(async el => {
    const style = getComputedStyle(el, "::after");
    const sources = style.backgroundImage.match(/data:image\/webp;base64,[A-Za-z0-9+/=]+/g) ?? [];
    const dimensions = [];
    for (const source of sources) {
      const image = new Image();
      image.src = source;
      await image.decode();
      dimensions.push([image.naturalWidth, image.naturalHeight]);
    }
    return { dimensions, position: style.position, size: style.backgroundSize,
      repeat: style.backgroundRepeat, pointerEvents: style.pointerEvents,
      transform: style.transform, height: style.height, opacity: style.opacity,
      transitionDuration: style.transitionDuration, backgroundPosition: style.backgroundPosition };
  });
}

async function installAtmosphereHook(page) {
  await page.evaluate(code => {
    let cleanup;
    const module = { exports: {} };
    const localRequire = name => {
      if (name !== "react") throw new Error("Unexpected atmosphere import: " + name);
      return { useEffect(effect) { cleanup = effect(); } };
    };
    new Function("require", "module", "exports", code)(localRequire, module, module.exports);
    module.exports.CommandChapterAtmosphere();
    window.__cleanupChapterAtmosphere = () => cleanup?.();
  }, atmosphereCode);
}

test("approved chapter artwork decodes at each responsive breakpoint without cropping or changing Chapter I", async ({ page }) => {
  test.setTimeout(120_000);
  await show(page);
  for (const viewport of viewports) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const hero = page.locator('.nocturne-command-center [data-nhs-command-scene="welcome"]');
    const divider = page.locator("#nhs-command-chapter-ii");
    const workroom = page.locator('.nocturne-command-center [data-nhs-command-scene="workroom"]');
    await expect(hero).toBeVisible();
    await expect(divider.getByRole("heading", { name: "The Working Atelier" })).toBeVisible();
    await expect(workroom.getByText("Next 3 actions")).toBeVisible();

    const geometry = await page.evaluate(() => {
      const hero = document.querySelector('[data-nhs-command-scene="welcome"]');
      const divider = document.getElementById("nhs-command-chapter-ii");
      const work = document.querySelector('[data-nhs-command-scene="workroom"]');
      const shell = document.querySelector(".main-shell");
      const before = getComputedStyle(shell, "::before");
      const legacy = getComputedStyle(document.querySelector(".nocturne-command-center"), "::before");
      return { heroBottom: hero.getBoundingClientRect().bottom,
        dividerTop: divider.getBoundingClientRect().top, dividerBottom: divider.getBoundingClientRect().bottom,
        workTop: work.getBoundingClientRect().top, chapterOneImage: before.backgroundImage,
        chapterOnePosition: before.position, chapterOneSize: before.backgroundSize,
        legacyOverlayContent: legacy.content, legacyOverlayImage: legacy.backgroundImage,
        heroPaddingTop: getComputedStyle(hero).paddingTop, heroBorderWidth: getComputedStyle(hero).borderTopWidth,
        heroBackground: getComputedStyle(hero).backgroundImage, docWidth: document.documentElement.scrollWidth };
    });
    expect(geometry.dividerTop).toBeGreaterThanOrEqual(geometry.heroBottom - 2);
    expect(geometry.workTop).toBeGreaterThanOrEqual(geometry.dividerBottom - 2);
    expect(geometry.chapterOnePosition).toBe("fixed");
    expect(geometry.chapterOneSize.split(",")[1].trim()).toBe("contain");
    expect(geometry.chapterOneImage).toContain("data:image/png;base64,");
    expect(geometry.chapterOneImage).not.toContain("data:image/webp");
    const chapterOne = await page.locator(".main-shell").evaluate(async el => {
      const image = new Image();
      image.src = getComputedStyle(el, "::before").backgroundImage.match(/data:image\/png;base64,[A-Za-z0-9+/=]+/)[0];
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    });
    expect(chapterOne).toEqual(viewport.width <= 740 ? [942, 1670] : [1672, 941]);
    expect(geometry.heroBorderWidth).toBe("0px");
    expect(geometry.heroBackground).toBe("none");
    expect(geometry.legacyOverlayContent).toBe("none");
    expect(geometry.legacyOverlayImage).toBe("none");
    if (viewport.width <= 740) expect(Number.parseFloat(geometry.heroPaddingTop)).toBeLessThanOrEqual(44);
    expect(geometry.docWidth).toBeLessThanOrEqual(viewport.width);

    // Framed Chapter II panels must not inherit the zero-gutter legacy pilot.
    const panelLayout = await workroom.evaluate(el => {
      const panels = [...el.querySelectorAll(".dashboard-grid > :is(.action-panel, .project-panel)")];
      const orbit = el.querySelector(".nhs-priority-halo__orbit");
      return { panels: panels.map(panel => {
        const bounds = panel.getBoundingClientRect();
        const heading = panel.querySelector(".panel-heading").getBoundingClientRect();
        return { left: heading.left - bounds.left, right: bounds.right - heading.right };
      }), orbitWidth: orbit.getBoundingClientRect().width,
        nodeSizes: [...orbit.querySelectorAll(".nhs-priority-halo__node")].map(node => {
          const { width, height } = node.getBoundingClientRect();
          return [width, height];
        }) };
    });
    expect(panelLayout.panels).toHaveLength(2);
    for (const panel of panelLayout.panels) {
      expect(panel.left, `${viewport.width}px panel left gutter`).toBeGreaterThanOrEqual(16);
      expect(panel.right, `${viewport.width}px panel right gutter`).toBeGreaterThanOrEqual(16);
    }
    if (viewport.width <= 740) expect(panelLayout.orbitWidth).toBeLessThanOrEqual(178);
    for (const [width, height] of panelLayout.nodeSizes) {
      expect(width).toBeGreaterThanOrEqual(42);
      expect(height).toBeGreaterThanOrEqual(42);
    }

    const lower = await chapterArt(page);
    expect(lower.dimensions, `${viewport.width}x${viewport.height} must decode the committed ${viewport.art} WebP`).toEqual([artDimensions[viewport.art]]);
    expect(lower.position).toBe("fixed");
    expect(lower.size.split(",")[1].trim()).toBe("contain");
    expect(lower.pointerEvents).toBe("none");
    expect(lower.repeat).not.toContain("repeat-y");
    expect(lower.transform).toBe("none");
    expect(lower.opacity).toBe("0");
    expect(lower.transitionDuration).toBe("0.8s");
  }
});

test("Chapter I phone entry keeps account controls together and the Pulse summary beside the dial", async ({ page }) => {
  await show(page);
  for (const [width, height] of [[320, 700], [360, 800], [375, 812], [390, 844], [430, 932], [740, 1000]]) {
    await page.setViewportSize({ width, height });
    const layout = await page.evaluate(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect().toJSON();
      return {
        bar: rect(".nhs-context-bar"),
        controls: [".nhs-room-brand", ".nhs-rooms-trigger", ".nhs-muse-shortcut", ".nhs-sign-out"].map(rect),
        progress: rect(".living-status__progress"), dial: rect(".nhs-command-pulse-dial"),
        metrics: rect(".living-status__metrics"), links: rect(".living-orbit"),
        scrollWidth: document.documentElement.scrollWidth,
      };
    });
    expect(layout.scrollWidth).toBeLessThanOrEqual(width);
    expect(layout.bar.height, width + "px account bar").toBeLessThanOrEqual(76);
    for (const [i, control] of layout.controls.entries()) {
      expect(control.height).toBeGreaterThanOrEqual(44);
      expect(control.width).toBeGreaterThanOrEqual(44);
      expect(control.left).toBeGreaterThanOrEqual(i ? layout.controls[i - 1].right : 0);
      expect(control.right).toBeLessThanOrEqual(width);
    }
    expect(layout.progress.right).toBeLessThanOrEqual(layout.dial.left);
    expect(layout.progress.top).toBeLessThan(layout.dial.bottom);
    expect(layout.metrics.top).toBeGreaterThanOrEqual(Math.max(layout.progress.bottom, layout.dial.bottom));
    expect(layout.links.top).toBeGreaterThanOrEqual(layout.metrics.bottom);
    if (width >= 375) expect(layout.links.bottom, width + "px room shortcuts").toBeLessThanOrEqual(height);
  }
});

test("actual chapter effect follows the halfway content boundary, reverses on scroll, handles resize and cleans up", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  for (const viewport of [viewports[0], viewports[1], viewports[7]]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await show(page);
    await installAtmosphereHook(page);
    const shell = page.locator(".app-shell");
    // A tall tablet can already show the narrative divider at entry. Honor
    // that semantic boundary instead of assuming every viewport starts in I.
    const entryChapter = await page.locator("#nhs-command-chapter-ii").evaluate(el =>
      el.getBoundingClientRect().top <= innerHeight * .46 ? "2" : "1");
    await expect(shell).toHaveAttribute("data-nhs-command-chapter", entryChapter);
    const original = await chapterArt(page);
    const heroTop = await page.locator('[data-nhs-command-scene="welcome"]').evaluate(el => el.getBoundingClientRect().top);
    await page.locator("#nhs-command-chapter-ii").evaluate(el => {
      scrollTo(0, scrollY + el.getBoundingClientRect().top - innerHeight * .46 + 40);
    });
    await expect(shell).toHaveAttribute("data-nhs-command-chapter", "2");
    await expect.poll(() => page.locator(".main-shell").evaluate(el => getComputedStyle(el, "::after").opacity)).toBe("1");
    const lower = await chapterArt(page);
    expect(lower.dimensions).toEqual([artDimensions[viewport.art]]);
    for (const key of ["position", "size", "repeat", "pointerEvents", "transform", "height", "backgroundPosition"])
      expect(lower[key], `${key} must stay stationary during foreground scroll`).toEqual(original[key]);
    expect(await page.locator('[data-nhs-command-scene="welcome"]').evaluate(el => el.getBoundingClientRect().top)).toBeLessThan(heroTop);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);

    if (testInfo.project.name === "desktop-chromium") {
      mkdirSync("design-preview/nhs-at2-owner-gallery", { recursive: true });
      await page.screenshot({ path: `design-preview/nhs-at2-owner-gallery/${viewport.art}-working-atelier.jpg`,
        type: "jpeg", quality: 88, fullPage: false, animations: "disabled" });

      // The transition capture intentionally includes Chapter I. Also show
      // the actual working panels, not just the ornamental chapter divider.
      const workroom = page.locator('[data-nhs-command-scene="workroom"]');
      await workroom.evaluate(el => {
        scrollTo(0, scrollY + el.getBoundingClientRect().top - 24);
      });
      await expect(shell).toHaveAttribute("data-nhs-command-chapter", "2");
      await expect.poll(() => page.locator(".main-shell").evaluate(el => getComputedStyle(el, "::after").opacity)).toBe("1");
      await expect(workroom.getByText("Next 3 actions")).toBeInViewport();
      const workingLayer = await chapterArt(page);
      for (const key of ["position", "size", "repeat", "pointerEvents", "transform", "height", "backgroundPosition"])
        expect(workingLayer[key], `workroom review must preserve ${key}`).toEqual(lower[key]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      await page.screenshot({ path: `design-preview/nhs-at2-owner-gallery/${viewport.art}-working-atelier-panels.jpg`,
        type: "jpeg", quality: 88, fullPage: false, animations: "disabled" });
    }
    await page.evaluate(() => scrollTo(0, 0));
    await expect(shell).toHaveAttribute("data-nhs-command-chapter", entryChapter);
    await expect.poll(() => page.locator(".main-shell").evaluate(el => getComputedStyle(el, "::after").opacity)).toBe(entryChapter === "1" ? "0" : "1");

    // Run the source cleanup while a scroll update is pending. No queued frame
    // or retained event listener may recreate the chapter state afterward.
    await page.evaluate(async () => {
      window.dispatchEvent(new Event("scroll"));
      window.__cleanupChapterAtmosphere();
      scrollTo(0, document.documentElement.scrollHeight);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await expect(shell).not.toHaveAttribute("data-nhs-command-chapter");
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await show(page);
  await installAtmosphereHook(page);
  await page.locator("#nhs-command-chapter-ii").evaluate(el => scrollTo(0, scrollY + el.getBoundingClientRect().top - 380));
  await expect(page.locator(".app-shell")).toHaveAttribute("data-nhs-command-chapter", "2");
  await page.setViewportSize({ width: 1440, height: 700 });
  await expect(page.locator(".app-shell")).toHaveAttribute("data-nhs-command-chapter", "1");
  await page.evaluate(() => window.__cleanupChapterAtmosphere());
});

test("Chapter II keeps keyboard access, WCAG A/AA text controls and reduced-motion/forced-color fallbacks", async ({ page }) => {
  test.setTimeout(120_000);
  for (const viewport of [viewports[0], viewports[1], viewports[7], viewports[8]]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await show(page);
    await installAtmosphereHook(page);
    await page.locator("#nhs-command-chapter-ii").evaluate(el => el.scrollIntoView({ block: "start", behavior: "instant" }));
    await expect(page.locator(".app-shell")).toHaveAttribute("data-nhs-command-chapter", "2");
    await expect.poll(() => page.locator(".main-shell").evaluate(el => getComputedStyle(el, "::after").opacity)).toBe("1");
    const workroom = page.locator('[data-nhs-command-scene="workroom"]');
    const links = workroom.locator('a[href]');
    expect(await links.count()).toBeGreaterThan(0);
    await links.first().focus();
    await expect(links.first()).toBeFocused();
    await page.keyboard.press("Tab");
    expect(await workroom.evaluate(el => el.contains(document.activeElement))).toBe(true);
    const result = await new AxeBuilder({ page })
      .include("#nhs-command-chapter-ii")
      .include('[data-nhs-command-scene="workroom"]')
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(result.violations.map(v => ({ id: v.id, targets: v.nodes.map(n => n.target) })), `${viewport.width}px Chapter II`).toEqual([]);
    await page.evaluate(() => window.__cleanupChapterAtmosphere());
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect((await chapterArt(page)).transitionDuration).toBe("0s");
  await page.emulateMedia({ forcedColors: "active" });
  expect(await page.locator(".main-shell").evaluate(el => getComputedStyle(el, "::after").display)).toBe("none");
  await expect(page.locator("#nhs-command-chapter-ii").getByRole("heading", { name: "The Working Atelier" })).toBeVisible();
  const link = page.locator('[data-nhs-command-scene="workroom"] a[href]').first();
  await link.focus();
  await expect(link).toBeFocused();
});
