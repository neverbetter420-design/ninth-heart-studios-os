# Chapter II artwork update · December 3, 2026

Continue draft PR #80 on `design/nhs-at2-background-handoff-20261117` from checkpoint `a731c48e94338a75d2448977820bc59c531d666d`. The owner explicitly approved the black/cobalt/crimson/magenta/silver master in the continuation request. This supersedes the earlier Chapter II missing-art gate; it does not authorize publishing or merging.

The exact source is `source/3D04F366-E993-48D8-ABB2-EB0A93670E3F.jpeg` (1536 × 864, SHA-256 `ff59fd21098e6d5eb79aa17db4419f30b8fa58c7f3fb08c1a5c9e02af42e88dd`). No blue/white replacement or generated scene is used.

| Export | Dimensions | Bytes | Selection |
| --- | --- | ---: | --- |
| Desktop WebP | 2560 × 1440 | 166866 | Landscape and wide screens |
| Tablet WebP | 1536 × 2048 | 93524 | Portrait 741–1180 CSS px |
| Mobile WebP | 941 × 1972 | 47304 | Up to 740 CSS px |

`node scripts/prepare-nhs-chapter2-artwork.mjs` reproduces exports using Sharp. Desktop is a uniform upscale of the full master, without added source detail. Portrait exports move uniformly scaled upper and lower halves to the corresponding screen edges, feathering only the empty central seams into a longer dark reading field. Every source row is retained; ornament is never stretched, regenerated, or cropped for a tall screen. The original master and resulting export checksums are recorded in `nhs-chapter2-assets.json`.

Activation is scoped to the Admin Observatory's Chapter II `main-shell::after`. The fixed, centered, non-repeating `contain` layer stays stationary while content scrolls. The existing semantic Working Atelier divider switches chapters as it crosses 46% of the viewport, with a reversible 800ms crossfade; this is the approved narrative halfway break, independent of document length. Reduced motion disables the fade, and existing contrast/transparency fallbacks remain.

Chapter I source binaries, its CSS rules, the original logo, the live Dashboard and all data/auth/navigation behavior are unchanged. Browser review uses actual component source with synthetic records and blocked network access; it is not a live authenticated account acceptance test. PR #80 remains draft. No deploy, merge, paid service, or external record change is part of this update.

## Validation

- The repository has no configured lint task. JavaScript syntax checks, CSS parsing and `git diff --check` pass.
- `npm run typecheck` and `npm run build` pass locally. The existing Next.js 16.4.3 dependency reports a known security advisory; the build succeeds after its one-time reminder. Dependencies were not changed for this artwork update.
- Chapter II master/export verification, the existing Chapter I checksum gate, AT2 activation, Velvet Atelier pilot and navigation guards pass.
- `npx playwright test --config=playwright.command-chapters.config.mjs`: six tests pass across desktop/mobile Chromium projects, both with source styles and with `NHS_VISUAL_BUILT_CSS=1` production CSS/fonts (12 passes total). Nine viewport cases verify actual asset decoding, tablet orientation, breakpoint edges and no horizontal overflow. The actual source effect is executed with a minimal React effect harness to verify scrolling, reversal, resize and cleanup, without claiming full app hydration coverage.
- Chapter II has no axe WCAG A/AA violations at 1440px, 1024px portrait, 390px and 320px in that offline fixture. Keyboard focus, reduced motion and forced-color fallback checks pass. Desktop/tablet/mobile review screenshots are generated under `design-preview/nhs-at2-owner-gallery`.
