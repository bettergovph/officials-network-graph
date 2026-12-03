import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dropRepeats, relocateWinners, restoreParticle } from '../scripts/lib/relocate.ts';

const winner = (city, position, lastKey, firstKey, more = {}) => ({ year: 2013, prov: 'ALBAY', city, position, lastKey, firstKey, midKey: '', ...more });
const vote = (city, position, lastKey, firstKey, votes, more = {}) => ({ year: 2013, prov: 'ALBAY', city, district: '', unitKey: '', position, lastKey, firstKey, midKey: '', votes, ...more });
const ballot = (city, names) => names.flatMap(([position, last, first], i) => [vote(city, position, last, first, 1000 - i), vote(city, position, `LOSER${i}`, 'X', 10)]);
const JOVELLAR = [['MAYOR', 'ARCANGEL', 'JOREM'], ['VICE MAYOR', 'NOBLEZA', 'JOSE'], ['COUNCILOR', 'ANZANO', 'MICHAEL']];
const LEGAZPI = [['MAYOR', 'ROSAL', 'NOEL'], ['VICE MAYOR', 'ROCES', 'VITTORIO'], ['COUNCILOR', 'BALDO', 'JESUS'], ['COUNCILOR', 'BUBAN', 'ISMAEL']];

test('a city filed under its neighbor moves as a block; the neighbor keeps its own officials', () => {
    const ws = [...JOVELLAR, ...LEGAZPI].map(([p, l, f]) => winner('JOVELLAR', p, l, f));
    relocateWinners(ws, [...ballot('JOVELLAR', JOVELLAR), ...ballot('LEGAZPI', LEGAZPI)]);
    assert.deepEqual(ws.map(w => w.city), [...JOVELLAR.map(() => 'JOVELLAR'), ...LEGAZPI.map(() => 'LEGAZPI')]);
});

test('elections with sound files are left alone', () => {
    const ws = LEGAZPI.map(([p, l, f]) => winner('JOVELLAR', p, l, f, { year: 2016 }));
    assert.deepEqual(relocateWinners(ws, ballot('LEGAZPI', LEGAZPI).map(v => ({ ...v, year: 2016 }))), []);
});

test('a namesake with a place on their own town\'s ballot stays', () => {
    const ws = [winner('OAS', 'MAYOR', 'CRUZ', 'JUAN')];
    relocateWinners(ws, [vote('OAS', 'MAYOR', 'CRUZ', 'JUAN', 900), vote('LIGAO', 'MAYOR', 'CRUZ', 'JUAN', 5000)]);
    assert.equal(ws[0].city, 'OAS');
});

test('two possible towns, or two possible officials, move nobody', () => {
    const one = [winner('', 'MAYOR', 'CRUZ', 'JUAN')];
    relocateWinners(one, [vote('OAS', 'MAYOR', 'CRUZ', 'JUAN', 900), vote('LIGAO', 'MAYOR', 'CRUZ', 'JUAN', 5000)]);
    assert.equal(one[0].city, '');
    const two = [winner('', 'MAYOR', 'CRUZ', 'JUAN', { midKey: 'REYES' }), winner('TIWI', 'MAYOR', 'CRUZ', 'JUAN', { midKey: 'ROXAS' })];
    relocateWinners(two, [vote('LIGAO', 'MAYOR', 'CRUZ', 'JUAN', 5000)]);
    assert.deepEqual(two.map(w => w.city), ['', 'TIWI']);
});

test('a losing candidate does not attract an official with the same name', () => {
    const ws = [winner('', 'MAYOR', 'CRUZ', 'JUAN')];
    relocateWinners(ws, [vote('LIGAO', 'MAYOR', 'LIM', 'ANA', 5000), vote('LIGAO', 'MAYOR', 'CRUZ', 'JUAN', 900)]);
    assert.equal(ws[0].city, '');
});

test('surname particles moved to the middle name do not hide a match', () => {
    const ws = [winner('', 'MAYOR', 'FUENTE', 'SALVADOR', { midKey: 'SERONDO DE LA' })];
    relocateWinners(ws, [vote('LIGAO', 'MAYOR', 'DELA FUENTE', 'SALVADOR', 5000, { midKey: 'SERONDO' })]);
    assert.equal(ws[0].city, 'LIGAO');
    assert.ok(restoreParticle('FUENTE', 'DELA FUENTE') && !restoreParticle('FUENTE', 'FUENTE') && !restoreParticle('FUENTE', 'FUENTES'));
});

test('House members cross provinces only to a district led by the same full name', () => {
    const HOUSE = 'MEMBER, HOUSE OF REPRESENTATIVES';
    const ws = [winner('', HOUSE, 'CHATTO', 'EDGARDO', { prov: 'CEBU' }), winner('', HOUSE, 'YAP', 'ARTHUR', { prov: 'CEBU' })];
    relocateWinners(ws, [vote('', HOUSE, 'CHATTO', 'EDGARDO', 9000, { prov: 'BOHOL', district: 'FIRST' }), vote('', HOUSE, 'YAP', 'ROSA', 9000, { prov: 'BOHOL', district: 'THIRD' })]);
    assert.deepEqual(ws.map(w => w.prov), ['BOHOL', 'CEBU']);
});

test('rows repeated word for word are dropped in 2010 and 2013 only', () => {
    const w = winner('OAS', 'MAYOR', 'CRUZ', 'JUAN');
    assert.equal(dropRepeats([w, { ...w }, { ...w, midKey: 'REYES' }]).length, 2);
    assert.equal(dropRepeats([{ ...w, year: 2007 }, { ...w, year: 2007 }]).length, 2);
});
