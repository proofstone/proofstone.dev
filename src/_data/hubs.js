// Profession hubs: the fourth floor of /become/ (owner's decision 2026-12-14).
// A profession with a hub opens a page of its own: cards in three groups —
// the path, the courses, the projects and the tools around one profession. It
// is the same card as every floor above, under the same rule: a card is a link
// only when there is a page behind it, so a card without content is planned.
//
// `preview: true` — the page is built so the owner can look at it on the live
// site, but it is not a page of the site yet: nothing links to it, it carries
// noindex, and it stays out of the sitemap (scripts/hub-guard.mjs holds all
// three). The roadmap card going live ends the preview — proofstone.dev#8.
//
// A hub names its profession by slug; the title, the line and the shelf come
// from src/_data/professions.js and src/_data/areas.js, never typed twice. A
// hub whose profession or shelf does not exist FAILS THE BUILD.
import areas from './areas.js';
import professions from './professions.js';

const HUBS = [
  {
    profession: 'frontend-developer',
    // Opened 2026-12-14 (owner's call): the Frontend card links here while the
    // map is still being written; the card says "in progress", not "live".
    preview: false,
    lead: 'Everything you need to become a frontend developer in 2026–27, side by side with AI: the path, the courses, the projects and the tools. Start with the roadmap.',
    groups: [
      {
        label: 'walk the path',
        cards: [
          { title: 'Roadmap', desc: "Everything a frontend developer needs, in order. Every step ends in a check: you're done when it passes.", entry: true },
          { title: 'Courses', desc: 'Learn it here, lesson by lesson, with tasks your browser checks.', coursePath: true },
          { title: 'Projects', desc: 'Build them, ship them, show them. Each project says up front when it is done.', inside: ['a profile page', 'a landing page', 'a to-do app', 'a React app'] },
          { title: 'AI side by side', desc: 'Work with AI tools without losing the craft: check what they write, and know how to work without them.', inside: ['AI in the editor', 'reviewing AI code', 'a day without AI'] }
        ]
      },
      {
        label: 'keep at hand',
        cards: [
          { title: 'Docs', desc: 'Where the answers are: the documentation frontend developers open every day.', inside: ['MDN', 'web.dev', 'the specs'] },
          { title: 'Tools', desc: "What you work in: the editor, the browser's own tools, version control.", inside: ['editor', 'browser DevTools', 'Git', 'Node.js'] },
          { title: 'Libraries', desc: "The code other people wrote so you don't have to, and how to choose it.", inside: ['React', 'styling', 'testing', 'forms'] },
          { title: 'Communities', desc: 'Where to ask, where to read, where to meet people who do the same work.', inside: ['forums', 'chats', 'meetups'] },
          { title: 'Useful links', desc: 'The best articles, videos and places to practise, picked by hand.', inside: ['articles', 'videos', 'practice'] }
        ]
      },
      {
        // 'Programs & events' added 2026-12-15 (owner's call): mentorships and
        // hackathons were the two kinds of help the hub did not name.
        label: 'grow and get hired',
        cards: [
          { title: 'Programs & events', desc: 'Grow past the courses: mentorship programs, hackathons, internships and conferences. Every entry says when the next round opens.', inside: ['mentorship programs', 'hackathons', 'internships', 'conferences'] },
          { title: 'First job', desc: 'From a portfolio to the first offer: what juniors are asked, and how to show what you can do.', inside: ['portfolio', 'GitHub profile', 'CV', 'interview questions'] }
        ]
      }
    ]
  }
];

const pad = (n) => String(n).padStart(2, '0');

export default HUBS.map((h) => {
  const p = professions.find((x) => x.slug === h.profession);
  if (!p) throw new Error(`[hubs] "${h.profession}" is not a profession in src/_data/professions.js`);
  const area = areas.find((a) => a.slug === p.area);
  const dir = area && (area.directions || []).find((d) => d.slug === p.direction);
  if (!area || !dir) throw new Error(`[hubs] ${h.profession}: its shelf ${p.area}/${p.direction} is not declared in src/_data/areas.js`);
  let n = 0;
  const groups = h.groups.map((g) => ({
    label: g.label,
    cards: g.cards.map((c) => {
      const status = c.status || 'planned';
      // The become rule, at the source: only a live card may point anywhere.
      if (status === 'live' && !c.href) throw new Error(`[hubs] ${h.profession} / ${c.title}: a live card needs the page it opens`);
      if (status !== 'live' && c.href) throw new Error(`[hubs] ${h.profession} / ${c.title}: a ${status} card has nothing behind it and must not link`);
      return { ...c, status, no: pad(++n), path: c.coursePath ? p.path : null, requires: c.entry ? (p.requires || null) : undefined };
    })
  }));
  const cards = groups.flatMap((g) => g.cards);
  return {
    slug: p.slug, title: p.title, intro: `${p.desc} ${h.lead}`, desc: p.desc,
    area: area.slug, areaTitle: area.title, direction: dir.slug, dirTitle: dir.title,
    path: `/become/${area.slug}/${dir.slug}/${p.slug}/`, preview: Boolean(h.preview), groups,
    tally: { cards: cards.length, live: cards.filter((c) => c.status === 'live').length, planned: cards.filter((c) => c.status === 'planned').length }
  };
});
