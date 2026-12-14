// ─────────────────────────────────────────────────────────────────────────────
// check-build.mjs — deterministic, offline assertions over the BUILT site.
//
// These run inside the deploy path on purpose. The site rebuilds itself from
// repositories it does not own, on triggers no human watches (repository_dispatch,
// nightly cron), so the checks that must never be skipped are the ones that need
// no network: anchors resolving, map hotspots covering every section, the home
// page's proof sample present, no private repo leaking, noindex still on.
//
// External link checking is deliberately NOT here — a rate-limited third party
// must never block a content deploy. That lives in the separate check workflow.
//
//   node scripts/check-build.mjs
// ─────────────────────────────────────────────────────────────────────────────
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { roadmaps } from '../roadmaps.config.mjs';
import { inspectRenderedPage, inspectStylesheet, FONT_SIZE_FLOOR_REM } from './a11y-guard.mjs';
import { inspectFlagships } from './star-guard.mjs';
import { inspectPalette, inspectFonts, OG_MIRRORED } from './palette-guard.mjs';
import { inspectMapType, readingColumnPx, EXEMPT } from './map-type-guard.mjs';
import { inspectBecomeCards, inspectBecomeReach } from './become-guard.mjs';
import { inspectHub } from './hub-guard.mjs';
import { inspectDoubleEscape } from './escape-guard.mjs';
import hubs from '../src/_data/hubs.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = join(root, '_site');

let failures = 0;
const pass = (m, d = '') => console.log(`  ✓ ${m}${d ? ` — ${d}` : ''}`);
const fail = (m, d) => {
  console.error(`  ✗ ${m} — ${d}`);
  console.error(`::error::${m}: ${d}`);
  failures++;
};

if (!existsSync(site)) {
  console.error('check-build: _site does not exist — run the build first.');
  process.exit(1);
}

function htmlFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...htmlFiles(p));
    else if (name.endsWith('.html')) out.push(p);
  }
  return out;
}

const pages = htmlFiles(site);
console.log(`\nchecking ${pages.length} page(s) in _site\n`);

// A retired address: a page whose only job is to forward (src/_includes/redirect.njk).
const isRedirectStub = (html) => /<meta http-equiv="refresh"/.test(html);

// ── 1. In-page anchors resolve ───────────────────────────────────────────────
// lychee and friends do not verify fragments, and this project has already been
// bitten by anchor drift, so it is checked explicitly.
console.log('ANCHORS — every #fragment must resolve to an id on the same page');
for (const file of pages) {
  const html = readFileSync(file, 'utf8');
  const rel = relative(site, file).replace(/\\/g, '/');
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const dead = [
    ...new Set(
      [...html.matchAll(/href="#([^"]+)"/g)]
        .map((m) => decodeURIComponent(m[1]))
        .filter((frag) => frag && !ids.has(frag))
    )
  ];
  if (dead.length) fail(`${rel}: dead in-page anchors`, dead.slice(0, 5).join(', ') + (dead.length > 5 ? ` … +${dead.length - 5}` : ''));
  else pass(`${rel}`, `${ids.size} ids, all fragments resolve`);
}

// ── 1b. Duplicate ids ────────────────────────────────────────────────────────
// A full HTML validator was considered and declined: it would mostly flag raw
// HTML inherited from roadmap READMEs, which this repo is forbidden to edit.
// Duplicate ids are the one validity class that actually breaks this site —
// anchors, the outline and the map all address elements by id.
console.log('\nDUPLICATE IDS — anchors, outline and map all address elements by id');
for (const file of pages) {
  const html = readFileSync(file, 'utf8');
  const rel = relative(site, file).replace(/\\/g, '/');
  const seen = new Map();
  for (const [, id] of html.matchAll(/\bid="([^"]+)"/g)) seen.set(id, (seen.get(id) || 0) + 1);
  const dupes = [...seen].filter(([, n]) => n > 1).map(([id, n]) => `${id} ×${n}`);
  if (dupes.length) fail(`${rel}: duplicate ids`, dupes.slice(0, 5).join(', '));
  else pass(`${rel}`, 'no duplicate ids');
}

// ── 2. Internal links point at something that exists ─────────────────────────
console.log('\nINTERNAL LINKS — every site-relative href/src must exist in _site');
for (const file of pages) {
  const html = readFileSync(file, 'utf8');
  const rel = relative(site, file).replace(/\\/g, '/');
  const targets = [
    ...new Set(
      [...html.matchAll(/(?:href|src)="(\/[^"#?]*)/g)]
        .map((m) => m[1])
        .filter((u) => !u.startsWith('//'))
    )
  ];
  const missing = targets.filter((t) => {
    const p = join(site, t.endsWith('/') ? join(t, 'index.html') : t);
    return !existsSync(p);
  });
  if (missing.length) fail(`${rel}: internal links to nothing`, missing.join(', '));
  else pass(`${rel}`, `${targets.length} internal targets exist`);
}

// ── 3. Map hotspot coverage ──────────────────────────────────────────────────
// The SVG is produced by a renderer outside this repo; a cosmetic change there
// used to be able to drop every hotspot with a green build.
console.log('\nMAP HOTSPOTS — every §-section must have a clickable box');
for (const r of roadmaps.filter((x) => x.status === 'live')) {
  const file = join(site, r.slug, 'index.html');
  if (!existsSync(file)) {
    fail(`${r.slug}: page missing`, file);
    continue;
  }
  const html = readFileSync(file, 'utf8');
  const m = html.match(/data-hotspots="(\d+)" data-sections="(\d+)"/);
  if (!m) fail(`${r.slug}: no map figure`, 'expected an inlined .ps-map with coverage data');
  else if (m[1] !== m[2]) fail(`${r.slug}: incomplete map coverage`, `${m[1]} hotspots for ${m[2]} sections — the upstream SVG shape likely changed`);
  else pass(`${r.slug}`, `${m[1]}/${m[2]} sections clickable`);
}

// ── 3d. Print covers the map tokens ──────────────────────────────────────────
// A second-generation map paints itself entirely from --map-* custom
// properties, which means a printed page follows whatever those resolve to.
// Miss one in the print block and the map prints its dark-theme value: a black
// rectangle on white paper, worse than the force-light panel it replaced.
//
// This failure is invisible in the browser and invisible in light theme — it
// only appears when someone in dark theme hits print. It already happened once
// here: the edit that was meant to add these tokens did not match, nothing
// complained, and the maps printed black. So the rule is checked rather than
// remembered: every --map-* token the light theme defines must be redefined
// inside @media print.
console.log('\nPRINT TOKENS — a map paints from tokens, so print must define them all');
{
  const css = readFileSync(join(site, 'assets', 'styles.css'), 'utf8');
  const printAt = css.indexOf('@media print');
  const declared = [...new Set([...css.slice(0, printAt > 0 ? printAt : css.length)
    .matchAll(/(--map-[a-z-]+)\s*:/g)].map((m) => m[1]))];
  const printBlock = printAt > 0 ? css.slice(printAt) : '';
  const missing = declared.filter((t) => !new RegExp(`${t}\\s*:`).test(printBlock));

  if (printAt < 0) fail('no print block', 'the stylesheet has no @media print at all');
  else if (!declared.length) fail('no map tokens found', 'expected --map-* custom properties before the print block');
  else if (missing.length) fail('print does not repaint the map', `${missing.join(', ')} keep their screen value on paper`);
  else pass('print repaints every map token', `${declared.length} token(s): ${declared.join(', ')}`);
}

// ── 3c. Dead map copies ──────────────────────────────────────────────────────
// The build consumes roadmap.svg by inlining it and stripping the README's own
// <img>, so the copied file at /<slug>/assets/roadmap.svg is referenced by
// nothing. It is excluded from the passthrough for that reason — 15,567 bytes
// today, about double once the maps are redrawn.
//
// "Referenced by nothing" is a property of the current content, not a law, and
// an upstream README could link the file directly tomorrow. So it is re-proved
// on every build rather than checked once: if any rendered page references the
// path, the build fails here and says why, instead of shipping a 404 that only
// a reader would find. The reverse is asserted too — the file must not be back
// in the output, or the weight returns silently.
console.log('\nDEAD MAP COPIES — the inlined map must not also ship as a file');
{
  const referenced = [];
  for (const file of pages) {
    const html = readFileSync(file, 'utf8');
    const rel = relative(site, file).replace(/\\/g, '/');
    const hits = [...html.matchAll(/["'(]([^"'()\s]*\/assets\/roadmap\.svg)["')]/g)].map((m) => m[1]);
    if (hits.length) referenced.push(`${rel} → ${[...new Set(hits)].join(', ')}`);
  }
  const shipped = roadmaps
    .filter((x) => x.status === 'live')
    .filter((r) => existsSync(join(site, r.slug, 'assets', 'roadmap.svg')))
    .map((r) => `${r.slug}/assets/roadmap.svg`);

  if (referenced.length) {
    fail('a page references the map file', `${referenced.join(' · ')} — it is no longer deployed, so this link is a 404`);
  } else if (shipped.length) {
    fail('the map is deployed as a file again', `${shipped.join(', ')} — nothing links it, so this is dead weight`);
  } else {
    pass('map ships inline only', `${roadmaps.filter((x) => x.status === 'live').length} roadmap(s), no unreferenced copy`);
  }
}

// ── 3b. Map generation ───────────────────────────────────────────────────────
// The series migrates its maps one repository at a time, and each one triggers
// an autonomous rebuild the moment it is pushed. So a mixed state — one new map,
// two old — is a normal operating condition, not a deployment window, and it has
// to be provably valid rather than assumed to be.
//
// The panel breaks both ways: a fixed-colour map on a themed panel is light
// artwork on a dark page, and a themed map on the force-light panel is a dark
// map on a white one. What is asserted here is that each figure declares which
// it is, and that the declaration matches the file it was made from.
console.log('\nMAP GENERATION — each map declares how it paints, and the page agrees');
for (const r of roadmaps.filter((x) => x.status === 'live')) {
  const file = join(site, r.slug, 'index.html');
  const svgFile = join(root, '.content', r.slug, 'assets', 'roadmap.svg');
  if (!existsSync(file) || !existsSync(svgFile)) {
    fail(`${r.slug}: cannot check map generation`, 'page or map SVG missing');
    continue;
  }
  const html = readFileSync(file, 'utf8');
  const svg = readFileSync(svgFile, 'utf8');

  const declared = (html.match(/data-map-theme="([a-z]+)"/) || [])[1];
  const actual = /var\(--map-/.test(svg) ? 'tokens' : 'fixed';

  if (!declared) {
    fail(`${r.slug}: map declares no generation`, 'the figure carries no data-map-theme');
  } else if (declared !== actual) {
    fail(`${r.slug}: map generation disagrees with the file`, `page says "${declared}", the SVG is "${actual}"`);
  } else if (declared !== 'tokens') {
    // The migration is finished and the force-light panel that carried the
    // first-generation maps is deleted. A map that goes back to fixed colours
    // would now render as light artwork on a dark page, so it stops the build
    // rather than shipping. Reinstating support means reinstating the panel,
    // deliberately, not by accident.
    fail(`${r.slug}: first-generation map`, 'its colours are hardcoded, and the force-light panel that made those readable no longer exists — regenerate it with scripts/render_map.py');
  } else if (/(?:fill|stroke)="#(?:f|e|d)[0-9a-f]{5}"/i.test(svg)) {
    // A themed map that still carries pale literals would stay light in dark
    // theme while claiming to follow the page — the failure that looks fine in
    // the theme you happen to be developing in.
    fail(`${r.slug}: themed map still has fixed light colours`, 'a var(--map-*) map must not paint anything with a pale literal');
  } else {
    pass(`${r.slug}`, `map generation "${declared}", panel matches`);
  }
}

// ── 3a. Flagship display ─────────────────────────────────────────────────────
// The rule itself lives in scripts/star-guard.mjs, so check-guards.mjs can
// poison it directly. See that file for what it asserts and why.
console.log('\nSTAR DISPLAY — the stamp replaces the emoji, and loses nothing');
for (const r of roadmaps.filter((x) => x.status === 'live')) {
  const file = join(site, r.slug, 'index.html');
  const readme = join(root, '.content', r.slug, 'README.md');
  if (!existsSync(file) || !existsSync(readme)) {
    fail(`${r.slug}: cannot check flagships`, 'page or source README missing');
    continue;
  }
  const { starred, problems } = inspectFlagships(readFileSync(file, 'utf8'), readFileSync(readme, 'utf8'));

  if (problems.length) fail(`${r.slug}: ${problems[0].title}`, problems[0].detail);
  else pass(`${r.slug}`, `${starred} flagship(s), emoji stripped, all stamped`);
}

// ── 4. The home page states the manifesto and opens only real doors ──────────
// MANIFESTO wave: the home no longer carries a milestone sample — the format
// demo lives on the roadmap pages. What the home promises instead is checked
// here: the claim (H1 naming Hello World), the two-paragraph manifesto, and six
// doors of which EXACTLY the live ones are links. A PLANNED or IDEA card that
// becomes an <a> is a page the site does not have — the same honesty rule that
// keeps in-review roadmaps unlinked.
// BECOME wave (2026-10-06): the six doors stay, two of them change meaning —
// "What do you want to become?" opens /become/ (the old /roadmaps/), and "What
// do you want to learn?" stays shut until /learn/ has its first course. The
// Russian mirror was withdrawn, so there is one home to check.
console.log('\nMANIFESTO — the landing page states the claim and opens only real doors');
for (const homeRel of ['index.html']) {
  const homePath = join(site, homeRel);
  if (!existsSync(homePath)) { fail(`${homeRel} missing`, 'cannot check the manifesto'); continue; }
  const html = readFileSync(homePath, 'utf8');
  const problems = [];
  if (!/<h1 class="hero__title">[\s\S]*?Hello World[\s\S]*?<\/h1>/.test(html)) problems.push('H1 does not name Hello World');
  const manifests = (html.match(/class="manifest"/g) || []).length;
  // Three paragraphs since 2026-10-05: grief -> answer -> the hard question
  // (resilience: are you an engineer, or the AI's operator).
  if (manifests !== 3) problems.push(`manifesto has ${manifests} paragraphs, expected 3`);
  const grid = html.match(/<div class="card-grid">([\s\S]*?)<\/div>\s*<\/section>/);
  const gridHtml = grid ? grid[1] : '';
  const linkCards = (gridHtml.match(/<a class="card"/g) || []).length;
  const staticCards = (gridHtml.match(/<div class="card">/g) || []).length;
  if (linkCards !== 2) problems.push(`${linkCards} linked cards, expected exactly 2 (become, projects)`);
  if (staticCards !== 4) problems.push(`${staticCards} unlinked cards, expected exactly 4 (learn, foundations, challenges, museum)`);
  if (/<a class="card"[^>]*href="\/learn\/"/.test(gridHtml)) problems.push('the learn door is a link — /learn/ opens with its first course, not before');
  const sectionPaths = ['/become/', '/projects/'];
  for (const p of sectionPaths) {
    if (!gridHtml.includes(`href="${p}"`)) problems.push(`no card links to ${p}`);
    const target = join(site, p.replace(/^\//, ''), 'index.html');
    if (!existsSync(target)) problems.push(`${p} card points at a page the build did not produce`);
  }
  if (problems.length) fail(`${homeRel}: ${problems[0]}`, problems.slice(1).join('; ') || 'see title');
  else pass(homeRel, `manifesto + 6 doors, ${linkCards} open / ${staticCards} honestly shut`);
}

// ── 4′. The /become/ tree opens only real doors ──────────────────────────────
// AREAS wave (2026-10-23): /become/ is three floors of the same card — areas,
// directions, professions. The honesty rule of the home doors, one floor down:
// a card is a link only when a page exists behind it (a shelf with no map says
// "no map yet" and is not a link), and a page exists only when the floor above
// links to it (an unreachable direction page is a page the site should not
// have built). The rule lives in scripts/become-guard.mjs so check-guards can
// prove it fires.
console.log('\nBECOME TREE — a card is a link only when a page is behind it, and every page is reachable');
{
  const tree = {};
  for (const file of pages) {
    const rel = relative(site, file).replace(/\\/g, '/');
    if (rel === 'become/index.html' || /^become\/[a-z0-9-]+\/(?:[a-z0-9-]+\/)?index\.html$/.test(rel)) {
      const html = readFileSync(file, 'utf8');
      // A retired address under /become/ is a stub that forwards (REDIRECTS
      // below proves it); it is not a floor of the tree.
      if (!isRedirectStub(html)) tree[rel] = html;
    }
  }
  for (const rel of Object.keys(tree).sort()) {
    const { linked, statics, problems } = inspectBecomeCards(tree[rel]);
    if (problems.length) fail(`${rel}: ${problems[0]}`, problems.slice(1).join('; ') || 'see title');
    else pass(rel, `${linked} linked card(s), ${statics} honestly shut`);
  }
  const reach = inspectBecomeReach(tree);
  if (reach.problems.length) fail(`become tree: ${reach.problems[0]}`, reach.problems.slice(1).join('; ') || 'see title');
  else pass('become tree', `${Object.keys(tree).length - 1} floor page(s) below /become/, every one reachable and non-empty`);
}

// ── 4′′. Profession hubs: a preview stays a preview ──────────────────────────
// The fourth floor (2026-12-14): a profession's hub page. While in preview it is
// built for the owner to look at, and nothing may link to it, it carries noindex,
// the sitemap leaves it out; once open, its direction page must link to it. The
// rule lives in scripts/hub-guard.mjs so check-guards can prove it fires.
console.log('\nHUBS — a preview is unlisted and unlinked; an open hub is reachable');
{
  const all = {};
  for (const file of pages) all[relative(site, file).replace(/\\/g, '/')] = readFileSync(file, 'utf8');
  const xml = existsSync(join(site, 'sitemap.xml')) ? readFileSync(join(site, 'sitemap.xml'), 'utf8') : '';
  for (const hub of hubs) {
    const { problems } = inspectHub(hub, all, xml);
    if (problems.length) fail(`${hub.path}: ${problems[0]}`, problems.slice(1).join('; ') || 'see title');
    else pass(hub.path, hub.preview ? 'preview: noindex, unlinked, not in the sitemap' : 'open: linked from its direction page');
  }
}

// ── 4″. Text is escaped exactly once ─────────────────────────────────────────
// A computed front-matter string (the area and direction page titles) is
// rendered with autoescape on and then escaped again by the layout; "&" came
// out as "&amp;amp;" in the <title> for nine days. The rule lives in
// scripts/escape-guard.mjs so check-guards can prove it fires.
console.log('\nESCAPING — no page may carry a double-escaped entity');
{
  let clean = 0;
  for (const file of pages) {
    const rel = relative(site, file).replace(/\\/g, '/');
    const { problems } = inspectDoubleEscape(readFileSync(file, 'utf8'));
    if (problems.length) fail(`${rel}: ${problems[0]}`, 'see title');
    else clean++;
  }
  if (clean === pages.length) pass(`${clean} page(s)`, 'every entity escaped once');
}

// ── 4a. Structured data ──────────────────────────────────────────────────────
// Built as data and serialized with escaping, so the failure mode to guard is a
// template regression producing invalid JSON or leaking markup that ends the
// <script> early.
console.log('\nJSON-LD — valid, correctly branched, and unable to close its own script tag');
for (const file of pages) {
  const html = readFileSync(file, 'utf8');
  const rel = relative(site, file).replace(/\\/g, '/');
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);

  if (rel === '404.html') {
    if (blocks.length) fail('404.html carries structured data', 'the error page must not describe itself as a thing');
    else pass('404.html', 'no structured data, as intended');
    continue;
  }
  // A retired address is not a page either: it forwards (see REDIRECTS below).
  if (isRedirectStub(html)) {
    if (blocks.length) fail(`${rel}: a redirect stub carries structured data`, 'a stub must not describe itself as a thing');
    else pass(`${rel}`, 'redirect stub, no structured data, as intended');
    continue;
  }
  if (!blocks.length) {
    fail(`${rel}: no structured data`, 'expected a JSON-LD block');
    continue;
  }
  let parsed;
  try {
    parsed = JSON.parse(blocks[0]);
  } catch (e) {
    fail(`${rel}: JSON-LD does not parse`, e.message);
    continue;
  }
  if (/<\/script/i.test(blocks[0])) {
    fail(`${rel}: JSON-LD contains a raw </script`, 'the block can be terminated early by content');
    continue;
  }
  const types = (parsed['@graph'] || [parsed]).map((n) => n['@type']);
  // Three page kinds, three shapes: a home (either locale) is the site itself;
  // a section page is a collection with a breadcrumb; a roadmap page is a
  // learning resource with a breadcrumb.
  const isHome = rel === 'index.html';
  // Section pages: /become/ and its area, direction and hub floors, and /projects/.
  const isSection = /^(become|projects)\/index\.html$/.test(rel) || /^become\/[a-z0-9-]+\/(?:[a-z0-9-]+\/){0,2}index\.html$/.test(rel);
  const wanted = isHome ? ['Organization', 'WebSite']
    : isSection ? ['BreadcrumbList', 'CollectionPage']
    : ['BreadcrumbList', 'LearningResource'];
  const missing = wanted.filter((t) => !types.includes(t));
  if (missing.length) fail(`${rel}: structured data missing types`, missing.join(', '));
  else pass(`${rel}`, types.join(' + '));
}

// ── 4b. XML outputs are well-formed ──────────────────────────────────────────
// A stray newline ahead of the prolog is enough to make a sitemap unparseable,
// and templating whitespace makes that a one-character mistake away at all times.
console.log('\nXML — sitemap must be well-formed (prolog first, tags balanced)');
{
  const xmlPath = join(site, 'sitemap.xml');
  if (!existsSync(xmlPath)) fail('sitemap.xml missing', site);
  else {
    const xml = readFileSync(xmlPath, 'utf8');
    if (!xml.startsWith('<?xml')) {
      fail('sitemap.xml: content before the XML prolog', JSON.stringify(xml.slice(0, 20)));
    } else {
      const opens = (xml.match(/<(?!\?|!)([a-z][\w:-]*)[^>]*(?<!\/)>/gi) || []).length;
      const closes = (xml.match(/<\/[a-z][\w:-]*>/gi) || []).length;
      if (opens !== closes) fail('sitemap.xml: unbalanced tags', `${opens} open vs ${closes} close`);
      else pass('sitemap.xml well-formed', `${(xml.match(/<loc>/g) || []).length} urls, ${(xml.match(/<lastmod>/g) || []).length} with lastmod`);
    }
  }
}

// ── 4b'. Retired addresses forward to real pages ─────────────────────────────
// The become wave retired /roadmaps/ (now /become/) and the Russian mirror.
// Their URLs live on in search indexes and old posts, so each keeps a stub that
// forwards. A stub is only honest if it lands somewhere: the target must be a
// page this build produced, and the stub must say noindex and point its
// canonical at the target, or the old URL keeps competing with the new one.
const RETIRED = {
  'roadmaps/index.html': '/become/',
  'ru/index.html': '/',
  'ru/roadmaps/index.html': '/become/',
  'ru/projects/index.html': '/projects/',
  // 2026-11-02: Security and Data & AI left Software engineering for areas of
  // their own; the direction addresses were live for nine days.
  'become/software-engineering/security/index.html': '/become/cybersecurity/',
  'become/software-engineering/data-ai/index.html': '/become/ai/'
};
console.log('\nREDIRECTS — every retired address forwards to a page the build produced');
for (const [rel, to] of Object.entries(RETIRED)) {
  const file = join(site, rel);
  if (!existsSync(file)) {
    fail(`${rel} missing`, `the retired address would 404 instead of forwarding to ${to}`);
    continue;
  }
  const html = readFileSync(file, 'utf8');
  const refresh = html.match(/<meta http-equiv="refresh" content="0; url=([^"]+)">/);
  const canon = html.match(/<link rel="canonical" href="([^"]+)">/);
  const problems = [];
  if (!refresh) problems.push('no meta refresh');
  else if (refresh[1] !== to) problems.push(`refreshes to ${refresh[1]}, expected ${to}`);
  if (!/<meta name="robots" content="noindex/.test(html)) problems.push('no noindex — the stub would compete with its target');
  if (!canon || !canon[1].endsWith(to)) problems.push(`canonical ${canon ? canon[1] : 'missing'}, expected …${to}`);
  if (!html.includes(`href="${to}"`)) problems.push('no plain link for a browser that refuses to refresh');
  const target = join(site, to.replace(/^\//, ''), 'index.html');
  if (!existsSync(target)) problems.push(`target ${to} was not produced by the build`);
  else if (isRedirectStub(readFileSync(target, 'utf8'))) problems.push(`target ${to} is itself a stub — a chain, not a page`);
  if (problems.length) fail(`${rel}: ${problems[0]}`, problems.slice(1).join('; ') || 'see title');
  else pass(rel, `forwards to ${to}`);
}
// And nothing else is a stub: a page that quietly became one is a page lost.
for (const file of pages) {
  const rel = relative(site, file).replace(/\\/g, '/');
  if (!(rel in RETIRED) && isRedirectStub(readFileSync(file, 'utf8'))) fail(`${rel}: an unexpected redirect stub`, 'only retired addresses may forward');
}

// ── 4c. Accessibility invariants ─────────────────────────────────────────────
// These live in the delivered HTML because that is where they broke: the heading
// anchors are produced by a plugin whose fix option differs by version, and the
// map hotspots are generated from an SVG this repo does not own.
console.log('\nACCESSIBILITY — no silent tab stops, named landmarks, reachable scroll regions');
{
  // The stylesheet is part of the contract here: the section outline ships
  // collapsed and is re-opened on desktop by CSS alone.
  const cssPath = join(site, 'assets', 'styles.css');
  const css = existsSync(cssPath) ? readFileSync(cssPath, 'utf8') : '';
  if (!css) fail('assets/styles.css missing from _site', 'cannot verify the outline mechanism');
  for (const file of pages) {
    const html = readFileSync(file, 'utf8');
    const rel = relative(site, file).replace(/\\/g, '/');
    const { problems } = inspectRenderedPage(html, { css });
    if (problems.length) for (const p of problems) fail(`${rel}`, p);
    else pass(`${rel}`, 'clean');
  }
}

// ── 4d. No service label falls back below the readable floor ────────────────
// Asserted once over the stylesheet rather than once per page: it is one file,
// and five identical failures would say the same thing five times.
console.log(`\nTYPE FLOOR — no rule may set a label under ${(FONT_SIZE_FLOOR_REM * 16).toFixed(2)}px`);
{
  const cssPath = join(site, 'assets', 'styles.css');
  const css = existsSync(cssPath) ? readFileSync(cssPath, 'utf8') : '';
  if (!css) {
    fail('assets/styles.css missing from _site', 'cannot check label sizes');
  } else {
    const { problems } = inspectStylesheet(css);
    if (problems.length) for (const p of problems) fail('styles.css', p);
    else pass('styles.css', `every font-size rule is at or above ${FONT_SIZE_FLOOR_REM}rem (em/% and @media print excluded by design)`);

    // The same floor, applied to the maps — the one place on this site where it
    // never reached, because the labels are attributes on a file produced in
    // another repository. See scripts/map-type-guard.mjs for why the requirement
    // is per-map and why some marks are exempt by declaration.
    const columnPx = readingColumnPx(css);
    if (!columnPx) fail('styles.css', 'cannot read --measure — the map floor has nothing to measure against');
    else {
      for (const r of roadmaps.filter((x) => x.status === 'live')) {
        const page = join(site, r.slug, 'index.html');
        if (!existsSync(page)) continue;
        const html = readFileSync(page, 'utf8');
        const m = html.match(/<svg[^>]*class="ps-map__svg"[\s\S]*?<\/svg>/);
        if (!m) { fail(`${r.slug}: no inlined map`, 'cannot check its label sizes'); continue; }
        const res = inspectMapType(m[0], { columnPx, floorPx: FONT_SIZE_FLOOR_REM * 16 });
        if (res.problems.length) {
          for (const p of [...new Set(res.problems)]) fail(`${r.slug} map`, p);
        } else {
          const ex = res.labels.filter((l) => l.exempt).length;
          pass(`${r.slug} map`, `${res.vbWidth} units shown at ${columnPx}px (scale ${res.scale.toFixed(3)}) — `
            + `every label is at or above ${res.required.toFixed(2)} units, ${ex} declared exempt`);
        }
      }
    }
  }
}

// ── 4e. The palette has exactly one home ────────────────────────────────────
// See scripts/palette-guard.mjs for what this is protecting and why the two
// mirrored files cannot go through var(). Asserted once over the stylesheet
// rather than once per page: it is one file.
console.log('\nPALETTE — one source of colour, and the two files that must mirror it');
{
  const cssPath = join(site, 'assets', 'styles.css');
  const favPath = join(site, 'assets', 'favicon.svg');
  const ogPath = join(root, 'scripts', 'make-og.mjs');
  const css = existsSync(cssPath) ? readFileSync(cssPath, 'utf8') : '';
  if (!css) fail('assets/styles.css missing from _site', 'cannot check the palette');
  else if (!existsSync(favPath)) fail('assets/favicon.svg missing from _site', 'cannot check the mark');
  else if (!existsSync(ogPath)) fail('scripts/make-og.mjs missing', 'cannot check the OG palette');
  else {
    const { problems, tokens } = inspectPalette({
      css,
      favicon: readFileSync(favPath, 'utf8'),
      ogSource: readFileSync(ogPath, 'utf8')
    });
    if (problems.length) for (const p of problems) fail('palette', p);
    else {
      pass('styles.css', 'every colour literal is a --token declaration (print block and comments excluded by design)');
      pass('favicon.svg', `mirrors --accent ${tokens.accent} / --on-accent ${tokens.onAccent}`);
      pass('make-og.mjs', `its ${OG_MIRRORED.length} literals equal the dark-theme tokens they copy`);
    }

    // Fonts: declared and shipped must be the same set, in both directions.
    const fontDir = join(site, 'assets', 'fonts');
    const bundled = existsSync(fontDir) ? readdirSync(fontDir) : [];
    const f = inspectFonts({ css, bundled });
    if (f.problems.length) for (const p of f.problems) fail('fonts', p);
    else pass('fonts', `${f.present.length} faces shipped, ${f.declared.length} declared, sets identical — ${f.present.join(', ')}`);
  }
}

// ── 5. Private repositories must not leak ────────────────────────────────────
console.log('\nPRIVATE REPOS — content under practitioner review must not be linked');
{
  const priv = roadmaps.filter((r) => r.status === 'review').map((r) => `${r.slug}-roadmap`);
  const extra = ['robotics-software-engineer-roadmap', 'pcb-design-roadmap'];
  const needles = [...new Set([...priv, ...extra])];
  let leaked = false;
  for (const file of [...pages, join(site, 'sitemap.xml')].filter(existsSync)) {
    const html = readFileSync(file, 'utf8');
    for (const n of needles) {
      if (html.includes(n)) {
        fail(`${relative(site, file)} mentions a private repo`, n);
        leaked = true;
      }
    }
  }
  if (!leaked) pass('no private repo appears in any page or the sitemap', needles.join(', '));
}

// ── 6. noindex posture ───────────────────────────────────────────────────────
// This wave does not launch. If a change ever drops the tag by accident, the
// build says so rather than quietly publishing the site to search engines.
console.log('\nNOINDEX — this wave does not launch the site');
{
  const expected = process.env.SITE_NOINDEX !== 'false';
  for (const file of pages) {
    const html = readFileSync(file, 'utf8');
    const rel = relative(site, file).replace(/\\/g, '/');
    const has = /<meta name="robots" content="noindex/.test(html);
    if (expected && !has) fail(`${rel}: noindex missing`, 'SITE_NOINDEX is on but the page does not carry the tag');
    else if (expected) pass(`${rel}`, 'noindex present');
  }
  if (!expected) pass('SITE_NOINDEX=false — launch build, noindex intentionally absent');
}

console.log('');
if (failures) {
  console.error(`check-build: ${failures} check(s) failed.`);
  process.exit(1);
}
console.log('check-build: site is structurally sound.');
