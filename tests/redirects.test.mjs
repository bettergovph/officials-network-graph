import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { buildRedirects } from '../scripts/build-redirects.mjs';
import { loadWorkerModules } from '../scripts/lib/worker-modules.mjs';

const run = (pid, last, first, more = {}) => ({ pid, prov: 'cebu', contest: '2013-cebu-argao-lone-coun', year: 2013, position: 'COUNCILOR', party: 'LP', votes: 500, won: 1, last, first, middle: '', ...more });
const ids = (before, after, previous) => buildRedirects(before, after, previous).ids;

test('a retired id follows its candidacies, also when the surname gained a particle', () => {
    assert.deepEqual(ids([run('a', 'CRUZ', 'JUAN', { middle: 'SANTOS DE LA' })], [run('b', 'DELA CRUZ', 'JUAN', { middle: 'SANTOS' })]), { a: 'cebu/b' });
    assert.deepEqual(ids([run('a', 'CRUZ', 'JUAN')], [run('a', 'CRUZ', 'JUAN')]), {}, 'living ids need none');
});

test('the vote count identifies a ballot nickname', () => {
    assert.deepEqual(ids([run('a', 'HISONA', 'NONOY')], [run('b', 'HISONA', 'RAMON')]), { a: 'cebu/b' });
    assert.deepEqual(ids([run('a', 'HISONA', 'NONOY')], [run('b', 'HISONA', 'RAMON', { votes: 501 })]), {});
});

test('a misfiled official is found in the town that elected them, unless two people fit', () => {
    const old = run('a', 'ROSAL', 'NOEL', { contest: '2013-cebu-dalaguete-lone-coun', votes: null });
    assert.deepEqual(ids([old], [run('b', 'ROSAL', 'NOEL')]), { a: 'cebu/b' });
    assert.deepEqual(ids([old], [run('b', 'ROSAL', 'NOEL'), run('c', 'ROSAL', 'NOEL', { contest: '2013-cebu-oslob-lone-coun', votes: 9 })]), {});
    assert.deepEqual(ids([{ ...old, middle: 'REYES' }], [run('b', 'ROSAL', 'NOEL', { middle: 'LIM' })]), {}, 'another middle name is another person');
});

test('candidacies now split between people redirect only when one holds two thirds', () => {
    const at = (pid, year, more) => run(pid, 'LIM', 'ANA', { year, contest: `${year}-x`, ...more });
    assert.deepEqual(ids([at('a', 2010), at('a', 2013)], [at('b', 2010), at('c', 2013)]), {});
    assert.deepEqual(ids([at('a', 2010), at('a', 2013), at('a', 2016)], [at('b', 2010), at('b', 2013), at('c', 2016)]), { a: 'cebu/b' });
});

test('earlier redirects are kept, follow a target that retires, and end when the id returns', () => {
    const before = [run('b', 'LIM', 'ANA')], now = [run('c', 'LIM', 'ANA')];
    assert.deepEqual(ids(now, now, [{ a: 'cebu/c' }]), { a: 'cebu/c' });
    assert.deepEqual(ids(before, now, [{ a: 'cebu/b' }]), { a: 'cebu/c', b: 'cebu/c' });
    assert.deepEqual(ids(before, now, [{ a: 'cebu/neverpublished' }, { a: 'cebu/b' }]), { a: 'cebu/c', b: 'cebu/c' }, 'falls back to the committed map');
    assert.deepEqual(ids(now, now, [{ c: 'cebu/x' }]), {});
    assert.deepEqual(buildRedirects(now, now, [{ a: 'cebu/gone' }]).lost, ['a']);
});

const data = new URL('../public/data/', import.meta.url);
const read = async file => JSON.parse(gunzipSync(await readFile(new URL(file, data))));
const published = await read('person-redirects.json.gz');

test('every published redirect leads from a retired id to a living page', async () => {
    const home = new Map();
    for (const f of await readdir(new URL('people/', data))) for (const r of await read(`people/${f}`)) home.set(r[0], r[5]);
    for (const [id, to] of Object.entries(published)) {
        const [slug, target] = to.split('/');
        assert.ok(!home.has(id), `${id} is alive`);
        assert.equal(home.get(target), slug, `${id} -> ${to}`);
    }
});

test('the Worker redirects retired person pages, without D1, and still answers 404 for unknown ones', async () => {
    const modules = await loadWorkerModules();
    after(modules.cleanup);
    globalThis.caches = { default: { async match() {}, async put() {} } };
    globalThis.HTMLRewriter = class { on() { return this; } transform(response) { return response; } };
    let broken = false;
    const makeEnv = () => ({
        STATIC_DATA: '1', WORKER_VERSION: { id: 'test' }, CACHE_VERSION: '1', DB: { prepare() { throw new Error('D1 must not be queried'); } },
        ASSETS: { async fetch(request) {
            const route = new URL(request.url).pathname;
            if (!route.startsWith('/data/')) return new Response('<main id="view"></main>', { headers: { 'content-type': 'text/html' } });
            if (broken && route.endsWith('person-redirects.json.gz')) return new Response('Not found', { status: 404 });
            return new Response(await readFile(new URL(`..${'/public'}${route}`, import.meta.url)), { headers: { 'content-type': 'application/gzip' } });
        } },
    });
    const get = (route, env) => modules.index.default.fetch(new Request(`https://dynasties.bettergov.ph${route}`), env, { waitUntil() {} });
    const env = makeEnv(), [id, to] = Object.entries(published)[0];
    for (const suffix of ['', '/', '?from=x']) {
        const response = await get(`/person/${to.split('/')[0]}/${id}${suffix}`, env);
        assert.equal(response.status, 301);
        assert.equal(response.headers.get('location'), `/person/${to}${suffix.startsWith('?') ? suffix : ''}`);
        assert.equal(response.headers.get('cache-control'), 'public, max-age=86400');
    }
    assert.equal((await get(`/person/${to}`, env)).status, 200);
    assert.equal((await get('/person/cebu/0000000000', env)).status, 404);
    broken = true;
    assert.equal((await get(`/person/cebu/${id}`, makeEnv())).status, 404, 'a missing map is an ordinary 404');
});
