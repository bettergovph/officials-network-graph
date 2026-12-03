import './styles.css';
import { findProvince, loadIndex, loadProvince, personCandidacies, type IndexData, type PlaceProvince, type ProvShard } from '../data';
import { districtLabel, esc, fmt, key, personName, posLabel, posRank, regionLabel, title } from '../util';
import { candidatesFor, groupsFor, inTown, nameGroups, type Candidate, type NameGroup } from './model';
import type { LocationMap } from './map';

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const province = get<HTMLSelectElement>('province');
const town = get<HTMLSelectElement>('town');
const year = get<HTMLSelectElement>('year');
const office = get<HTMLSelectElement>('office');
const result = get<HTMLSelectElement>('result-filter');
const search = get<HTMLInputElement>('name-search');
const explore = get<HTMLButtonElement>('explore');
const dialog = get<HTMLDialogElement>('profile-dialog');
let index: IndexData;
let active: { province: PlaceProvince; shard: ProvShard; year: number; town: string; citySlug: string } | null = null;
let candidates: Candidate[] = [];
let groups: NameGroup[] = [];
let limit = 24;
let requestId = 0;
let locationMap: LocationMap | null = null;
let mapLoading = false;

async function initMap() {
    if (mapLoading) return;
    mapLoading = true;
    get('map-retry').hidden = true;
    try {
        if (!locationMap) {
            const { createLocationMap } = await import('./map');
            locationMap = await createLocationMap(index, (provinceSlug, townSlug) => {
                province.value = provinceSlug;
                fillTowns(townSlug);
                void showPlace(true, false);
            });
        }
        await locationMap.select(province.value, town.value);
    } catch {
        get('map-status').textContent = 'The map couldn’t load. You can still choose a place using the dropdowns.';
        get('map-retry').hidden = false;
    } finally { mapLoading = false; }
}

const fullName = (candidate: Candidate) => personName(...candidate.person.slice(0, 4) as [string, string, string, string]);
const options = (values: { value: string; label: string }[]) => values.map(v => `<option value="${esc(v.value)}">${esc(v.label)}</option>`).join('');
const status = (message: string) => { get('load-status').textContent = message; };
const placeLabel = (candidate: Candidate) => [title(candidate.contest.city), districtLabel(candidate.contest.district)].filter(Boolean).join(' · ') || 'Province-wide';
const resultLabel = (candidate: Candidate) => candidate.result[3] ? (candidate.result[6] === 'inferred' ? 'Elected · inferred' : 'Elected') : 'Not elected';

function fillTowns(city = '') {
    const found = findProvince(index, province.value);
    town.innerHTML = `<option value="">${found ? 'Entire province / district' : 'Choose a province first'}</option>` +
        (found ? options([...found.province.cities].sort((a, b) => a.name.localeCompare(b.name)).map(c => ({ value: c.slug, label: title(c.name) }))) : '');
    town.disabled = !found;
    if (found?.province.cities.some(c => c.slug === city)) town.value = city;
}

function saveUrl() {
    if (!active) return;
    const url = new URL(location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('province', active.province.slug);
    if (active.citySlug) url.searchParams.set('town', active.citySlug);
    url.searchParams.set('year', String(active.year));
    if (search.value.trim()) url.searchParams.set('q', search.value.trim());
    if (office.value) url.searchParams.set('office', office.value);
    if (result.value !== 'all') url.searchParams.set('result', result.value);
    history.replaceState(null, '', url);
}

function renderCards() {
    if (!active) return;
    const query = key(search.value);
    const filtered = candidates.filter(candidate => (!office.value || candidate.contest.position === office.value)
        && (result.value !== 'elected' || candidate.result[3]) && (!query || key(fullName(candidate)).includes(query)));
    const visible = filtered.slice(0, limit);
    get('result-count').textContent = `${fmt(filtered.length)} record${filtered.length === 1 ? '' : 's'}${filtered.length > limit ? ` · showing ${visible.length}` : ''}`;
    get('candidate-grid').innerHTML = visible.length ? visible.map(candidate => {
        const matches = groupsFor(groups, candidate.id);
        const initials = `${candidate.person[1].charAt(0)}${candidate.person[0].charAt(0)}`;
        return `<article class="candidate-card">
          <div class="candidate-top"><span class="avatar" aria-hidden="true">${esc(initials)}</span><span class="result-badge ${candidate.result[3] ? 'elected' : ''}">${esc(resultLabel(candidate))} · ${active!.year}</span></div>
          <p class="candidate-office">${esc(posLabel(candidate.contest.position))}</p>
          <h3>${esc(fullName(candidate))}</h3><p class="candidate-place">${esc(placeLabel(candidate))}</p>
          <p class="candidate-party">${esc(candidate.result[1] || 'Party not recorded')}</p>
          <div class="name-match ${matches.length ? 'has-match' : ''}"><span aria-hidden="true">${matches.length ? '⌘' : '○'}</span><span>${matches.length ? `<b>${esc(title(matches[0]!.surname))}</b> name group · ${matches[0]!.members.length} elected${matches.length > 1 ? ` · +${matches.length - 1} group` : ''}` : candidate.result[3] ? 'No shared-name group in this election' : 'Name groups cover elected officials'}</span></div>
          <button class="profile-button" type="button" data-profile="${esc(candidate.id)}">Explore record <span class="sr-only">for ${esc(fullName(candidate))}</span><span aria-hidden="true">↗</span></button>
        </article>`;
    }).join('') : `<div class="empty-state"><span aria-hidden="true">⌕</span><h3>${candidates.length ? 'No names match just yet.' : 'No records for this place and year.'}</h3><p>${candidates.length ? 'Try a different name or clear the filters.' : 'Try another election or the entire province. Historical coverage is incomplete in some places.'}</p>${candidates.length ? '<button class="secondary-button" id="clear-filters" type="button">Clear filters</button>' : ''}</div>`;
    get('load-more').hidden = filtered.length <= limit;
    get('clear-filters')?.addEventListener('click', () => { search.value = ''; office.value = ''; result.value = 'all'; limit = 24; renderCards(); saveUrl(); search.focus(); });
}

function renderProfile(id: string) {
    if (!active) return;
    const person = active.shard.persons[id];
    if (!person) return;
    const name = personName(person[0], person[1], person[2], person[3]);
    const history = personCandidacies(active.shard, id).reverse();
    const matches = groupsFor(groups, id);
    get('profile-content').innerHTML = `<p class="eyebrow">${esc(title(active.province.name))} / ELECTION HISTORY</p><h2 id="profile-title" tabindex="-1">${esc(name)}</h2>
      <p class="profile-subtitle">${history.length} recorded run${history.length === 1 ? '' : 's'} · ${history.filter(row => row.cand[3]).length} recorded wins in this province</p>
      <h3>The names that connect</h3><p class="profile-note">These groups contain elected officials in ${active.year} across ${esc(title(active.province.name))}. Shared names do not establish kinship.</p>
      ${matches.length ? matches.map(group => `<details class="group-detail" open><summary>${esc(title(group.surname))} <span>${group.members.length} elected people</span></summary><ul>${group.members.map(member => `<li>${member.id === id ? `<b>${esc(fullName(member))}</b>` : `<button class="text-button" type="button" data-profile="${esc(member.id)}">${esc(fullName(member))} ↗</button>`}<span>${esc(posLabel(member.contest.position))} · ${esc(placeLabel(member))}</span><small>Matched by ${key(member.person[0]) === key(group.surname) ? 'surname' : 'middle name'}</small></li>`).join('')}</ul></details>`).join('') : '<p class="profile-note">No elected shared-name group was found for this person in the selected election. This does not establish that they have no political relatives.</p>'}
      <h3>Back through the ballots</h3><div class="history-list">${history.map(({ contest, cand }) => `<article class="history-row"><b>${contest.year}</b><div><h4>${esc(posLabel(contest.position))}</h4><p>${esc([title(contest.city), districtLabel(contest.district)].filter(Boolean).join(' · ') || title(active!.province.name))} · ${esc(cand[1] || 'Party not recorded')}</p><p>${cand[2] == null ? 'Votes not available' : `${fmt(cand[2])} votes`}${cand[4] ? ` · Rank ${cand[4]}` : ''}</p>${cand[5] === 'weak' ? '<small>Probable person match: nickname or partial name.</small>' : ''}${cand[6] === 'inferred' ? '<small>Result inferred from vote rank and available seat counts.</small>' : ''}${!contest.complete ? '<small>Incomplete vote coverage for this contest.</small>' : ''}</div><span class="result-badge ${cand[3] ? 'elected' : ''}">${cand[3] ? 'Elected' : 'Not elected'}</span></article>`).join('')}</div>
      <p class="profile-note">Before 2010, records contain winners only. Some 2010 and 2013 vote records are missing. People are linked across elections by name and location; uncertain matches can split or combine histories.</p>
      <p class="profile-source">Source: <a href="https://robertrleung.github.io/OpenHalalan/" target="_blank" rel="noopener noreferrer">Open Halalan ↗</a> · Dataset built ${esc(index.built)}</p>`;
    if (!dialog.open) dialog.showModal();
    get('profile-title').focus();
    dialog.scrollTop = 0;
}

async function showPlace(updateUrl = true, moveFocus = true) {
    const found = findProvince(index, province.value);
    if (!found) { province.focus(); return; }
    const selectedYear = Number(year.value);
    const city = found.province.cities.find(c => c.slug === town.value);
    const token = ++requestId;
    void locationMap?.select(province.value, town.value);
    explore.disabled = true;
    get('results').hidden = true;
    get('retry').hidden = true;
    status(`Getting to know ${title(city?.name ?? found.province.name)}…`);
    try {
        const shard = await loadProvince(found.province.slug);
        if (token !== requestId) return;
        active = { province: found.province, shard, year: selectedYear, town: city?.name ?? '', citySlug: city?.slug ?? '' };
        candidates = candidatesFor(shard, selectedYear, active.town);
        groups = nameGroups(shard, selectedYear);
        const scopedIds = new Set(candidates.map(c => c.id));
        const winners = new Set(candidates.filter(c => c.result[3]).map(c => c.id));
        const visibleGroups = groups.filter(g => g.members.some(m => scopedIds.has(m.id)));
        get('results-title').textContent = city ? `${title(city.name)}, ${title(found.province.name)}` : title(found.province.name);
        const approximate = shard.contests.some(c => c.year === selectedYear && inTown(c, active!.town) && c.townsYear);
        const unknown = city && shard.contests.some(c => c.year === selectedYear && !c.city && c.district && !c.towns?.length);
        get('results-context').textContent = `${selectedYear} local election records${city ? ' · Town, province-wide and mapped district races' : ' · All towns and district races'}${selectedYear < 2010 ? ' · Winners only; candidate vote data begins in 2010' : ''}.${approximate ? ' Some district coverage uses another election’s town mapping.' : ''}${unknown ? ' Districts without town mapping are omitted.' : ''}`;
        get('results-summary').innerHTML = `<div><b>${fmt(new Set(candidates.map(c => c.id)).size)}</b><span>people on record</span></div><div><b>${fmt(winners.size)}</b><span>elected in ${selectedYear}</span></div><div><b>${fmt(visibleGroups.length)}</b><span>shared-name groups represented</span></div><span class="summary-doodle" aria-hidden="true">Hello,<br><b>neighbour!</b> ✳</span>`;
        office.innerHTML = '<option value="">Every office</option>' + options([...new Set(candidates.map(c => c.contest.position))].sort((a, b) => posRank(a) - posRank(b)).map(value => ({ value, label: posLabel(value) })));
        const params = new URLSearchParams(location.search);
        search.value = updateUrl ? '' : params.get('q') ?? '';
        office.value = !updateUrl && Array.from(office.options).some(o => o.value === params.get('office')) ? params.get('office')! : '';
        result.value = !updateUrl && params.get('result') === 'elected' ? 'elected' : 'all';
        limit = 24;
        renderCards();
        get('results').hidden = false;
        status(`Ready to explore. ${selectedYear} election · historical records, not a current candidate list.`);
        get('share-status').textContent = '';
        if (updateUrl) saveUrl();
        if (moveFocus) { get('results-title').focus({ preventScroll: true }); get('results').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' }); }
    } catch {
        if (token !== requestId) return;
        status('We couldn’t load these records. Check your connection and try again.');
        get('retry').hidden = false;
    } finally { if (token === requestId) explore.disabled = false; }
}

async function init() {
    get('retry').hidden = true;
    try {
        index = await loadIndex();
        province.innerHTML = '<option value="">Choose your province</option>' + index.regions.map(region => `<optgroup label="${esc(regionLabel(region.name))}">${options([...region.provinces].sort((a, b) => a.name.localeCompare(b.name)).map(p => ({ value: p.slug, label: title(p.name) })))}</optgroup>`).join('');
        year.innerHTML = options([...index.years].sort((a, b) => b - a).map(y => ({ value: String(y), label: String(y) })));
        province.disabled = false; year.disabled = false; explore.disabled = false; get<HTMLButtonElement>('try-example').disabled = false;
        get('data-vintage').textContent = `This dataset was built on ${index.built}.`;
        status(`Explore ${index.years[0]}–${Math.max(...index.years)} local election records.`);
        const params = new URLSearchParams(location.search);
        const selectedProvince = params.get('province');
        if (selectedProvince && findProvince(index, selectedProvince)) {
            province.value = selectedProvince;
            fillTowns(params.get('town') ?? '');
            if (index.years.includes(Number(params.get('year')))) year.value = params.get('year')!;
            await showPlace(false, false);
        } else if (selectedProvince) status('That province isn’t in this dataset. Choose a place from the list to get started.');
        void initMap();
    } catch { status('The place directory couldn’t load. Check your connection and try again.'); get('retry').hidden = false; }
}

province.addEventListener('change', () => { fillTowns(); void locationMap?.select(province.value, ''); });
town.addEventListener('change', () => { void locationMap?.select(province.value, town.value); });
get('map-retry').addEventListener('click', () => { void initMap(); });
get('location-form').addEventListener('submit', event => { event.preventDefault(); void showPlace(); });
get('retry').addEventListener('click', () => { if (index) void showPlace(); else void init(); });
get('try-example').addEventListener('click', () => { province.value = 'cebu'; fillTowns('cebu'); year.value = String(Math.max(...index.years)); void showPlace(); });
for (const control of [office, result, search]) control.addEventListener(control === search ? 'input' : 'change', () => { limit = 24; renderCards(); saveUrl(); });
get('load-more').addEventListener('click', () => { const previous = limit; limit += 24; renderCards(); get('candidate-grid').querySelectorAll<HTMLButtonElement>('.profile-button')[previous]?.focus(); });
get('candidate-grid').addEventListener('click', event => { const id = (event.target as HTMLElement).closest<HTMLElement>('[data-profile]')?.dataset['profile']; if (id) renderProfile(id); });
get('profile-content').addEventListener('click', event => { const id = (event.target as HTMLElement).closest<HTMLElement>('[data-profile]')?.dataset['profile']; if (id) renderProfile(id); });
get('close-profile').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', event => { if (event.target === dialog) { const rect = dialog.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close(); } });
get('share').addEventListener('click', async () => {
    saveUrl();
    try { await navigator.clipboard.writeText(location.href); get('share-status').textContent = 'Link copied. Share a little local curiosity.'; }
    catch { get('share-status').innerHTML = '<label>Copy this link: <input id="share-url" readonly></label>'; const input = get<HTMLInputElement>('share-url'); input.value = location.href; input.focus(); input.select(); }
});
void init();
