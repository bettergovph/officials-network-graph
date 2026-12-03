import type { CandRow, Contest, PersonRow, ProvShard } from '../data';
import { key, posRank } from '../util';

export interface Candidate {
    id: string;
    person: PersonRow;
    contest: Contest;
    result: CandRow;
}
export interface NameGroup { surname: string; members: Candidate[] }

/** Use that election's district membership, never a town's present-day district. */
export function inTown(contest: Contest, town: string): boolean {
    if (!town) return true;
    if (contest.city) return key(contest.city) === key(town);
    if (contest.towns?.length) return contest.towns.some(name => key(name) === key(town));
    // A district whose town coverage is unknown cannot safely be assigned to this town.
    return !contest.district;
}

export function candidatesFor(shard: ProvShard, year: number, town = ''): Candidate[] {
    return shard.contests.filter(c => c.year === year && inTown(c, town))
        .flatMap(contest => contest.c.flatMap(result => {
            const person = shard.persons[result[0]];
            return person ? [{ id: result[0], person, contest, result }] : [];
        }))
        .sort((a, b) => posRank(a.contest.position) - posRank(b.contest.position)
            || a.person[0].localeCompare(b.person[0]) || a.person[1].localeCompare(b.person[1])
            || a.id.localeCompare(b.id));
}

/** Same province/election winner-based surname + middle-name rule as the dataset.
 * A shared middle name alone is not enough: a surname must anchor each group.
 * These are name matches, never assertions of kinship.
 */
export function nameGroups(shard: ProvShard, year: number): NameGroup[] {
    const winners = new Map<string, Candidate>();
    for (const candidate of candidatesFor(shard, year)) {
        if (candidate.result[3] && !winners.has(candidate.id)) winners.set(candidate.id, candidate);
    }
    const surnames = new Map<string, NameGroup>();
    const middle = new Map<string, Candidate[]>();
    for (const candidate of winners.values()) {
        const surname = key(candidate.person[0]);
        if (surname) {
            const group = surnames.get(surname) ?? { surname: candidate.person[0], members: [] };
            group.members.push(candidate);
            surnames.set(surname, group);
        }
        const mid = key(candidate.person[2]);
        if (mid.length > 1 && mid !== surname) middle.set(mid, [...(middle.get(mid) ?? []), candidate]);
    }
    for (const [surname, group] of surnames) group.members.push(...(middle.get(surname) ?? []));
    return [...surnames.values()].filter(g => g.members.length >= 2)
        .sort((a, b) => a.surname.localeCompare(b.surname));
}

export function groupsFor(groups: NameGroup[], id: string): NameGroup[] {
    return groups.filter(group => group.members.some(member => member.id === id));
}
