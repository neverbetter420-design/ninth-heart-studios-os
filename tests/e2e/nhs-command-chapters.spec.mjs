import { test, expect } from "@playwright/test";
import { previewCSS, renderNocturne } from "../helpers/nocturne-render.mjs";

// This uses real Dashboard and LivingStudioHub component source with synthetic
// records only. It does not authenticate or populate any external account.
test("approved Command Center chapters use a real content boundary, fixed crossfade and no fake metrics", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const { html } = await renderNocturne("admin", "populated", "home");
  await page.route("**/*", route => route.abort());
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.setContent('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>' + html + '</body></html>');
    await page.addStyleTag({ content: previewCSS });
    const hero = page.locator('.nocturne-command-center [data-nhs-command-scene="welcome"]');
    const divider = page.locator("#nhs-command-chapter-ii");
    const chapterTwo = page.locator('.nocturne-command-center [data-nhs-command-scene="workroom"]');
    await expect(hero).toBeVisible();
    await expect(divider.getByRole("heading", { name: "The Working Atelier" })).toBeVisible();
    await expect(chapterTwo).toBeVisible();
    await expect(hero.getByText("Studio Pulse")).toBeVisible();
    await expect(chapterTwo.getByText("Next 3 actions")).toBeVisible();
    const geometry = await page.evaluate(() => {
      const hero = document.querySelector('[data-nhs-command-scene="welcome"]');
      const divider = document.getElementById("nhs-command-chapter-ii");
      const work = document.querySelector('[data-nhs-command-scene="workroom"]');
      const shell = document.querySelector(".main-shell");
      const after = getComputedStyle(shell, "::after");
      const legacy = getComputedStyle(document.querySelector(".nocturne-command-center"), "::before");
      return {
        heroBottom: hero.getBoundingClientRect().bottom,
        dividerTop: divider.getBoundingClientRect().top,
        dividerBottom: divider.getBoundingClientRect().bottom,
        workTop: work.getBoundingClientRect().top,
        backgroundFixed: after.position,
        backgroundSize: after.backgroundSize,
        backgroundOpacity: after.opacity,
        chapterFallbackArtwork: getComputedStyle(shell, "::before").backgroundImage,
        chapterOnePosition: getComputedStyle(shell, "::before").position,
        chapterOneSize: getComputedStyle(shell, "::before").backgroundSize,
        legacyOverlayContent: legacy.content,
        legacyOverlayImage: legacy.backgroundImage,
        heroPaddingTop: getComputedStyle(hero).paddingTop,
        heroBorderWidth: getComputedStyle(hero).borderTopWidth,
        heroBackground: getComputedStyle(hero).backgroundImage,
        docWidth: document.documentElement.scrollWidth
      };
    });
    expect(geometry.dividerTop).toBeGreaterThanOrEqual(geometry.heroBottom - 2);
    expect(geometry.workTop).toBeGreaterThanOrEqual(geometry.dividerBottom - 2);
    expect(geometry.backgroundFixed).toBe("fixed");
    expect(geometry.backgroundSize).toContain("contain");
    expect(geometry.backgroundOpacity).toBe("0");
    // Verify the approved responsive image, not the retired photograph.
    expect(geometry.chapterFallbackArtwork).toContain("data:image/png;base64,");
    const decoded = await page.locator(".main-shell").evaluate(async el => {
      const match = getComputedStyle(el, "::before").backgroundImage.match(/data:image\/png;base64,[A-Za-z0-9+/=]+/);
      if (!match) return null;
      const image = new Image();
      image.src = match[0];
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    });
    expect(decoded).toEqual(width <= 740 ? [942, 1670] : [1672, 941]);
    expect(geometry.chapterOnePosition).toBe("fixed");
    expect(geometry.chapterOneSize).toContain("contain");
    expect(geometry.chapterFallbackArtwork).not.toContain("data:image/webp");
    expect(geometry.chapterFallbackArtwork).toContain("radial-gradient");
    expect(geometry.heroBorderWidth).toBe("0px");
    expect(geometry.heroBackground).toBe("none");
    expect(geometry.legacyOverlayContent).toBe("none");
    expect(geometry.legacyOverlayImage).toBe("none");
    if (width <= 740) {
      expect(Number.parseFloat(geometry.heroPaddingTop), "mobile chapter should not have oversized empty top gutter").toBeLessThanOrEqual(44);
    }
    expect(geometry.docWidth).toBeLessThanOrEqual(width);

    // Preview is static SSR. Simulate the client hook's attribute assignment
    // to verify the final stylesheet visibly switches chapters.
    await page.locator(".app-shell").evaluate(el => { el.dataset.nhsCommandChapter = "2"; });
    await expect.poll(() => page.locator(".main-shell").evaluate(el => getComputedStyle(el, "::after").opacity)).toBe("1");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    // The lower chapter must be passive, fixed and independent of Chapter I.
    const main = page.locator(".main-shell");
    const lowerLayer = await main.evaluate(el => {
      const style = getComputedStyle(el, "::after");
      return { image: style.backgroundImage, pointerEvents: style.pointerEvents, repeat: style.backgroundRepeat };
    });
    expect(lowerLayer.pointerEvents).toBe("none");
    expect(lowerLayer.repeat).not.toContain("repeat-y");
    expect(lowerLayer.image).toContain("radial-gradient");

    // Capture only one desktop and one portrait review image across the
    // two configured browser projects. Static SSR uses synthetic records;
    // the chapter state is intentionally simulated, not a live scroll-hook test.
    const isMobileProject = testInfo.project.name.startsWith("mobile");
    if ((!isMobileProject && width === 1440) || (isMobileProject && width === 390)) {
      await divider.evaluate(el => el.scrollIntoView({ block: "start", behavior: "instant" }));
      await page.screenshot({
        path: `design-preview/nhs-at2-owner-gallery/${isMobileProject ? "mobile" : "desktop"}-working-atelier.jpg`,
        type: "jpeg", quality: 88, fullPage: false, animations: "disabled"
      });
    }

    // Test the responsive mapping using harmless, temporary color markers.
    // Do not persist or install placeholder imagery into the actual app.
    const shell = page.locator(".app-shell");
    await shell.evaluate(el => {
      el.style.setProperty("--nhs-command-chapter-ii-desktop", "linear-gradient(rgb(1, 2, 3), rgb(1, 2, 3))");
      el.style.setProperty("--nhs-command-chapter-ii-mobile", "linear-gradient(rgb(4, 5, 6), rgb(4, 5, 6))");
    });
    const selected = await main.evaluate(el => getComputedStyle(el, "::after").backgroundImage);
    expect(selected).toContain(width <= 740 ? "rgb(4, 5, 6)" : "rgb(1, 2, 3)");
    expect(selected).not.toContain(width <= 740 ? "rgb(1, 2, 3)" : "rgb(4, 5, 6)");
    await shell.evaluate(el => {
      el.style.removeProperty("--nhs-command-chapter-ii-desktop");
      el.style.removeProperty("--nhs-command-chapter-ii-mobile");
      el.dataset.nhsCommandChapter = "1";
    });
    await expect.poll(() => main.evaluate(el => getComputedStyle(el, "::after").opacity)).toBe("0");
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  const duration = await page.locator(".main-shell").evaluate(el => getComputedStyle(el, "::after").transitionDuration);
  expect(duration).toBe("0s");
});
