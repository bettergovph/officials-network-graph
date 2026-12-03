/**
 * Put misfiled winners back in the town that elected them.
 *
 * The 2010 and 2013 winners files have no rows named after most cities. A city's officials sit under the alphabetically
 * previous town instead (Legazpi's under Jovellar, Ligao's under Libon), or under no town. Left there, the city's own vote
 * contests look unrecorded, the pipeline infers their winners from votes, and everyone is listed twice.
 *
 * Officials move only on evidence from the vote file:
 *   1. a town none of whose municipal winners are recorded takes a block of officials from one place when at least three of
 *      them ran there for the same office under the same first and last name;
 *   2. inside an accepted block, each official goes to the town where their name fits best;
 *   3. a single official moves when one contest with no recorded winner is led, for the same office, by the same name, and no
 *      other official or contest fits. Across provinces the first and last name must be identical (and the
 *      middle name too for councilors). Inside a province the
 *      surname alone is enough if the official is not on the ballot where the file lists them (nicknames: "DIMACUHA, EDUARDO"
 *      and "DIMACUHA, EDDIE").
 * House members move across provinces under their own form of rule 3, since the files also misplace those.
 */

export interface PlacedWinner { year: number; prov: string; city: string; position: string; lastKey: string; firstKey: string; midKey: string }
export interface PlacedVote { year: number; prov: string; city: string; district: string; unitKey: string; position: string; lastKey: string; firstKey: string; midKey: string; votes: number }
export interface Move { winner: PlacedWinner; fromProv: string; fromCity: string; rule: 'block' | 'rest' | 'single' | 'house' }

const MUNICIPAL = ['MAYOR', 'VICE MAYOR', 'COUNCILOR'];
const HOUSE = 'MEMBER, HOUSE OF REPRESENTATIVES';
const YEARS = [2010, 2013];
const MIN_BLOCK = 3;

export const lastMatches = (a: string, b: string) => a === b || a.split(' ').includes(b) || b.split(' ').includes(a);
export const firstCompatible = (a: string, b: string) => {
    if (!a || !b) return false;
    if (a === b) return true;
    const ta = a.split(' ')[0]!, tb = b.split(' ')[0]!;
    if (ta === tb) return true;
    return Math.min(ta.length, tb.length) >= 3 && (ta.startsWith(tb) || tb.startsWith(ta));
};
/** The 2004-2013 winners files move surname particles to the middle name ("FUENTE, SALVADOR SERONDO DE LA"), so names compare without them. */
const PARTICLES = /^(DE LOS|DE LAS|DE LA|DELOS|DELAS|DELA|DEL|DE|STA|STO|SANTA|SANTO|SAN)\s+(?=\S)/;
const bare = (s: string) => s.replace(PARTICLES, '');
/** True when the vote file's surname is the winners file's with its particle back ("DELA FLOR" for "FLOR"). */
export const restoreParticle = (listed: string, ballot: string) => listed !== ballot && bare(ballot) === listed;
const sameSurname = (a: string, b: string) => a === b || bare(a) === bare(b);
const given = (s: string) => s.replace(/^(JR|SR|II|III|IV)\s+(?=\S)/, ''); // "TAMAYO, JR REYNALDO"
const initials = (s: string) => s.replace(/\b(DE LOS|DE LAS|DE LA|DELOS|DELAS|DELA|DEL|DE)\b/g, ' ').split(' ').filter(Boolean).map(t => t[0]!);
const middlesAgree = (a: string, b: string) => { const x = initials(a), y = initials(b); return x.some(i => y.includes(i)); };
const middleConflicts = (a: string, b: string) => { const x = initials(a), y = initials(b); return x.length > 0 && y.length > 0 && !x.some(i => y.includes(i)); };
const sameName = (w: PlacedWinner, v: PlacedVote) => lastMatches(w.lastKey, v.lastKey) && firstCompatible(w.firstKey, v.firstKey);
const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
const mode = (a: number[]) => [...a.reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map<number, number>())].sort((x, y) => y[1] - x[1])[0]![0];

/** Moves misfiled winners in place and returns what moved. */
export function relocateWinners(winners: PlacedWinner[], votes: PlacedVote[], years = YEARS): Move[] {
    const moves: Move[] = [];
    const move = (w: PlacedWinner, prov: string, city: string, rule: Move['rule']) => { moves.push({ winner: w, fromProv: w.prov, fromCity: w.city, rule }); w.prov = prov; w.city = city; };

    // Seats each town fills per office, from the elections whose files are sound.
    const counted = new Map<string, number>();
    for (const w of winners) if (w.city && !years.includes(w.year)) { const k = `${w.prov}|${w.city}|${w.position}|${w.year}`; counted.set(k, (counted.get(k) ?? 0) + 1); }
    const seen = new Map<string, number[]>();
    for (const [k, n] of counted) push(seen, k.slice(0, k.lastIndexOf('|')), n);
    const seatsOf = (prov: string, city: string, position: string) => { const s = seen.get(`${prov}|${city}|${position}`); return s ? mode(s) : position === 'COUNCILOR' ? 8 : 1; };

    for (const year of years) {
        const won = winners.filter(w => w.year === year), cast = votes.filter(v => v.year === year);
        const field = new Map<string, PlacedVote[]>(); // province|town|office -> candidates, most votes first
        for (const v of cast) if (v.city && MUNICIPAL.includes(v.position)) push(field, `${v.prov}|${v.city}|${v.position}`, v);
        for (const l of field.values()) l.sort((a, b) => b.votes - a.votes);
        const running = (prov: string, town: string, position: string) => field.get(`${prov}|${town}|${position}`) ?? [];
        /** How well an official's name fits a town's ballot: 3 same name, 2 same surname among the vote leaders, 1 same surname, 0 absent. */
        const fitIn = (w: PlacedWinner, prov: string, town: string) => {
            const list = running(prov, town, w.position);
            if (list.some(v => sameName(w, v))) return 3;
            const at = list.findIndex(v => lastMatches(w.lastKey, v.lastKey));
            return at < 0 ? 0 : at < seatsOf(prov, town, w.position) ? 2 : 1;
        };

        for (const prov of new Set(won.map(w => w.prov))) {
            const ws = won.filter(w => w.prov === prov && MUNICIPAL.includes(w.position));
            const fit = (w: PlacedWinner, town: string) => fitIn(w, prov, town);

            const recorded = new Set(ws.map(w => w.city));
            const open = [...new Set([...field.keys()].filter(k => k.startsWith(`${prov}|`)).map(k => k.split('|')[1]!))].filter(t => !recorded.has(t)).sort();
            const places = new Map<string, PlacedWinner[]>();
            for (const w of ws) push(places, w.city, w);
            // 1. pair each unrecorded town with the place holding its officials
            const pairs = open.flatMap(town => [...places].map(([from, list]) => ({ town, from, n: list.filter(w => fit(w, from) < 3 && fit(w, town) === 3).length })))
                .filter(p => p.n >= MIN_BLOCK).sort((a, b) => b.n - a.n || a.town.localeCompare(b.town) || a.from.localeCompare(b.from));
            const sourceOf = new Map<string, string>();
            for (const p of pairs) if (!sourceOf.has(p.town)) sourceOf.set(p.town, p.from);
            // 2. split each block between the place itself and the towns found in it, best name fit first, seats permitting
            for (const [from, list] of places) {
                const towns = [...sourceOf].filter(([, f]) => f === from).map(([t]) => t);
                if (!towns.length) continue;
                for (const position of MUNICIPAL) {
                    const here = list.filter(w => w.position === position), room = new Map([...towns, from].map(t => [t, seatsOf(prov, t, position)]));
                    const options = here.flatMap(w => [...towns, ...(from ? [from] : [])].map(t => ({ w, t, f: fit(w, t) }))).filter(o => o.f)
                        .sort((a, b) => b.f - a.f || Number(b.t === from) - Number(a.t === from));
                    const placed = new Set<PlacedWinner>();
                    for (const { w, t } of options) {
                        if (placed.has(w)) continue;
                        if (!room.get(t)) continue;
                        room.set(t, room.get(t)! - 1); placed.add(w);
                        if (t !== from) move(w, prov, t, 'block');
                    }
                    // Names that fit no ballot: theirs is the one town still short, provided the place itself is full without them.
                    const rest = here.filter(w => !placed.has(w)), short = towns.filter(t => room.get(t)! > 0);
                    const kept = here.filter(w => w.city === from).length - rest.length;
                    if (rest.length && short.length === 1 && rest.length <= room.get(short[0]!)! && (!from || kept >= seatsOf(prov, from, position))) for (const w of rest) move(w, prov, short[0]!, 'rest');
                }
            }
        }

        // 3. single officials, strongest evidence first; a name must be the only one that fits on both sides
        const ws = won.filter(w => MUNICIPAL.includes(w.position));
        const filled = new Set(ws.map(w => `${w.prov}|${w.city}|${w.position}`));
        const leaders = [...field].filter(([k]) => !filled.has(k)).flatMap(([k, list]) => { const [prov, town, position] = k.split('|') as [string, string, string]; return list.slice(0, seatsOf(prov, town, position)); });
        const stray = new Set(ws.filter(w => fitIn(w, w.prov, w.city) < 3));
        const fullName = (w: PlacedWinner, v: PlacedVote) => lastMatches(w.lastKey, v.lastKey) && firstCompatible(given(w.firstKey), given(v.firstKey));
        const settle = (fits: (w: PlacedWinner, v: PlacedVote) => boolean) => {
            const match = (w: PlacedWinner, v: PlacedVote) => w.position === v.position && fits(w, v);
            for (const v of [...leaders]) {
                const hits = [...stray].filter(w => match(w, v));
                if (hits.length !== 1 || leaders.some(o => o !== v && match(hits[0]!, o))) continue;
                // a looser rule must not pick between two officials whose names both fit
                if ([...stray].some(o => o !== hits[0] && o.prov === v.prov && o.position === v.position && fullName(o, v) && !middleConflicts(o.midKey, v.midKey))) continue;
                move(hits[0]!, v.prov, v.city, 'single'); stray.delete(hits[0]!); leaders.splice(leaders.indexOf(v), 1);
            }
        };
        settle((w, v) => w.prov === v.prov && fullName(w, v) && !middleConflicts(w.midKey, v.midKey));
        settle((w, v) => w.prov === v.prov && sameSurname(w.lastKey, v.lastKey) && given(w.firstKey) === given(v.firstKey)); // the files' middle names are partly guesses
        settle((w, v) => w.prov !== v.prov && sameSurname(w.lastKey, v.lastKey) && given(w.firstKey) === given(v.firstKey) && middlesAgree(w.midKey, v.midKey));
        settle((w, v) => w.prov === v.prov && sameSurname(w.lastKey, v.lastKey) && (!w.city || running(w.prov, w.city, w.position).length > 0) && fitIn(w, w.prov, w.city) === 0 && !middleConflicts(w.midKey, v.midKey));
        // Mayors and vice mayors only: the 2013 vote file rarely has middle names, and a town has one of each.
        const executive = (w: PlacedWinner) => w.position !== 'COUNCILOR';
        settle((w, v) => executive(w) && w.prov !== v.prov && w.lastKey === v.lastKey && w.firstKey === v.firstKey && !middleConflicts(w.midKey, v.midKey));
        const listed = (w: PlacedWinner) => ws.filter(o => o.prov === w.prov && o.city === w.city && o.position === w.position);
        settle((w, v) => executive(w) && w.prov === v.prov && sameSurname(w.lastKey, v.lastKey) && !middleConflicts(w.midKey, v.midKey) && !!w.city && listed(w).some(o => o !== w && fitIn(o, o.prov, o.city) >= 2));

        // House members filed under another province: the one district in the country where that name led the votes, if its winner is unrecorded.
        const races = new Map<string, PlacedVote[]>();
        for (const v of cast) if (v.position === HOUSE) push(races, `${v.prov}|${v.unitKey}|${v.city}|${v.district}`, v);
        const reps = won.filter(w => w.position === HOUSE);
        const firsts = [...races.values()].map(l => l.sort((a, b) => b.votes - a.votes)[0]!)
            .filter(v => !reps.some(w => w.prov === v.prov && lastMatches(w.lastKey, v.lastKey)));
        for (const w of reps) {
            if (cast.some(v => v.position === HOUSE && v.prov === w.prov && lastMatches(w.lastKey, v.lastKey))) continue;
            const hits = firsts.filter(v => v.lastKey === w.lastKey && firstCompatible(w.firstKey, v.firstKey) && !middleConflicts(w.midKey, v.midKey));
            if (hits.length === 1) { move(w, hits[0]!.prov, '', 'house'); firsts.splice(firsts.indexOf(hits[0]!), 1); }
        }
    }
    return moves;
}

/** Rows the 2010 and 2013 winners files repeat word for word. */
export function dropRepeats<T extends PlacedWinner>(winners: T[], years = YEARS): T[] {
    const seen = new Set<string>();
    return winners.filter(w => {
        if (!years.includes(w.year)) return true;
        const k = [w.year, w.prov, w.city, w.position, w.lastKey, w.firstKey, w.midKey].join('|');
        return !seen.has(k) && !!seen.add(k);
    });
}
