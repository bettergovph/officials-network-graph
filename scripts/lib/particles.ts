/**
 * Give surnames their particles back.
 *
 * The 2004, 2007, 2010 and 2013 winners files move a surname's particle to the end of the middle name: "DELA CRUZ, JUAN SANTOS"
 * is listed as "CRUZ, JUAN SANTOS DE LA". Every other file (2001, 2016 onward, and the vote counts of all years) keeps it.
 * A trailing particle goes back only when those sound files support it:
 *   1. the surname with its particle must be one they hold somewhere, so "BIRUAR, ADNAN AL" stays;
 *   2. a first name they list in the same town under the bare surname only keeps the bare surname;
 *   3. the spelling ("DELA CRUZ", "DE LA CRUZ") is that of the same first name in the town, else in the province, else the
 *      most common one.
 * So a middle name that merely ends like a particle stays ("ESTRADA, GERLINA ESPIRITU SANTO", "SALCEDO, ELIZABETH TAD Y").
 * Everything after the particle is the surname, so married and double surnames keep all their words ("DE LEON MACABEBE").
 */

export interface SoundName { prov: string; city: string; last: string; lastKey: string; firstKey: string }
export interface ListedName extends SoundName { year: number; middle: string; midKey: string }
export interface FullName { last: string; lastKey: string; middle: string; midKey: string }

export const PARTICLE_YEARS = [2004, 2007, 2010, 2013];
/** Longest first: "LUNA DE SAN" + "JOSE" is DE SAN JOSE before it is SAN JOSE. */
const PARTICLES = ['DE SAN', 'DE LOS', 'DE LAS', 'DE LA', 'DELOS', 'DELAS', 'DELA', 'DEL', 'DE', 'SANTA', 'SANTO', 'STA', 'STO', 'SAN', 'LAS', 'LOS', 'LA'];
const joined = (s: string) => s.replace(/ /g, '');
const top = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0];
const count = (m: Map<string, Map<string, number>>, k: string, v: string) => { const c = m.get(k) ?? m.set(k, new Map()).get(k)!; c.set(v, (c.get(v) ?? 0) + 1); };

/** The full names of the listed officials whose surname lost its particle. `sound` is every row of the files that keep particles. */
export function restoreSurnames<T extends ListedName>(listed: T[], sound: SoundName[], years = PARTICLE_YEARS): Map<T, FullName> {
    const spellings = new Map<string, Map<string, number>>(); // DELACRUZ -> "DELA CRUZ", "DE LA CRUZ"
    const display = new Map<string, Map<string, number>>(); // "STA ANA" -> "STA."
    const namesakes = new Map<string, SoundName[]>();
    for (const s of sound) {
        const particle = PARTICLES.find(p => s.lastKey.startsWith(p + ' '));
        if (particle) {
            count(spellings, joined(s.lastKey), s.lastKey);
            const words = s.last.split(' ');
            if (words.length === s.lastKey.split(' ').length) count(display, s.lastKey, words.slice(0, particle.split(' ').length).join(' '));
        }
        const k = `${s.prov}|${s.firstKey}`;
        (namesakes.get(k) ?? namesakes.set(k, []).get(k)!).push(s);
    }

    const out = new Map<T, FullName>();
    for (const w of listed) {
        if (!years.includes(w.year) || !w.lastKey || /\bESPIRITU SANTO$/.test(w.midKey)) continue;
        const ends = PARTICLES.filter(p => w.midKey === p || w.midKey.endsWith(' ' + p));
        if (!ends.length) continue;
        const same = namesakes.get(`${w.prov}|${w.firstKey}`) ?? [];
        const here = w.city ? same.filter(s => s.city === w.city) : [];
        const full = (list: SoundName[], p: string) => { const m = new Map<string, number>(); for (const s of list) if (joined(s.lastKey) === joined(p + w.lastKey)) m.set(s.lastKey, (m.get(s.lastKey) ?? 0) + 1); return m; };
        const inTown = ends.find(p => full(here, p).size);
        if (!inTown && here.some(s => s.lastKey === w.lastKey)) continue;
        const inProv = inTown ?? ends.find(p => full(same, p).size);
        const particle = inProv ?? ends.find(p => spellings.has(joined(p + w.lastKey)));
        if (!particle) continue;
        const lastKey = top(inTown ? full(here, particle) : inProv ? full(same, particle) : spellings.get(joined(particle + w.lastKey))!);
        // Keep the listed letters (PEÑA) and take only the particle from the sound files.
        const before = lastKey.slice(0, lastKey.length - w.lastKey.length);
        const prefix = !before.endsWith(' ') ? before : (display.has(lastKey) ? top(display.get(lastKey)!) : before.trim()) + ' ';
        const middle = w.middle.split(' ').slice(0, -particle.split(' ').length).join(' ');
        out.set(w, { last: prefix + w.last, lastKey, middle, midKey: w.midKey.slice(0, -particle.length).trim() });
    }
    return out;
}
