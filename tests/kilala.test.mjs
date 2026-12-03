import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import ts from 'typescript';
import { loadWorkerModules } from '../scripts/lib/worker-modules.mjs';

const output = await mkdtemp(path.join(tmpdir(), 'kilala-test-'));
after(() => rm(output, { recursive: true, force: true }));
for (const [source, target] of [['src/util.ts', 'util.mjs'], ['src/kilala/model.ts', 'model.mjs']]) {
    const text = await readFile(new URL(`../${source}`, import.meta.url), 'utf8');
    const compiled = ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } }).outputText;
    await writeFile(path.join(output, target), compiled.replace("from '../util'", "from './util.mjs'"));
}
const { inTown, candidatesFor, nameGroups, groupsFor } = await import(pathToFileURL(path.join(output, 'model.mjs')).href);
const person = (last, middle = '') => [last, 'FIRST', middle, '', '', 1, 1, ''];
const candidate = (id, won = 1) => [id, '', null, won, null, 'exact', 'exact'];
const contest = (id, people, extra = {}) => ({ id, year: 2025, city: '', district: '', position: 'GOVERNOR', seats: 1, total: null, margin: null, uncontested: false, complete: true, c: people, ...extra });
const shard = {
    name: 'TEST', slug: 'test', region: 'TEST', poverty: null, national: {},
    persons: { a: person('REYES'), b: person('SANTOS', 'REYES'), c: person('REYES'), d: person('CRUZ', 'SANTOS'), e: person('LOPEZ', 'X'), f: person('RAMOS', 'X') },
    contests: [contest('g', [candidate('a')]), contest('v', [candidate('b')], { position: 'VICE GOVERNOR' }), contest('m', [candidate('c', 0), candidate('d')], { city: 'TOWN A', position: 'MAYOR' }), contest('c', [candidate('e'), candidate('f')], { city: 'TOWN B', position: 'COUNCILOR' })],
};

test('town filtering includes province-wide offices and only that election’s mapped districts', () => {
    assert.equal(inTown(contest('p', []), 'Town A'), true);
    assert.equal(inTown(contest('local', [], { city: 'TOWN B' }), 'Town A'), false);
    assert.equal(inTown(contest('district', [], { district: 'FIRST', towns: ['TOWN A'] }), 'Town A'), true);
    assert.equal(inTown(contest('district', [], { district: 'FIRST', towns: ['TOWN B'] }), 'Town A'), false);
    assert.equal(inTown(contest('unknown', [], { district: 'FIRST' }), 'Town A'), false);
    assert.equal(inTown(contest('city district', [], { city: 'TOWN A', district: 'FIRST' }), 'Town A'), true);
    assert.equal(inTown(contest('unknown', [], { district: 'FIRST' }), ''), true);
});

test('records respect election and town without dropping losing candidates', () => {
    assert.deepEqual(candidatesFor(shard, 2025, 'Town A').map(c => c.id), ['a', 'b', 'd', 'c']);
    assert.deepEqual(candidatesFor(shard, 2022, 'Town A'), []);
});

test('name groups use winners, include full middle names, and keep overlapping groups separate', () => {
    const groups = nameGroups(shard, 2025);
    assert.deepEqual(groups.map(g => [g.surname, g.members.map(m => m.id)]), [['REYES', ['a', 'b']], ['SANTOS', ['b', 'd']]]);
    assert.equal(groupsFor(groups, 'b').length, 2);
    assert.equal(groupsFor(groups, 'c').length, 0); // A losing same-name candidate is not a winner-bloc member.
    assert.equal(groupsFor(groups, 'e').length, 0); // Shared middle initials do not create groups.
});

test('repeated records cannot count a person twice and lone surnames are not groups', () => {
    const repeated = { ...shard, contests: [...shard.contests, contest('repeat', [candidate('a')])] };
    assert.equal(nameGroups(repeated, 2025).find(g => g.surname === 'REYES').members.length, 2);
    assert.deepEqual(nameGroups({ ...shard, contests: [contest('single', [candidate('a')])] }, 2025), []);
});

test('real Cavite shard: Imus includes its district and excludes unrelated town/district races', async () => {
    const data = JSON.parse(gunzipSync(await readFile(new URL('../public/data/prov/cavite.json.gz', import.meta.url))));
    const rows = candidatesFor(data, 2025, 'IMUS');
    assert.ok(rows.some(c => c.contest.position === 'MAYOR'));
    assert.ok(rows.some(c => c.contest.position === 'GOVERNOR'));
    assert.ok(rows.some(c => c.contest.position === 'MEMBER, HOUSE OF REPRESENTATIVES' && c.contest.district === 'THIRD'));
    assert.ok(rows.every(c => !c.contest.city || c.contest.city === 'IMUS'));
    assert.ok(rows.every(c => !c.contest.towns || c.contest.towns.includes('IMUS')));
});

test('Kilala HTML bypasses SEO/database work, even on a cold Worker', async () => {
    const modules = await loadWorkerModules();
    try {
        const requests = [];
        const env = {
            DB: { prepare() { throw new Error('Kilala must never query D1'); } },
            ASSETS: { fetch(request) { requests.push(new URL(request.url).pathname); return new Response('<title>Kilala</title>'); } },
        };
        for (const [route, method] of [['/kilala.html', 'GET'], ['/kilala', 'GET'], ['/kilala', 'HEAD']]) {
            const response = await modules.index.default.fetch(new Request(`https://dynasties.bettergov.ph${route}?province=cavite`, { method }), env, { waitUntil() {} });
            assert.equal(response.status, 200);
            assert.equal(await response.text(), '<title>Kilala</title>');
        }
        assert.deepEqual(requests, ['/kilala.html', '/kilala', '/kilala']);
        const redirect = await modules.index.default.fetch(new Request('https://dynasties.bettergov.ph/kilala/?province=cavite'), env, { waitUntil() {} });
        assert.equal(redirect.status, 308);
        assert.equal(redirect.headers.get('location'), 'https://dynasties.bettergov.ph/kilala?province=cavite');
    } finally { await modules.cleanup(); }
});
