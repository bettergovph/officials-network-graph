import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { buildTimeline, parseWinners, readSources, summarize } from '../scripts/build-timeline.mjs';

const HEAD = 'region,province,city,position,candidate_name,last_name,first_name,middle_name,person_id';
const rows = (...lines) => parseWinners([HEAD, ...lines].join('\n'));

test('winners rows: quoted fields, and national posts are left out', () => {
    const r = rows('R,P,T,MAYOR,"LIM, ANA ""NENE""",LIM,ANA,TAN,1', 'R,P,,SENATOR,"SY, DON",SY,DON,,4');
    assert.equal(r.length, 1);
    assert.equal(r[0].candidate_name, 'LIM, ANA "NENE"');
    assert.equal(r[0].person_id, '1');
});

test('a bloc is two people sharing a last or middle name; one person counts once', () => {
    const s = summarize(rows('R,P,T,MAYOR,x,LIM,ANA,,1', 'R,P,T,MAYOR,x,LIM,ANA,,1', 'R,P,T,COUNCILOR,x,ONG,BEN,LIM,2', 'R,P,T,COUNCILOR,x,SY,CAL,TAN,3'));
    assert.deepEqual(s.all, [2, 3]);
    assert.deepEqual(s.groups.find(g => g[0] === 'LIM'), ['LIM', 2, 1]);
});

test('two people who share only a middle name are not a bloc', () => {
    assert.deepEqual(summarize(rows('R,P,T,MAYOR,x,ONG,BEN,LIM,1', 'R,P,T,COUNCILOR,x,SY,CAL,LIM,2')).all, [0, 2]);
});

test('top offices leave out councilors', () => {
    assert.deepEqual(summarize(rows('R,P,T,MAYOR,x,LIM,ANA,,1', 'R,P,T,COUNCILOR,x,LIM,BEN,,2', 'R,P,T,VICE MAYOR,x,SY,CAL,,3')).top, [0, 2]);
});

test('blocs stay within a province; last-name shares and middle-name coverage are kept apart', () => {
    const index = { built: 'x', years: [2025], regions: [{ name: 'R', provinces: [{ name: 'P', slug: 'p' }, { name: 'Q', slug: 'q' }] }] };
    const t = buildTimeline(index, [rows('R,P,T,MAYOR,x,LIM,ANA,,1', 'R,P,T,VICE MAYOR,x,ONG,BEN,LIM,2', 'R,Q,U,MAYOR,x,LIM,CAL,T.,3')]).totals[0];
    assert.deepEqual(t.all, [2, 3]);
    assert.deepEqual(t.last.all, [0, 3]);
    assert.deepEqual(t.pair, [0, 1]);
    assert.equal(t.middle, .333);
});

test('the published shard matches the committed winners files', async () => {
    const published = JSON.parse(gunzipSync(await readFile(new URL('../public/data/timeline.json.gz', import.meta.url))));
    assert.deepEqual(JSON.parse(JSON.stringify(buildTimeline(...readSources()))), published);
});
