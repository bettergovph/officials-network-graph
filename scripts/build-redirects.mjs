/**
 * Build public/data/person-redirects.json.gz: where the pages of retired person ids went.
 *
 *   node scripts/build-redirects.mjs [--base <git ref>]     (default HEAD; run after build-data, before committing)
 *
 * Rebuilding can merge two records of one person or move them, which retires a person id and its page URL. This compares the
 * committed shards with the rebuilt ones. A retired person's candidacies are looked up in the new data, and the id redirects to
 * the person who now holds them, when that is one person (or one who holds at least two thirds of them). Otherwise there is no redirect.
 *
 * Earlier redirects are kept: they are read from both the working copy and the base ref, and follow their target when it retires.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { key } from './lib/names.ts';
import { firstCompatible, lastMatches } from './lib/relocate.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = 'public/data/person-redirects.json.gz';
const parse = bytes => JSON.parse(gunzipSync(bytes));
const push = (m, k, v) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };

/** "DE LA CRUZ", "DELA CRUZ" and "CRUZ" are one surname here: the sources and earlier builds differ on particles. */
const surname = s => key(s).replace(/^DE LA /, 'DELA ').replace(/^DE LOS /, 'DELOS ').replace(/^DE LAS /, 'DELAS ');
const PARTICLE = /\b(DE|LA|LOS|LAS|DEL|DELA|DELOS|DELAS|SAN|STA|STO)\b/g;
const initials = s => key(s).replace(PARTICLE, ' ').split(' ').filter(Boolean).map(t => t[0]);
const sameSurname = (a, b) => lastMatches(a.last, b.last) || a.last.replaceAll(' ', '') === b.last.replaceAll(' ', '');
const sameName = (a, b) => sameSurname(a, b) && firstCompatible(a.first, b.first);
const middleConflicts = (a, b) => { const x = initials(a.middle), y = initials(b.middle); return x.length > 0 && y.length > 0 && !x.some(i => y.includes(i)); };

/** Every candidacy in a set of province shards. */
export function candidacies(shards) {
    return shards.flatMap(s => s.contests.flatMap(k => k.c.map(([pid, party, votes, won]) => {
        const [last, first, middle] = s.persons[pid];
        return { pid, prov: s.slug, contest: k.id, year: k.year, position: k.position, party, votes, won, last: surname(last), first: key(first), middle };
    })));
}

/** Map each retired id to the id that took over its candidacies. `previous` lists earlier redirect maps (id -> "province/id"), newest first. */
export function buildRedirects(before, after, previous = []) {
    const home = new Map(after.map(r => [r.pid, r.prov]));
    const here = new Map(), inProvince = new Map(), nationwide = new Map();
    for (const r of after) { push(here, r.contest, r); push(inProvince, `${r.year}|${r.prov}|${r.position}`, r); push(nationwide, `${r.year}|${r.position}`, r); }
    const only = rows => { const ids = new Set(rows.map(r => r.pid)); return ids.size === 1 ? [...ids][0] : ids.size ? 'several' : null; };
    const find = o => {
        const votesFit = r => o.votes == null || r.votes == null || o.votes === r.votes;
        const local = (here.get(o.contest) ?? []).filter(r => sameName(o, r) && votesFit(r));
        if (local.length) {
            const same = only(local.filter(r => r.votes === o.votes && r.party === o.party && r.won === o.won));
            if (same && same !== 'several') return same;
            return only(local.filter(r => !middleConflicts(o, r)));
        }
        // A ballot nickname now attached to the winner's formal name ("HISONA, NONOY"): the vote count identifies the row.
        if (o.votes >= 100) {
            const counted = only((inProvince.get(`${o.year}|${o.prov}|${o.position}`) ?? []).filter(r => r.votes === o.votes && sameSurname(o, r)));
            if (counted) return counted;
        }
        // The row moved: the same office and result under the same name, and nobody else who fits.
        const moved = r => r.won === o.won && sameName(o, r) && votesFit(r) && !middleConflicts(o, r);
        return only((inProvince.get(`${o.year}|${o.prov}|${o.position}`) ?? []).filter(moved))
            ?? only((nationwide.get(`${o.year}|${o.position}`) ?? []).filter(r => moved(r) && r.first === o.first && r.last === o.last));
    };
    const retired = new Map();
    for (const r of before) if (!home.has(r.pid)) push(retired, r.pid, r);
    const ids = {}, skipped = { gone: [], several: [] };
    for (const [pid, rows] of retired) {
        const found = rows.map(find), tally = new Map();
        for (const f of found) if (f && f !== 'several') tally.set(f, (tally.get(f) ?? 0) + 1);
        const best = [...tally].sort((a, b) => b[1] - a[1])[0];
        if (best && best[1] * 3 >= rows.length * 2) ids[pid] = `${home.get(best[0])}/${best[0]}`;
        else skipped[tally.size || found.includes('several') ? 'several' : 'gone'].push(pid);
    }
    let kept = 0; const lost = [];
    for (const pid of new Set(previous.flatMap(Object.keys))) {
        if (home.has(pid) || retired.has(pid)) continue;
        const target = previous.map(p => p[pid]?.split('/')[1]).find(t => t && (home.has(t) || ids[t]));
        if (target) { ids[pid] = home.has(target) ? `${home.get(target)}/${target}` : ids[target]; kept++; } else lost.push(pid);
    }
    return { ids: Object.fromEntries(Object.entries(ids).sort(([a], [b]) => a < b ? -1 : 1)), retired: retired.size, kept, skipped, lost };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const at = process.argv.indexOf('--base'), base = at < 0 ? 'HEAD' : process.argv[at + 1];
    const git = (...args) => execFileSync('git', args, { cwd: ROOT, maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] });
    const names = git('ls-tree', '--name-only', base, 'public/data/prov/').toString().trim().split('\n').filter(Boolean);
    if (!names.length) throw new Error(`No province shards at ${base}`);
    const before = candidacies(names.map(f => parse(git('show', `${base}:${f}`))));
    const dir = path.join(ROOT, 'public/data/prov');
    const after = candidacies(fs.readdirSync(dir).map(f => parse(fs.readFileSync(path.join(dir, f)))));
    const previous = [];
    if (fs.existsSync(path.join(ROOT, FILE))) previous.push(parse(fs.readFileSync(path.join(ROOT, FILE))));
    try { previous.push(parse(git('show', `${base}:${FILE}`))); } catch { /* not committed yet */ }
    const out = buildRedirects(before, after, previous);
    const bytes = gzipSync(JSON.stringify(out.ids), { level: 9 });
    fs.writeFileSync(path.join(ROOT, FILE), bytes);
    console.log(`${out.retired} person ids retired since ${base}: ${out.retired - out.skipped.gone.length - out.skipped.several.length} redirect, ${out.skipped.several.length} skipped (candidacies now under several people or too few found), ${out.skipped.gone.length} skipped (no matching candidacy).`);
    console.log(`${out.kept} earlier redirects kept, ${out.lost.length} dropped because their target is gone. ${Object.keys(out.ids).length} redirects, ${(bytes.length / 1024).toFixed(0)} KB.`);
}
