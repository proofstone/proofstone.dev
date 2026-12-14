// hub-guard.mjs — the fourth floor of /become/: a profession's hub page, as a
// module so check-guards.mjs can feed it poisoned pages.
//
// While a hub is in PREVIEW it is built so the owner can look at it on the live
// site, but it is not a page of the site yet: nothing may link to it, it must
// carry noindex, and the sitemap must not list it. A preview that leaks into a
// link is an unfinished page presented as a finished one — the thing honest
// navigation exists to stop. Once the preview ends, the rule of every floor
// applies: its direction page must link to it. Either way its own cards follow
// the become rule — a link only when there is a page behind it.
import { inspectBecomeCards } from './become-guard.mjs';

const NOINDEX = /<meta name="robots" content="noindex/;

// hub: { path: "/become/<area>/<dir>/<slug>/", preview }. pages: every built
// page as { "site/relative/index.html": html }. sitemap: the sitemap.xml text.
export function inspectHub(hub, pages, sitemap) {
  const problems = [];
  const rel = `${hub.path.replace(/^\//, '')}index.html`;
  const html = pages[rel];
  if (html === undefined) return { problems: [`${hub.path} was not built`] };
  for (const p of inspectBecomeCards(html).problems) problems.push(`${hub.path}: ${p}`);
  const linkers = Object.keys(pages).filter((r) => r !== rel && pages[r].includes(`href="${hub.path}"`));
  if (hub.preview) {
    if (!NOINDEX.test(html)) problems.push(`${hub.path} is a preview but carries no noindex`);
    if (linkers.length) problems.push(`${hub.path} is a preview but ${linkers[0]} links to it`);
    if (sitemap.includes(`${hub.path}</loc>`)) problems.push(`${hub.path} is a preview but the sitemap lists it`);
  } else {
    const parentRel = `${hub.path.replace(/^\//, '').replace(/[^/]+\/$/, '')}index.html`;
    const parent = pages[parentRel];
    if (parent === undefined || !parent.includes(`href="${hub.path}"`)) problems.push(`${hub.path} is open but its direction page does not link to it`);
  }
  return { problems, linkers: linkers.length };
}
