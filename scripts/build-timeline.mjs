/**
 * Build public/data/timeline.json.gz: the share of local seats in surname blocs, per province and election.
 *
 *   node scripts/build-timeline.mjs
 *
 * Uses the atlas's rule and the atlas's files (public/data/winners/*.csv.gz), so every number on the timeline equals the
 * one the landing page shows for that election: build() in src/views/dynasties.ts at its default of 2+ seats. Change both
 * together. No downloads, no SQLite.
 *
 * The middle-name half of the rule makes elections less comparable, because early records often lack middle names. The
 * output therefore also carries the last-name-only share and the middle-name coverage of every election, which the page shows.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'public/data');
const EXCLUDED = new Set(['SENATOR', 'PRESIDENT', 'VICE PRESIDENT']);

/** Provinces created between 2001 and 2025. The map shows the parent for elections without records of their own. */
export const PARENT = {
    'davao-occidental': 'davao-del-sur',
    'dinagat-islands': 'surigao-del-norte',
    'maguindanao-del-norte': 'maguindanao',
    'maguindanao-del-sur': 'maguindanao',
    'special-geographic-area': 'cotabato',
};

/** Rows of one winners file, as the atlas reads them. */
export function parseWinners(csv) {
    const cells = line => [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(m => (m[1]?.replaceAll('""', '"') ?? m[2]).trim());
    const [head, ...lines] = csv.trim().split(/\r?\n/);
    const cols = cells(head);
    return lines.filter(l => l.trim()).map(l => { const v = cells(l); return Object.fromEntries(cols.map((c, i) => [c, v[i] ?? ''])); })
        .filter(r => r.region && r.province && !EXCLUDED.has(r.position));
}

/** Blocs among one province's winners: people sharing a surname as last or middle name. */
function blocs(rows, useMiddle = true) {
    const people = new Set(), last = new Map(), middle = new Map(), covered = new Set(), sizes = new Map();
    for (const r of rows) {
        const id = r.person_id || `${r.first_name}|${r.middle_name}|${r.last_name}`;
        const add = (map, name) => (map.get(name) ?? map.set(name, new Set()).get(name)).add(id);
        people.add(id); add(last, r.last_name);
        if (useMiddle && r.middle_name && r.middle_name !== r.last_name) add(middle, r.middle_name);
    }
    for (const [name, direct] of last) {
        const members = new Set([...direct, ...(middle.get(name) ?? [])]);
        sizes.set(name, members.size);
        if (members.size > 1) for (const id of members) covered.add(id);
    }
    return { count: [covered.size, people.size], sizes };
}

/** `all` is every local seat; `top` leaves out councilors. Counts are [seats in a bloc, officials]. */
export function summarize(rows) {
    const all = blocs(rows), top = blocs(rows.filter(r => r.position !== 'COUNCILOR'));
    const groups = [...all.sizes].map(([s, n]) => [s, n, top.sizes.get(s) ?? 0]).sort((a, b) => b[1] - a[1] || b[2] - a[2] || a[0].localeCompare(b[0]));
    return { all: all.count, top: top.count, groups };
}

export function buildTimeline(index, winners) {
    const { years } = index;
    const byName = new Map(index.regions.flatMap(r => r.provinces.map(p => [p.name, { ...p, region: r.name }])));
    const provinces = Object.fromEntries([...byName.values()].map(p => [p.slug, { name: p.name, region: p.region, cells: years.map(() => null) }]));
    const totals = years.map((_y, i) => {
        const rows = winners[i], grouped = new Map(), desks = new Map();
        for (const r of rows) {
            (grouped.get(r.province) ?? grouped.set(r.province, []).get(r.province)).push(r);
            if (r.city && (r.position === 'MAYOR' || r.position === 'VICE MAYOR')) {
                const id = `${r.province}|${r.city}`, d = desks.get(id) ?? desks.set(id, { MAYOR: [], 'VICE MAYOR': [] }).get(id);
                d[r.position].push(r.last_name);
            }
        }
        const t = { all: [0, 0], top: [0, 0], pair: [0, 0], last: { all: [0, 0], top: [0, 0] }, middle: 0 };
        const add = (to, from) => { to[0] += from[0]; to[1] += from[1]; };
        for (const [name, list] of grouped) {
            const p = byName.get(name);
            if (!p) throw new Error(`Province missing from the index: ${name}`);
            const s = provinces[p.slug].cells[i] = summarize(list);
            add(t.all, s.all); add(t.top, s.top);
            add(t.last.all, blocs(list, false).count); add(t.last.top, blocs(list.filter(r => r.position !== 'COUNCILOR'), false).count);
        }
        // Towns whose mayor and vice mayor share a last name, over towns with exactly one of each on record.
        for (const d of desks.values()) if (d.MAYOR.length === 1 && d['VICE MAYOR'].length === 1) { t.pair[1]++; if (d.MAYOR[0] === d['VICE MAYOR'][0]) t.pair[0]++; }
        t.middle = Math.round(1000 * rows.filter(r => r.middle_name.replaceAll('.', '').length > 2).length / rows.length) / 1000; // initials cannot match a surname
        return t;
    });
    for (const p of Object.values(provinces)) {
        // Mark elections with a gap in the records: under 80% of the officials listed both earlier and later, or under half of the
        // usual number.
        const size = p.cells.map(c => c?.all[1] ?? 0), usual = Math.max(...size);
        p.cells.forEach((c, i) => { if (c && (size[i] < .8 * Math.min(Math.max(0, ...size.slice(0, i)), Math.max(0, ...size.slice(i + 1))) || size[i] < .5 * usual)) c.partial = true; });
    }
    // Keep a surname's single seats only where it forms a bloc in some election of that province or of one split from it.
    const keep = Object.fromEntries(Object.entries(provinces).map(([slug, p]) => [slug, new Set(p.cells.flatMap(c => c ? c.groups.filter(g => g[1] > 1).map(g => g[0]) : []))]));
    for (const [slug, parent] of Object.entries(PARENT)) for (const s of keep[slug] ?? []) keep[parent]?.add(s);
    for (const [slug, p] of Object.entries(provinces)) for (const c of p.cells) if (c) c.groups = c.groups.filter(g => keep[slug].has(g[0]));
    return { built: index.built, years, totals, parent: PARENT, provinces };
}

export function readSources() {
    const read = f => gunzipSync(fs.readFileSync(path.join(DATA, f))).toString();
    const index = JSON.parse(read('index.json.gz'));
    return [index, index.years.map(y => parseWinners(read(`winners/${y}.csv.gz`)))];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const out = buildTimeline(...readSources());
    const bytes = gzipSync(JSON.stringify(out), { level: 9 });
    fs.writeFileSync(path.join(DATA, 'timeline.json.gz'), bytes);
    const pct = ([a, b]) => `${(100 * a / b).toFixed(1)}%`;
    out.years.forEach((y, i) => { const t = out.totals[i]; console.log(y, `all seats ${pct(t.all)} of ${t.all[1]} (last names only ${pct(t.last.all)}) | top offices ${pct(t.top)} of ${t.top[1]} (${pct(t.last.top)}) | mayor+vice ${pct(t.pair)} | middle names ${(100 * t.middle).toFixed(0)}%`); });
    console.log(`timeline.json.gz ${(bytes.length / 1024).toFixed(0)} KB`);
}
