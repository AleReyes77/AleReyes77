// Draws the profile cards and refreshes the lists in README.md.
// No dependencies: Node 22+ and a GitHub token in GITHUB_TOKEN.
//
//   node scripts/profile.mjs            writes dist/*.svg, dist/latest.json and README.md
//   node scripts/profile.mjs --check    the same, but leaves README.md untouched

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const LOGIN = "AleReyes77";
const CHANNEL_ID = "UC5j3xQTq_4dr0_Kk-T7kRqg";
const CHANNEL_URL = "https://www.youtube.com/@AlejandroReyes-xd2wm";
const HIDDEN_REPOS = new Set([LOGIN.toLowerCase(), `${LOGIN}.github.io`.toLowerCase()]);
const LIST_SIZE = 5;
const LANGUAGES_SHOWN = 6;

// Tokyo Night, the theme the profile already used.
const COLOR = {
  surface: "#1a1b27",
  title: "#70a5fd",
  text: "#c0caf5",
  muted: "#9aa5ce",
  value: "#38bdae",
  track: "#2a2e42",
};
const FONT = "'Segoe UI', Ubuntu, 'Helvetica Neue', Arial, sans-serif";

// ---------- GitHub ----------

async function graphql(query, variables) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN is missing");
  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "user-agent": LOGIN },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const body = await response.json();
  if (body.errors) throw new Error(body.errors.map((error) => error.message).join("; "));
  return body.data;
}

async function readProfile() {
  const { user } = await graphql(
    `query ($login: String!) {
      user(login: $login) {
        createdAt
        pullRequests { totalCount }
        issues { totalCount }
        contributionsCollection {
          totalCommitContributions
          contributionCalendar { totalContributions }
        }
        repositories(first: 100, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false,
                     orderBy: { field: CREATED_AT, direction: DESC }) {
          totalCount
          nodes {
            name url createdAt stargazerCount
            primaryLanguage { name }
            languages(first: 20, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name } } }
          }
        }
      }
    }`,
    { login: LOGIN },
  );
  return user;
}

/** Every day with its contributions, from the year the account was created until today. */
async function readDays(createdAt, now = new Date()) {
  const years = [];
  for (let year = new Date(createdAt).getUTCFullYear(); year <= now.getUTCFullYear(); year++) years.push(year);
  const blocks = years.map(
    (year) => `y${year}: contributionsCollection(from: "${year}-01-01T00:00:00Z", to: "${year}-12-31T23:59:59Z") {
      contributionCalendar { weeks { contributionDays { date contributionCount } } }
    }`,
  );
  const { user } = await graphql(`query ($login: String!) { user(login: $login) { ${blocks.join("\n")} } }`, {
    login: LOGIN,
  });
  const today = now.toISOString().slice(0, 10);
  const days = new Map();
  for (const year of Object.values(user)) {
    for (const week of year.contributionCalendar.weeks) {
      for (const day of week.contributionDays) if (day.date <= today) days.set(day.date, day.contributionCount);
    }
  }
  return [...days].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, count]) => ({ date, count }));
}

// ---------- Calculations ----------

export function streaks(days) {
  const empty = { length: 0, from: null, to: null };
  let longest = empty;
  let run = empty;
  for (const { date, count } of days) {
    run = count > 0 ? { length: run.length + 1, from: run.from ?? date, to: date } : empty;
    if (run.length > longest.length) longest = run;
  }
  // A day that is not over yet does not break the streak.
  let last = days.length - 1;
  if (last >= 0 && days[last].count === 0) last--;
  let first = last;
  while (first >= 0 && days[first].count > 0) first--;
  const length = last - first;
  const current = length > 0 ? { length, from: days[first + 1].date, to: days[last].date } : empty;
  return { current, longest, total: days.reduce((sum, day) => sum + day.count, 0) };
}

export function languageShares(repositories, shown = LANGUAGES_SHOWN) {
  const sizes = new Map();
  for (const repository of repositories) {
    for (const { size, node } of repository.languages.edges) sizes.set(node.name, (sizes.get(node.name) ?? 0) + size);
  }
  const total = [...sizes.values()].reduce((sum, size) => sum + size, 0);
  return [...sizes]
    .sort(([, a], [, b]) => b - a)
    .slice(0, shown)
    .map(([name, size]) => ({ name, percent: (100 * size) / total }));
}

// ---------- Cards ----------

export const escape = (text) =>
  String(text).replace(/[&<>"']/g, (char) => `&#${char.codePointAt(0)};`);

const number = (value) => value.toLocaleString("en-US");
const day = (date) =>
  new Date(`${date.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  });

function card({ width = 495, height = 195, title, description, body }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="t d" font-family="${FONT}">
<title id="t">${escape(title)}</title>
<desc id="d">${escape(description)}</desc>
<rect width="${width}" height="${height}" rx="6" fill="${COLOR.surface}"/>
${body}
</svg>
`;
}

const heading = (text) =>
  `<text x="25" y="36" font-size="18" font-weight="600" fill="${COLOR.title}">${escape(text)}</text>`;

export function statsCard(rows, contributions, updated) {
  const lines = rows.map(
    ([label, value], index) => `<text x="25" y="${68 + index * 25}" font-size="14" fill="${COLOR.text}">${escape(label)}</text>
<text x="290" y="${68 + index * 25}" font-size="14" font-weight="700" text-anchor="end" fill="${COLOR.text}">${number(value)}</text>`,
  );
  return card({
    title: "GitHub statistics",
    description: `${number(contributions)} contributions in the last year. ${rows.map(([label, value]) => `${label}: ${number(value)}`).join(". ")}.`,
    body: `${heading("GitHub statistics")}
${lines.join("\n")}
<text x="398" y="112" font-size="44" font-weight="700" text-anchor="middle" fill="${COLOR.value}">${number(contributions)}</text>
<text x="398" y="136" font-size="13" text-anchor="middle" fill="${COLOR.text}">contributions</text>
<text x="398" y="153" font-size="13" text-anchor="middle" fill="${COLOR.text}">in the last year</text>
<text x="470" y="184" font-size="11" text-anchor="end" fill="${COLOR.muted}">Updated ${day(updated)}</text>`,
  });
}

export function streakCard({ current, longest, total }, since) {
  const range = ({ length, from, to }) =>
    length === 0 ? "No active streak" : from === to ? day(from) : `${day(from)} – ${day(to)}`;
  const column = (x, value, label, note, color) => `<text x="${x}" y="88" font-size="30" font-weight="700" text-anchor="middle" fill="${color}">${number(value)}</text>
<text x="${x}" y="118" font-size="14" text-anchor="middle" fill="${COLOR.text}">${label}</text>
<text x="${x}" y="140" font-size="10.5" text-anchor="middle" fill="${COLOR.muted}">${escape(note)}</text>`;
  const divider = (x) => `<line x1="${x}" y1="50" x2="${x}" y2="150" stroke="${COLOR.track}" stroke-width="1"/>`;
  return card({
    title: "Contribution streak",
    description: `${number(total)} contributions since ${day(since)}. Current streak: ${current.length} days. Longest streak: ${longest.length} days.`,
    body: [
      column(83, total, "Total contributions", `Since ${day(since)}`, COLOR.title),
      divider(165),
      column(247, current.length, "Current streak (days)", range(current), COLOR.value),
      divider(330),
      column(412, longest.length, "Longest streak (days)", range(longest), COLOR.title),
    ].join("\n"),
  });
}

export function languagesCard(languages) {
  const left = 118;
  const room = 292;
  const widest = Math.max(...languages.map(({ percent }) => percent), 1);
  const rows = languages.map(({ name, percent }, index) => {
    const y = 62 + index * 24;
    const width = Math.max(4, (room * percent) / widest);
    return `<text x="25" y="${y + 5}" font-size="13" fill="${COLOR.text}">${escape(name)}</text>
<rect x="${left}" y="${y - 5}" width="${width.toFixed(1)}" height="10" rx="4" fill="${COLOR.title}"/>
<text x="${(left + width + 8).toFixed(1)}" y="${y + 5}" font-size="12" fill="${COLOR.text}">${percent.toFixed(1)}%</text>`;
  });
  return card({
    height: 62 + languages.length * 24,
    title: "Most used languages",
    description: `Share of code in public repositories. ${languages.map(({ name, percent }) => `${name} ${percent.toFixed(1)}%`).join(", ")}.`,
    body: `${heading("Most used languages")}\n${rows.join("\n")}`,
  });
}

// ---------- YouTube ----------

const decode = (text) =>
  text
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

export function videosFromFeed(xml) {
  return [...xml.matchAll(/<entry>[\s\S]*?<\/entry>/g)].flatMap(([entry]) => {
    const id = entry.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1];
    const title = entry.match(/<title>([^<]+)<\/title>/)?.[1];
    return id && title ? [{ id, title: decode(title).trim() }] : [];
  });
}

export function videosFromPage(html) {
  const json = html.match(/ytInitialData = (\{.*?\});<\/script>/s)?.[1];
  if (!json) return [];
  const found = [];
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    const lockup = node.lockupViewModel;
    const title = lockup?.metadata?.lockupMetadataViewModel?.title?.content;
    if (title && /^[\w-]{11}$/.test(lockup.contentId ?? "")) found.push({ id: lockup.contentId, title: title.trim() });
    else Object.values(node).forEach(visit);
  };
  visit(JSON.parse(json));
  return found;
}

/** The feed is the official source; the channel page covers for it when it is down. */
async function readVideos() {
  const sources = [
    [`https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL_ID}`, videosFromFeed],
    [`${CHANNEL_URL}/videos`, videosFromPage],
  ];
  for (const [url, parse] of sources) {
    try {
      const response = await fetch(url, {
        headers: { "accept-language": "es", "user-agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(20_000),
      });
      const videos = response.ok ? parse(await response.text()) : [];
      if (videos.length > 0) return videos.slice(0, LIST_SIZE);
      console.warn(`No videos from ${url} (${response.status})`);
    } catch (error) {
      console.warn(`No videos from ${url}: ${error.message}`);
    }
  }
  return [];
}

// ---------- README ----------

const cell = (text) => text.replace(/[\r\n]+/g, " ").replace(/[\\`*_[\]<>|]/g, "\\$&");

export function projectList(repositories) {
  const rows = repositories.map(
    ({ name, url, createdAt, primaryLanguage }) =>
      `| [${cell(name)}](${url}) | ${cell(primaryLanguage?.name ?? "—")} | ${day(createdAt)} |`,
  );
  return ["| Project | Main language | Created |", "| ------- | ------------- | ------- |", ...rows].join("\n");
}

export const videoList = (videos) =>
  videos.map(({ id, title }) => `* [${cell(title)}](https://www.youtube.com/watch?v=${id})`).join("\n");

/** Replaces what is between the two markers. Leaves the text alone when there is nothing new to say. */
export function replaceSection(text, name, content) {
  const start = `<!-- ${name}:start -->`;
  const end = `<!-- ${name}:end -->`;
  const from = text.indexOf(start);
  const to = text.indexOf(end);
  if (from === -1 || to < from) throw new Error(`README.md has no ${name} markers`);
  if (!content) return text;
  return `${text.slice(0, from + start.length)}\n${content}\n${text.slice(to)}`;
}

// ---------- Main ----------

async function main() {
  const profile = await readProfile();
  const [days, videos] = await Promise.all([readDays(profile.createdAt), readVideos()]);
  const repositories = profile.repositories.nodes;
  const projects = repositories.filter(({ name }) => !HIDDEN_REPOS.has(name.toLowerCase()));
  const latest = projects.slice(0, LIST_SIZE);
  const contributions = profile.contributionsCollection;

  await mkdir("dist", { recursive: true });
  await writeFile(
    "dist/stats.svg",
    statsCard(
      [
        ["Commits (last year)", contributions.totalCommitContributions],
        ["Pull requests", profile.pullRequests.totalCount],
        ["Issues", profile.issues.totalCount],
        ["Public projects", projects.length],
        ["Stars earned", repositories.reduce((sum, { stargazerCount }) => sum + stargazerCount, 0)],
      ],
      contributions.contributionCalendar.totalContributions,
      new Date().toISOString(),
    ),
  );
  await writeFile("dist/streak.svg", streakCard(streaks(days), profile.createdAt));
  await writeFile("dist/languages.svg", languagesCard(languageShares(projects)));

  const readme = await readFile("README.md", "utf8");
  let updated = replaceSection(readme, "projects", projectList(latest));
  updated = replaceSection(updated, "videos", videoList(videos));
  if (updated !== readme && !process.argv.includes("--check")) await writeFile("README.md", updated);

  // Read by the links page, so it does not need its own copy of this logic.
  await writeFile(
    "dist/latest.json",
    JSON.stringify(
      {
        projects: latest.map(({ name, url, primaryLanguage }) => ({ name, url, language: primaryLanguage?.name ?? null })),
        projectCount: projects.length,
        videos,
      },
      null,
      2,
    ),
  );
  console.log(`${projects.length} projects, ${videos.length} videos, README ${updated === readme ? "unchanged" : "updated"}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
