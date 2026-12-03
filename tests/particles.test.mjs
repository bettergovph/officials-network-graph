import assert from 'node:assert/strict';
import { test } from 'node:test';
import { restoreSurnames } from '../scripts/lib/particles.ts';

const key = s => s.replace(/\./g, '').replace(/Ñ/g, 'N');
const listed = (last, firstKey, middle, more = {}) => ({ year: 2010, prov: 'RIZAL', city: 'CAINTA', last, lastKey: key(last), firstKey, middle, midKey: key(middle), ...more });
const sound = (last, firstKey = 'X', more = {}) => ({ prov: 'CEBU', city: 'ARGAO', last, lastKey: key(last), firstKey, ...more });
const KNOWN = ['DELA CRUZ', 'DELA CRUZ', 'DE LA CRUZ', 'DELOS SANTOS', 'SAN JOSE', 'DE LEON MACABEBE', 'DELA PENA', 'STA. ANA', 'SANTO TOMAS', 'DE LUNA'].map(s => sound(s));
const restore = (w, more = []) => { const f = restoreSurnames([w], [...KNOWN, ...more]).get(w); return f && [f.last, f.middle]; };

test('a particle at the end of the middle name returns to the surname, in its usual spelling', () => {
    assert.deepEqual(restore(listed('CRUZ', 'JUAN', 'SANTOS DE LA')), ['DELA CRUZ', 'SANTOS']);
    assert.deepEqual(restore(listed('SANTOS', 'ANA', 'DE LOS')), ['DELOS SANTOS', '']);
    assert.deepEqual(restore(listed('ANA', 'ROEL', 'STA')), ['STA. ANA', '']);
    assert.deepEqual(restore(listed('PEÑA', 'HENRY', 'DE LA')), ['DELA PEÑA', '']);
});

test('the person\'s own spelling in another file wins over the usual one', () => {
    assert.deepEqual(restore(listed('CRUZ', 'JUAN', 'DE LA'), [sound('DE LA CRUZ', 'JUAN', { prov: 'RIZAL', city: 'CAINTA' })]), ['DE LA CRUZ', '']);
});

test('elections whose files keep particles are left alone', () => {
    for (const year of [2001, 2016, 2019, 2022, 2025]) assert.equal(restore(listed('CRUZ', 'JUAN', 'DE LA', { year })), undefined);
});

test('a middle name that only ends like a particle stays', () => {
    assert.equal(restore(listed('TOMAS', 'GERLINA', 'ESPIRITU SANTO')), undefined);
    assert.equal(restore(listed('SALCEDO', 'ELIZABETH', 'TAD Y')), undefined);
    assert.equal(restore(listed('BIRUAR', 'ADNAN', 'AL')), undefined);
    assert.equal(restore(listed('PEREZ', 'LETTY', 'STA')), undefined, 'no file has a STA PEREZ');
    assert.equal(restore(listed('CRUZ', 'JUAN', 'ADELA')), undefined, 'whole words only');
});

test('someone listed elsewhere in the town under the bare surname keeps it, whatever a namesake in another town is called', () => {
    const bare = sound('LUNA', 'MANUEL', { prov: 'QUEZON', city: 'PAGBILAO' }), namesake = sound('DE LUNA', 'MANUEL', { prov: 'QUEZON', city: 'LUCENA' });
    const w = listed('LUNA', 'MANUEL', 'VILLARUEL DE', { prov: 'QUEZON', city: 'PAGBILAO' });
    assert.equal(restore(w, [bare, namesake]), undefined);
    assert.deepEqual(restore(w, [bare, sound('DE LUNA', 'MANUEL', { prov: 'QUEZON', city: 'PAGBILAO' })]), ['DE LUNA', 'VILLARUEL']);
});

test('compound particles and married or double surnames stay whole', () => {
    assert.deepEqual(restore(listed('JOSE', 'JESSICA', 'LUNA DE SAN'), [sound('DE SAN JOSE', 'JESSICA', { prov: 'RIZAL', city: 'CAINTA' })]), ['DE SAN JOSE', 'LUNA']);
    assert.deepEqual(restore(listed('LEON MACABEBE', 'SHARON', 'BASMAYOR DE')), ['DE LEON MACABEBE', 'BASMAYOR']);
    assert.deepEqual(restore(listed('CRUZ', 'MARIA', 'REYES')), undefined);
});
