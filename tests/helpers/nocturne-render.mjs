import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve, dirname } from "node:path";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const root = resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
const styles = ["globals", "phase2", "phase3", "phase4", "phase7", "scanner", "navigation", "nocturne", "nocturne-phase3", "nocturne-command", "nocturne-priority-halo", "atelier-studio", "nocturne-leads", "nocturne-management", "nocturne-documents", "nocturne-studio", "nocturne-radar", "nocturne-atmosphere", "soft-welcome", "atelier-color-story", "nocturne-soft-atelier", "seven-rooms", "nocturne-dark-rose", "nocturne-rooms-refined", "nocturne-atelier-compass", "nocturne-dark-rose-cinematic", "nocturne-dark-rose-everywhere", "nocturne-room-environments", "nocturne-scanner", "nocturne-muse-ai", "nocturne-project-guide", "velvet-atelier-admin-pilot", "open-plan", "nhs-room-editorial", "visual-first", "living-atelier-pulse-dock", "living-atelier-client-sanctuary", "living-atelier-muse-chamber", "living-atelier-crystal-glass", "living-atelier-typefaces", "living-atelier-artwork-active", "nhs-command-reference-stage", "nhs-command-chapters"];
// The visual suite denies network access, so embed only these two local, vetted
// decorative assets. This allows screenshots to show the same artwork as the app.
const approvedArtwork = new Set(["nocturne-floral-arch.svg", "atelier-botanical-arch.svg", "nhs-dark-rose-photographic.webp", "nhs-room-electric-oracle.svg", "nhs-room-rose-reliquary.svg", "nhs-room-artist-atelier.svg", "nhs-room-archive-seal.svg", "nhs-room-velvet-oracle.svg", "nhs-room-private-atelier.svg", "nhs-wallpaper-electric.svg", "nhs-wallpaper-rose.svg", "nhs-wallpaper-artist.svg", "nhs-wallpaper-archive.svg", "nhs-wallpaper-velvet.svg", "nhs-wallpaper-private.svg", "nhs-scene-electric.webp", "nhs-scene-rose.webp", "nhs-scene-artist.webp", "nhs-scene-archive.webp", "nhs-scene-velvet.webp", "nhs-scene-private.webp", "nhs-living-atelier-observatory.webp", "nhs-living-atelier-client-sanctuary.webp"]);
// This new decorative background is owner-approved and is embedded locally
// only when the exact committed image matches its source SHA-256.
const approvedArtworkHashes = new Map([
  ["nhs-living-atelier-observatory.webp", "e5130cae5a1a8d30e6b2c0a09cd59d6350a36f278240f5f55480fc850a0c0284"],
  ["nhs-living-atelier-client-sanctuary.webp", "b0b259d26af5ac7d8ff07dbdc1c65fb5b517ad6856b8f9ec74ff1d10182ed9d6"],
]);
// The newly imported eight NHS scenes have been verified by the draft importer.
// Never blindly embed files from CSS: source preview uses the pinned manifest
// hashes, a strict name pattern, and exactly eight reviewed filenames.
const at2Assets = JSON.parse(readFileSync(resolve(root, "docs/design/nhs-at2-assets.json"), "utf8"));
if (at2Assets.assets?.length !== 7 || "reserve" in at2Assets) {
  throw new Error("STOP: approved NHS AT2 image manifest must have exactly seven non-medical app images");
}
for (const { file, sha256 } of at2Assets.assets) {
  if (!/^nhs-at2-[a-z0-9-]+\.webp$/.test(file) || !/^[0-9a-f]{64}$/.test(sha256)) {
    throw new Error("STOP: invalid NHS AT2 image declaration: " + file);
  }
  if (file === "nhs-at2-project-pipeline.webp") throw new Error("STOP: rejected medical artwork returned");
  approvedArtwork.add(file);
  approvedArtworkHashes.set(file, sha256);
}
for (const [file, hash] of [
  ["nhs-rose-desktop.webp", "13cfba0e70f30a25163b0a30cc0a57b3302da92f2e3013fe82635a34457f49ef"],
  ["nhs-rose-portrait.webp", "129f3a08ca974d4e002ae5a06ca620dabffbb2c5d433bfbc8f5a0cfae2f63e0b"],
  ["nhs-electric-mobile.webp", "f733ecb141cc309b10fcbfb7cf7734ae61e81c8745767018f0af63c12b0ebbff"],
  ["nhs-command-chapter1-desktop.png", "e7e59728a863cf96287109481e04653654aa6d9c5104a4a96b45172be8ee5411"],
  ["nhs-command-chapter1-mobile.png", "700e06d16362e15d3a10500acedf5470d2d1011e6883126ec45e816bb3c0866e"],
  ["nhs-command-chapter2-desktop.webp", "8675b3cfc98f962cfa6008d3c2e803a3eb870e85cb0bcf9824fd532a2cdfa85a"],
  ["nhs-command-chapter2-tablet.webp", "fdc5ae046788a0029a1956b250dcb9ffa739fc7a5e440d2a830ca9329df529e0"],
  ["nhs-command-chapter2-mobile.webp", "da7c43aec77818b3b5c0f071c73df8e2c4f88c456da7792f2aa046b9ca1fef2f"],
]) {
  approvedArtwork.add(file);
  approvedArtworkHashes.set(file, hash);
}
const built = process.env.NHS_VISUAL_BUILT_CSS === "1";
const chunks = resolve(root, ".next/static/chunks");
function builtStyles() {
  const manifest = readFileSync(resolve(root, ".next/server/app/(protected)/(admin)/page_client-reference-manifest.js"), "utf8");
  const match = manifest.match(/"entryCSSFiles":(\{.*?\}),"entryJSFiles"/);
  if (!match) throw new Error("Build CSS manifest unavailable; run npm run build first");
  const entries = JSON.parse(match[1]);
  const layout = Object.keys(entries).find(key => key.endsWith("/app/layout"));
  if (!layout || !entries[layout].length) throw new Error("Build CSS has no root layout");
  return entries[layout].map(({ path }) => {
    if (!/^static\/chunks\/[a-zA-Z0-9_-]+\.css$/.test(path)) throw new Error("Unexpected build CSS path");
    return readFileSync(resolve(root, ".next", path), "utf8");
  }).join("\n");
}
// Opt in after a clean production build to review its processed CSS and exact
// self-hosted fonts. Ordinary network-blocked tests use explicit system fallbacks.
const sourceCSS = built
  ? builtStyles()
  : styles.map((name) => readFileSync(resolve(root, `app/${name}.css`), "utf8")).join("\n");
export const previewTypography = built ? "Production CSS and embedded fonts" : "Source CSS and system fallback fonts";
export const previewCSS = (sourceCSS + (built
  ? '\n:root { --font-cinzel: "Cinzel", "Cinzel Fallback"; --font-dm-sans: "DM Sans", "DM Sans Fallback"; }'
  : '\n:root { --font-cinzel: Georgia; --font-dm-sans: Arial; }'))
  .replace('@import "tailwindcss";', "")
  .replace(/url\(["']?([^"'()]+\.woff2)["']?\)/g, (_, path) => {
    if (!built || !/^\.\.\/media\/[a-zA-Z0-9_.-]+\.woff2$/.test(path)) throw new Error(`Unexpected preview font: ${path}`);
    return `url("data:font/woff2;base64,${readFileSync(resolve(chunks, path)).toString("base64")}")`;
  })
  .replace(/url\(["']?\/visuals\/([a-z0-9-]+\.(?:svg|webp|png))["']?\)/g, (original, filename) => {
    if (!approvedArtwork.has(filename)) throw new Error(`Unapproved visual asset: ${filename}`);
    const asset = readFileSync(resolve(root, "public/visuals", filename));
    const expectedHash = approvedArtworkHashes.get(filename);
    if (expectedHash && createHash("sha256").update(asset).digest("hex") !== expectedHash) {
      throw new Error(`STOP: approved image changed: ${filename}`);
    }
    if (filename.endsWith(".png")) return `url("data:image/png;base64,${asset.toString("base64")}")`;
    return filename.endsWith(".webp")
      ? `url("data:image/webp;base64,${asset.toString("base64")}")`
      : `url("data:image/svg+xml,${encodeURIComponent(asset.toString("utf8"))}")`;
  });

// Render the actual draft components with in-memory synthetic reads. No hosted
// SDK, credentials, server actions, database, or network connection is loaded.
export async function renderNocturne(role, scenario = "normal", view = "home", section = "") {
  const musePreview = view === "muse-ai-preview";
  if (musePreview) view = "muse";
  const longTitle = "Alexandria's extraordinarily detailed studio website and international collection";
  const project = { id: "synthetic-a", client_id: "synthetic-client", name: scenario === "long" ? longTitle : "Synthetic Studio Website", status: "design", progress: 100, due_date: null, internal_notes: null, clients: { name: "Synthetic Studio" } };
  const rows = {
    profiles: [{ id: "synthetic-review-user" }],
    muse_drafts: [], proposals: [], automations: [], automation_runs: [], notifications: [],
    clients: scenario === "empty" ? [] : [{ id: "synthetic-client", name: scenario === "long" ? "UnbrokenClientName".repeat(8) : "Cedar & Stone", website: "https://example.com/", primary_email: scenario === "long" ? "contact".repeat(18) + "@example.invalid" : "hello@example.invalid", status: scenario === "archived" ? "archived" : "active", client_memberships: [{ profile_id: "synthetic-profile" }], projects: [{ id: "synthetic-a" }] }],
    client_memberships: ["empty", "quiet"].includes(scenario) ? [] : [{ profile_id: "synthetic-profile", member_role: "client", profiles: { full_name: scenario === "long" ? "UnbrokenMemberName".repeat(8) : "Jamie Morgan", email: scenario === "long" ? "memberemail".repeat(12) + "@example.invalid" : "jamie@example.invalid", role: "client" } }],
    projects: ["empty", "quiet"].includes(scenario) ? [] : scenario === "populated" ? [
      { ...project, name: "Cedar & Stone Website", progress: 72 },
      { ...project, id: "synthetic-b", name: "Mira Studio", status: "build", progress: 46 },
      { ...project, id: "synthetic-c", name: "Northline Editions", status: "discovery", progress: 18 },
    ] : [project],
    approvals: scenario === "empty" ? [] : [{ id: "synthetic-approval", title: scenario === "long" ? "UnbrokenApprovalTitle".repeat(8) : "Review the homepage design", project_id: project.id, status: "pending", requested_at: "2026-10-01T12:00:00Z" }],
    leads: scenario === "populated" || (view.startsWith("lead") && scenario !== "empty") ? ["Cedar & Stone", "Mira Studio", "Northline Editions"].map((name, i) => ({
      id: `synthetic-lead-${i}`, business_name: scenario === "long" ? "UnbrokenBusinessName".repeat(9) : name, acquisition_type: "outbound",
      momentum_state: "Waiting on Me", status: "prospect", next_action_kind: "reply",
      score: 82 - i * 12, email: scenario === "long" ? "longemail".repeat(12) + "@example.invalid" : "hello@example.invalid", contact_name: "Jamie Morgan", website: "https://example.invalid",
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    })) : [], opportunities: [],
    activities: scenario === "populated" ? [
      { id: "synthetic-event-1", event_type: "design_shared", summary: "Homepage concept shared with Cedar & Stone", created_at: new Date(Date.now() - 3600000).toISOString() },
      { id: "synthetic-event-2", event_type: "project_updated", summary: "Mira Studio moved into development", created_at: new Date(Date.now() - 7200000).toISOString() },
      { id: "synthetic-event-3", event_type: "notes_updated", summary: "Northline Editions discovery notes updated", created_at: new Date(Date.now() - 86400000).toISOString() },
    ] : [],
    tasks: [], milestones: [], launch_items: [], messages: view === "project" && scenario === "populated" ? [
      { id: "synthetic-message-self", project_id: project.id, sender_id: "synthetic-review-user", body: "The botanical direction feels right. Thank you for sharing it.", created_at: "2026-10-18T15:00:00Z" },
      { id: "synthetic-message-other", project_id: project.id, sender_id: "synthetic-other", body: "A considered next step: we can review the homepage together.", created_at: "2026-10-18T16:00:00Z" },
    ] : [], documents: [],
    prospects: scenario === "empty" ? [] : [
      { id: "synthetic-no-site", business_name: scenario === "long" ? "UnbrokenBusinessName".repeat(8) : "Cedar & Stone", address: "Puyallup, WA", category: "bar", website: null, signals: { has_website: false, reachable: false, social_profiles: [{ platform: "facebook", url: "https://www.facebook.com/cedarandstone/", source: "listing", status: "unconfirmed", evidence: "Public profile unavailable; manual review required" }] }, opportunity_score: 35, outreach_status: "none", status: "new" },
      { id: "synthetic-rough-site", business_name: "Mira Studio", category: "hairdresser", address: "Tacoma, WA", website: "https://example.com/", signals: { has_website: true, reachable: true, https: false, mobile_viewport: false, builder: "Wix", title_ok: false, description_ok: false }, opportunity_score: 65, outreach_status: "none", status: "new" },
    ],
    deep_scan_jobs: scenario === "empty" ? [] : [{
      id: "6423aa00-0ac6-4c3e-9511-20e8e7d8f1c4", area_label: "Puyallup, WA",
      status: "ready", requested: 25, position: 12,
      created_count: 7, refreshed_count: 1, held_count: 4, conflict_count: 0,
      candidates: Array.from({ length: 25 }, (_, i) => ({ source_ref: `node:${100+i}` })),
      last_error: null, lease_until: null, created_at: "2026-10-28T08:00:00Z",
    }, {
      id: "d32318a8-5071-4d1d-9cc9-7fed648d2101", area_label: "Lakewood, WA",
      status: "paused", requested: 12, position: 6,
      created_count: 3, refreshed_count: 0, held_count: 3, conflict_count: 0,
      candidates: Array.from({ length: 12 }, (_, i) => ({ source_ref: `node:${300+i}` })),
      last_error: "An earlier test audit was paused", lease_until: null,
      created_at: "2026-10-28T07:00:00Z",
    }, {
      id: "d32318a8-5071-4d1d-9cc9-7fed648d2102", area_label: "Tacoma, WA",
      status: "running", requested: 12, position: 0,
      created_count: 0, refreshed_count: 0, held_count: 0, conflict_count: 0,
      candidates: Array.from({ length: 12 }, (_, i) => ({ source_ref: `node:${500+i}` })),
      last_error: null, lease_until: "2001-01-01T00:00:00Z",
      created_at: "2026-10-28T06:00:00Z",
    }],
    revision_rounds: [], change_orders: [], contracts: [], form_submissions: [], form_templates: [], templates: [],
    files: view === "project" && scenario === "populated" ? [{ id: "synthetic-image", filename: "Shared design.png", mime_type: "image/png", visibility: "client", size_bytes: 100, created_at: "2026-10-01T12:00:00Z", object_path: "synthetic.png" }] : [],
  };
  const portalResource = view.startsWith("portal-") ? view.slice(7) : null;
  if (portalResource && scenario !== "empty") {
    const stamp = "2026-10-18T15:00:00Z";
    rows.messages = [{ id: "synthetic-message", project_id: project.id, body: "The botanical direction feels right. Thank you for sharing it.", created_at: stamp }];
    rows.files = [{ id: "synthetic-file", project_id: project.id, filename: "Homepage concept.png", created_at: stamp }];
    rows.documents = [{ id: "synthetic-document", project_id: project.id, title: "Project welcome and next steps", kind: "document", created_at: stamp }];
    rows.contracts = [{ id: "synthetic-contract", project_id: project.id, title: "Website design agreement", status: "sent", created_at: stamp }];
    rows.form_submissions = [{ id: "synthetic-form", project_id: project.id, status: "sent", created_at: stamp }];
  }
  if (["pipeline", "client-detail"].includes(view) && scenario === "long") rows.projects[0].name = "UnbrokenProjectTitle".repeat(10);
  if (view === "clients" && scenario === "populated") rows.clients = ["Cedar & Stone", "Mira Studio", "Northline Editions"].map((name, i) => ({ ...rows.clients[0], id: i ? `synthetic-client-${i}` : "synthetic-client", name, status: i === 2 ? "archived" : "active", projects: Array.from({length: 3-i}, (_, j) => ({ id: `project-${i}-${j}` })) }));
  if (view === "pipeline" && scenario === "stages") rows.projects = ["discovery", "content", "design", "build", "review", "launch", "care", "on_hold", "legacy_phase"].map((status, i) => ({ ...project, id: `synthetic-stage-${i}`, name: `Sample ${status} project`, status, progress: i === 0 ? 120 : i * 10, due_date: "2020-01-01" }));
  const documentViews = { contracts: "contracts", "contract-detail": "contracts", forms: "forms", "form-detail": "forms", templates: "templates", "template-detail": "templates" };
  if (view in documentViews) {
    const title = scenario === "long" ? "UnbrokenStudioDocumentTitle".repeat(9) : "Website design agreement";
    const stamp = "2026-10-12T20:00:00Z";
    rows.contracts = scenario === "empty" ? [] : [{ id: "synthetic-contract", project_id: project.id, title, status: ["sent", "signed", "voided"].includes(scenario) ? scenario : "draft", body: scenario === "long" ? "UnbrokenContractTerms".repeat(35) : "A considered website for Cedar & Stone.\n\nScope, timeline and payment terms are recorded here.", created_at: stamp, sent_at: scenario === "sent" || scenario === "signed" ? stamp : null, signed_at: scenario === "signed" ? stamp : null, signer_name: "Jamie Morgan", signer_email: scenario === "long" ? "signer".repeat(30) + "@example.invalid" : "jamie@example.invalid", signer_ip: "192.0.2.1", signature_hash: "a".repeat(64) }];
    if (scenario === "opportunity") { rows.contracts[0].project_id = null; rows.contracts[0].opportunity_id = "synthetic-opportunity"; }
    rows.templates = scenario === "empty" ? [] : [{ id: "synthetic-template", name: scenario === "long" ? title : "Website project agreement", category: "contract", content: { body: scenario === "long" ? "UnbrokenTemplateBody".repeat(35) : "Project scope\n\nA useful starting point for each new website." }, active: scenario !== "archived", created_at: stamp, updated_at: stamp }];
    rows.form_templates = scenario === "empty" ? [] : [{ id: "synthetic-form", name: scenario === "long" ? title : "Website project intake", category: "document", description: scenario === "long" ? "UnbrokenDescription".repeat(20) : "The essentials for a considered first conversation.", active: !["archived", "imported", "source-error"].includes(scenario), fields: scenario === "no-fields" ? [] : [{ id: "field-name", label: scenario === "long" ? "UnbrokenFieldLabel".repeat(12) : "Business name", type: "text", required: true }, { id: "field-choice", label: "Project goals", type: "select", required: false, options: ["New website", "Redesign"], help: "Choose the closest fit." }], created_at: stamp, updated_at: stamp, source_file_path: ["imported", "source-error"].includes(scenario) ? "templates/synthetic-form/reference.pdf" : null, source_file_name: "Brand reference.pdf" }];
    rows.form_submissions = scenario === "empty" || scenario === "no-fields" ? [] : [{ id: "synthetic-submission", project_id: project.id, status: "submitted", submitted_at: stamp, signer_name: scenario === "long" ? "UnbrokenSignerName".repeat(15) : "Jamie Morgan", total_cents: 90000, created_at: stamp }];
    if (scenario === "populated") {
      rows.contracts.push({ ...rows.contracts[0], id: "synthetic-sent", title: "Mira Studio · Monthly care", status: "sent" }, { ...rows.contracts[0], id: "synthetic-signed", title: "Northline Editions · Website", status: "signed" });
      rows.templates.push({ ...rows.templates[0], id: "synthetic-document-template", name: "A welcome to the studio", category: "document" });
      rows.form_templates.push({ ...rows.form_templates[0], id: "synthetic-invoice", name: "Project invoice", category: "invoice" });
    }
  }
  if (view === "muse") {
    const stamp = new Date(Date.now() - 20 * 86400000).toISOString();
    if (scenario !== "empty") {
      rows.leads = [{ id: "synthetic-muse-lead", business_name: scenario === "long" ? "UnbrokenLeadName".repeat(15) : "Cedar & Stone", contact_name: "Jamie Morgan", acquisition_type: "outbound", momentum_state: "Waiting on Them", status: "contacted", last_activity_at: stamp, updated_at: stamp, created_at: stamp, last_outreach_at: stamp, next_action_kind: "follow_up", score: 82 }];
      rows.projects = [{ ...project, updated_at: new Date().toISOString() }];
      rows.muse_drafts = [{ id: "synthetic-draft", subject: scenario === "long" ? "UnbrokenDraftSubject".repeat(15) : "A considered next step for Cedar & Stone", body: scenario === "long" ? "UnbrokenDraftBody".repeat(40) : "Hi Jamie,\n\nA starting point for our next conversation.\n\nHailey", kind: "follow_up", created_at: new Date().toISOString(), status: "draft" }];
    }
    if (scenario === "risk-order") {
      rows.projects = [{ ...project, id: "watch-project", name: "Watch project", updated_at: new Date().toISOString() }, { ...project, id: "critical-project", name: "Critical project", updated_at: stamp }];
      rows.approvals = [{ id: "watch-approval", project_id: "watch-project", decided_at: null }];
      rows.milestones = [1,2].map(i => ({ title: `Overdue ${i}`, project_id: "critical-project", status: "in_progress", due_date: "2020-01-01" }));
    }
  }
  if (["opportunities", "opportunity-detail"].includes(view)) {
    const stamp = "2026-10-18T15:00:00Z";
    const title = scenario === "long" ? "UnbrokenOpportunityTitle".repeat(15) : "Cedar & Stone · Website redesign";
    rows.opportunities = scenario === "empty" && view === "opportunities" ? [] : [{ id: "synthetic-opportunity", source: "Referral", title, url: scenario === "unsafe-url" ? "javascript:alert(1)" : "https://example.invalid/listing", external_id: null, score: scenario === "unscored" || scenario === "empty" ? null : 86, fit: scenario === "long" ? "UnbrokenFitNotes".repeat(30) : "Clear scope, sensible budget, and work that fits the studio.", status: "qualified", metadata: { fit_breakdown: { project_fit: 20, budget: 16, platform: 20, niche: 16, clarity: 14 } }, created_at: stamp, updated_at: stamp }];
    if (scenario === "populated" || scenario === "filtered") rows.opportunities.push({ ...rows.opportunities[0], id: "synthetic-second", title: "Mira Studio · Booking site", source: "Direct", status: "proposal", score: 74 }, { ...rows.opportunities[0], id: "synthetic-third", title: "Northline Editions · Brand refresh", source: "Manual", status: "won", score: null });
    rows.proposals = scenario === "empty" ? [] : [{ id: "synthetic-proposal", opportunity_id: "synthetic-opportunity", title: scenario === "long" ? "UnbrokenProposalTitle".repeat(15) : "A considered website for Cedar & Stone", content: scenario === "long" ? "UnbrokenProposalBody".repeat(50) : "A clear scope, a careful build, and a website with a little soul.", status: scenario === "sent" ? "sent" : "draft", created_at: stamp, updated_at: stamp }];
  }
  if (view === "automations" && scenario !== "empty") {
    const stamp = "2026-10-18T15:00:00Z";
    rows.automations = [{ id: "synthetic-automation", key: "stale_lead_digest", name: scenario === "long" ? "UnbrokenAutomationName".repeat(15) : "Stale lead digest", description: scenario === "long" ? "UnbrokenAutomationDescription".repeat(25) : "Flags leads that have gone quiet.", kind: "internal", enabled: scenario === "enabled", last_run_at: stamp, last_status: "ok" }];
    rows.automation_runs = [{ id: "synthetic-run", automation_id: "synthetic-automation", started_at: stamp, finished_at: stamp, status: scenario === "failed-run" ? "error" : "ok", summary: scenario === "long" ? "UnbrokenRunSummary".repeat(30) : "One quiet lead flagged for review." }];
    rows.notifications = [{ id: "synthetic-notification", title: scenario === "long" ? "UnbrokenNotificationTitle".repeat(15) : "Cedar & Stone is going quiet", body: scenario === "long" ? "UnbrokenNotificationBody".repeat(40) : "Review the conversation before the trail goes cold.", href: "/leads", kind: "warning", read: scenario === "read", created_at: stamp }];
  }
  const supabase = { storage: { from: () => ({ createSignedUrl: async () => ({ data: scenario === "source-error" ? null : { signedUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=" } }) }) }, from(table) {
    if (!(table in rows)) throw new Error(`Unexpected preview table: ${table}`);
    const result = { data: rows[table], count: rows[table].length, error: (view === "scanner" && scenario === "error" && table === "prospects") || (["opportunities", "opportunity-detail"].includes(view) && scenario === "error" && table === "opportunities") || (view === "opportunity-detail" && scenario === "proposals-error" && table === "proposals") || (view === "automations" && ((scenario === "error" && table === "automations") || (scenario === "runs-error" && table === "automation_runs") || (scenario === "notifications-error" && table === "notifications"))) || (scenario === "error" && (table === "projects" || table === "leads")) || (scenario === "members-error" && table === "client_memberships") || (scenario === "client-choices-error" && table === "clients") || (scenario === "error" && view in documentViews && table === (view.startsWith("contract") ? "contracts" : view.startsWith("form") ? "form_templates" : "templates")) || (scenario === "projects-error" && table === "projects") || (scenario === "submissions-error" && table === "form_submissions") || (scenario === "template-choices-error" && table === "templates") || (view === "muse" && scenario === "error" && table === "opportunities") || (view === "muse" && scenario === "risk-error" && table === "milestones") || (view === "muse" && scenario === "drafts-error" && table === "muse_drafts") || (view === "settings" && scenario === "error" && table === "profiles") ? { message: "Synthetic read failure" } : null };
    // Isolate failing dashboard reads without interfering with unrelated rooms.
    if (view === "home" && ((scenario === "radar-error" && table === "opportunities") || (scenario === "activity-error" && table === "activities"))) {
      result.error = { message: "Synthetic read failure" };
    }
    const chain = { then: (ok, fail) => Promise.resolve(result).then(ok, fail) };
    for (const method of ["select", "eq", "neq", "not", "order", "limit", "in"]) chain[method] = () => chain;
    if (view === "muse" && ["tasks", "milestones", "approvals"].includes(table)) chain.eq = (key,value) => { result.data = rows[table].filter(row => row[key] === value); return chain; };
    chain.maybeSingle = () => { result.data = rows[table][0] ?? null; return chain; };
    return chain;
  } };
  const path = view.startsWith("portal-") ? `/portal/${view.slice(7)}` : view === "navigation" ? section : view === "opportunity-detail" ? "/opportunities/synthetic-opportunity" : ["muse", "settings", "automations", "opportunities"].includes(view) ? `/${view}` : view in documentViews ? `/${documentViews[view]}${view.endsWith("-detail") ? "/synthetic-document" : ""}` : view === "clients" ? "/clients" : view === "client-detail" ? "/clients/synthetic-client" : view === "pipeline" ? "/projects" : view === "scanner" ? "/leads/discover" : view.startsWith("lead") ? (view === "leads" ? "/leads" : "/leads/synthetic-lead-0") : view === "project" ? (role === "admin" ? "/projects/synthetic-a" : "/portal/projects/synthetic-a") : role === "admin" ? "/" : "/portal";
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} };
    cache.set(file, module);
    const code = ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
      fileName: file,
    }).outputText;
    const localRequire = (name) => {
      if (name === "next/cache") return { revalidatePath: () => { throw new Error("Preview mutations are disabled"); } };
      if (name === "@/lib/email") return { isEmailConfigured: () => scenario === "email-configured" };
      if (name === "@/lib/supabase/server") return { createClient: async () => supabase };
      if (name === "@/lib/auth") {
        const identity = async () => ({ user: { id: "synthetic-review-user" }, profile: { role, email: scenario === "long" ? "account".repeat(30) + "@example.invalid" : "alex@example.invalid", full_name: scenario === "long" ? "Alexandria" : "Alex" } });
        return { requireUser: identity, requireAdmin: identity };
      }
      if (name.endsWith("/actions") || name === "./deep-actions") return new Proxy({}, { get: () => async () => { throw new Error("Preview actions are disabled"); } });
      if (name === "next/link") return { __esModule: true, default: ({ children, prefetch, ...props }) => React.createElement("a", props, children) };
      if (name === "next/navigation") return { usePathname: () => path, useRouter: () => ({ refresh() {} }), redirect: () => { throw new Error("Unexpected preview redirect"); }, notFound: () => { throw new Error("Synthetic project not found"); } };
      if (name.startsWith("@/") || name.startsWith(".")) {
        const base = name.startsWith("@/") ? resolve(root, name.slice(2)) : resolve(dirname(file), name);
        const resolved = [base, base + ".tsx", base + ".ts"].find((candidate) => existsSync(candidate));
        if (!resolved) throw new Error(`Missing preview import: ${name}`);
        if (musePreview && role === "admin" && name === "./MuseConcierge") {
          const { MuseConcierge } = load(resolved);
          return { MuseConcierge: props => React.createElement(MuseConcierge, { ...props, previewOpen: true }) };
        }
        return load(resolved);
      }
      if (!["react", "react-dom", "react/jsx-runtime"].includes(name)) throw new Error(`Unapproved preview import: ${name}`);
      return require(name);
    };
    vm.runInNewContext(code, { require: localRequire, module, exports: module.exports, console, Date, URL, URLSearchParams }, { filename: file });
    return module.exports;
  }
  const { AppShell } = load(resolve(root, "components/AppShell.tsx"));
  const Page = portalResource && !["projects", "documents"].includes(portalResource) ? () => load(resolve(root, "components/portal/PortalResourcePage.tsx")).PortalResourcePage({ kind: portalResource }) : portalResource ? load(resolve(root, `app/(protected)/portal/${portalResource}/page.tsx`)).default : view === "opportunity-detail" ? load(resolve(root, "app/(protected)/(admin)/opportunities/[id]/page.tsx")).default : ["muse", "settings", "automations", "opportunities"].includes(view) ? load(resolve(root, `app/(protected)/(admin)/${view}/page.tsx`)).default : view in documentViews ? load(resolve(root, `app/(protected)/(admin)/${documentViews[view]}/${view.endsWith("-detail") ? "[id]/" : ""}page.tsx`)).default : ["clients", "client-detail", "pipeline"].includes(view)
    ? load(resolve(root, { clients: "app/(protected)/(admin)/clients/page.tsx", "client-detail": "app/(protected)/(admin)/clients/[id]/page.tsx", pipeline: "app/(protected)/(admin)/projects/page.tsx" }[view])).default
    : view === "scanner"
    ? load(resolve(root, "app/(protected)/(admin)/leads/discover/page.tsx")).default
    : view.startsWith("lead")
    ? load(resolve(root, view === "leads" ? "app/(protected)/(admin)/leads/page.tsx" : "app/(protected)/(admin)/leads/[leadId]/page.tsx")).default
    : view === "project"
    ? load(resolve(root, role === "admin" ? "app/(protected)/(admin)/projects/[projectId]/page.tsx" : "app/(protected)/portal/projects/[projectId]/page.tsx")).default
    : role === "admin" ? load(resolve(root, "components/Dashboard.tsx")).Dashboard : load(resolve(root, "app/(protected)/portal/page.tsx")).default;
  let content;
  if (view === "controls") {
    const { MessageThread } = load(resolve(root, "components/projects/MessageThread.tsx"));
    const { FeedbackFrame } = load(resolve(root, "components/projects/FeedbackFrame.tsx"));
    const { FormFill } = load(resolve(root, "components/portal/FormFill.tsx"));
    const noop = async () => { throw new Error("Preview actions are disabled"); };
    content = renderToStaticMarkup(React.createElement("div", { className: "content-wrap studio-workspace" },
      React.createElement(MessageThread, { projectId: project.id, currentUserId: "synthetic-review-user", otherLabel: "Studio", sendAction: noop, messages: [
        { id: "self", sender_id: "synthetic-review-user", body: "The botanical direction feels right.", created_at: "2026-10-18T15:00:00Z" },
        { id: "other", sender_id: "other", body: "Thank you. We can review the next step together.", created_at: "2026-10-18T16:00:00Z" },
      ] }),
      React.createElement(FeedbackFrame, { pageLabel: "Homepage concept", pins: [
        { id: "one", x: 25, y: 35, comment: "Review this heading", resolved: false },
        { id: "two", x: 65, y: 55, comment: "Spacing confirmed", resolved: true },
      ], picked: null, onPick: noop, selectedPinId: "one", onSelectPin: noop }),
      React.createElement(FormFill, { submitAction: noop, submissions: [{ id: "synthetic-invoice", status: "sent", sourceUrl: null, template: { id: "synthetic-invoice-template", name: "Project invoice", category: "invoice", fields: [
        { id: "invoice-lines", label: "Project services", type: "line_items", required: true },
        { id: "signature", label: "Confirmation", type: "signature", required: true },
      ] } }] })));
  } else content = view === "navigation" ? "<h2>Navigation review</h2>" : renderToStaticMarkup(await Page({ params: Promise.resolve({ projectId: project.id, leadId: "synthetic-lead-0", id: "synthetic-client" }), searchParams: Promise.resolve({ status: scenario === "filtered" && view === "opportunities" ? "qualified" : scenario === "invalid-stage" ? "constructor" : undefined, section, workspace: view === "scanner" && ["best", "prospects", "insights"].includes(section) ? section : undefined, kind: ["preview", "long"].includes(scenario) && view === "muse" ? "follow_up" : undefined, target: view === "muse" ? scenario === "invalid-target" ? "lead:missing" : ["preview", "long"].includes(scenario) ? "lead:synthetic-muse-lead" : undefined : undefined, state: scenario === "archived" ? "archived" : undefined, category: scenario === "filtered" ? "contract" : undefined, client: scenario === "context" ? "synthetic-client" : undefined, error: scenario === "form-error" ? "Check the submitted fields and try again." : undefined }) }));
  const user = { name: "Synthetic Review Owner", email: "visual-review@example.invalid" };
  const html = renderToStaticMarkup(React.createElement(AppShell, { role, user }, React.createElement("div", { "data-preview-content": true, dangerouslySetInnerHTML: { __html: content } })));
  const embeddedHTML = html.replaceAll('src="/brand/nhs-original-logo.webp"', 'src="data:image/webp;base64,' + readFileSync(resolve(root, "public/brand/nhs-original-logo.webp")).toString("base64") + '"');
  return { html: embeddedHTML, content, role, user, path };
}
