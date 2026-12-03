// Timeline: the province map recolored election by election, driven by a horizontally scrolling strip with a play button.
import './timeline.css';
import * as d3 from 'd3';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { fetchText, loadTimeline, type TimelineCell, type TimelineData } from '../data';
import { el, esc, fmt, pct, regionLabel, title } from '../util';
import { failed, loading } from './shared';

interface GeoProps { name: string; slug: string; composite?: boolean }
type Shape = Feature<Geometry, GeoProps>;
type Mode = 'top' | 'all';

// Green to red as asked, but lightness falls evenly along the ramp so it still reads without red-green vision.
// One end sits below 2:1 on the page in each theme (dark red on dark, green on light), so the map gets a contrasting outline.
const RAMP = { dark: ['#4dff6c', '#aad814', '#ceab00', '#d2730e', '#c41204', '#800214'], light: ['#0fe44e', '#92bb0d', '#ad9006', '#b15f01', '#9e0600', '#57010a'] };
const LOW = .15, HIGH = .6; // one fixed scale for every election and both counts; shares outside it take the end colors
const MOVE = 1600, REWIND = 900; // play: ms per election at a steady speed, then a quick glide back to the first
const UNIT: Record<Mode, string> = { top: 'top offices', all: 'local seats' };

let shapes: Promise<Shape[]> | null = null;
const loadShapes = () => shapes ??= fetchText('/data/geo/provinces.json.gz')
    .then(t => (JSON.parse(t) as FeatureCollection<Geometry, GeoProps>).features.filter(f => !f.properties.composite))
    .catch(e => { shapes = null; throw e; });

export async function timeline(root: HTMLElement, query: URLSearchParams): Promise<void | (() => void)> {
    loading(root, 'loading the timeline…');
    const path = location.pathname;
    let data: TimelineData, features: Shape[];
    try { [data, features] = await Promise.all([loadTimeline(), loadShapes()]); }
    catch (e) { if (location.pathname === path) failed(root, e); return; }
    if (location.pathname !== path) return; // navigated away while loading
    return mount(root, query, data, features);
}

function mount(root: HTMLElement, query: URLSearchParams, data: TimelineData, features: Shape[]): () => void {
    const { years } = data, last = years.length - 1;
    const first = years[0]!;
    let mode: Mode = query.get('seats') === 'top' ? 'top' : 'all';
    let selected = data.provinces[query.get('province') ?? ''] ? query.get('province')! : '';
    let at = Math.max(0, years.indexOf(Number(query.get('year')))); // position on the strip, fractional between elections
    let shown = -1, step = 200, playing = false, frame = 0, settle = 0;
    const calm = matchMedia('(prefers-reduced-motion: reduce)');

    /** The province whose records a shape shows in an election: itself, or the one it was split from if it has none yet. */
    const unit = (slug: string, i: number) => data.provinces[slug]?.cells[i] ? slug : data.parent[slug] ?? slug;
    const cell = (slug: string, i: number): TimelineCell | null => data.provinces[unit(slug, i)]?.cells[i] ?? null;
    const shareOf = (c: TimelineCell | null) => c && c[mode][1] ? c[mode][0] / c[mode][1] : null;
    const share = (slug: string, i: number) => shareOf(cell(slug, i));
    const national = (i: number) => data.totals[i]![mode][0] / data.totals[i]![mode][1];
    const name = (slug: string) => title(data.provinces[slug]!.name);
    /** Change since the first election, only where the territory is the same one. */
    const change = (slug: string, i: number) => { const a = share(slug, 0), b = share(slug, i); return i && a != null && b != null && unit(slug, 0) === unit(slug, i) ? `${points(b - a)} since ${first}` : ''; };
    /** Surname blocs in one province, or in all provinces added up, as the atlas counts them. */
    const counted = new Map<string, number>();
    const blocs = (slug: string, i: number) => {
        const id = `${mode}|${slug}|${i}`;
        let n = counted.get(id);
        if (n == null) {
            const k = mode === 'top' ? 2 : 1;
            const cells = slug ? [cell(slug, i)] : Object.values(data.provinces).map(p => p.cells[i]);
            n = d3.sum(cells, c => c ? c.groups.filter(g => g[k] > 1).length : 0);
            counted.set(id, n);
        }
        return n;
    };
    const points = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)} pts`;

    const provinceOptions = Object.keys(data.provinces).sort((a, b) => name(a).localeCompare(name(b)));
    root.innerHTML = `<div class="tl">
  <div class="tl-bar">
    <h1>How surname blocs spread, ${first}–${years[last]}</h1>
    <div class="ctl"><div class="seg" id="tl-mode" role="group" aria-label="Seats counted"><button type="button" data-mode="all" title="Top offices and councilors, as in the atlas">All local seats</button><button type="button" data-mode="top" title="Governor, vice governor, representative, board member, mayor, vice mayor">Top offices</button></div></div>
    <div class="ctl"><select id="tl-prov" aria-label="Province"><option value="">Whole country</option>${provinceOptions.map(s => `<option value="${esc(s)}">${esc(name(s))}</option>`).join('')}</select></div>
  </div>
  <div class="tl-main">
    <section class="tl-map" aria-label="Map of provinces">
      <div class="tl-now"><div class="tl-year" id="tl-year"></div><p><b id="tl-pct"></b><span id="tl-of"></span></p><p><b id="tl-sur"></b><span id="tl-sur-of"></span></p></div>
      <svg id="tl-svg" role="img" aria-label="Provinces colored by the share of seats held by surname blocs"></svg>
      <div class="tl-legend"><span id="tl-legend-t"></span><i id="tl-ramp"></i><div class="ticks">${[LOW, .3, .45, HIGH].map(t => `<b>${t === LOW ? '≤' : ''}${Math.round(t * 100)}%${t === HIGH ? '+' : ''}</b>`).join('')}</div></div>
      <div class="tl-tip" id="tl-tip" hidden></div>
    </section>
    <aside class="tl-side" id="tl-side"></aside>
  </div>
  <section class="tl-strip" aria-label="Elections">
    <button type="button" id="tl-play" class="tl-play"><svg viewBox="0 0 24 24" aria-hidden="true"><path/></svg><span></span></button>
    <div class="tl-view">
      <div class="tl-key" id="tl-key"></div>
      <div class="tl-scroll" id="tl-scroll" tabindex="0" aria-label="Timeline. Scroll, drag, or use the arrow keys."><div class="tl-track" id="tl-track"><svg id="tl-chart" aria-hidden="true"></svg>${years.map((y, i) => `<button type="button" class="tl-stop" data-i="${i}" tabindex="-1"><b>${y}</b><span></span></button>`).join('')}</div></div>
      <div class="tl-head" aria-hidden="true"></div>
    </div>
  </section>
  <div class="sr" id="tl-live" aria-live="polite"></div>
</div>`;

    const scroller = el('tl-scroll'), track = el('tl-track'), tip = el('tl-tip'), play = el<HTMLButtonElement>('tl-play');
    const svg = d3.select<SVGSVGElement, unknown>('#tl-svg');
    const isLight = () => document.documentElement.dataset['theme'] === 'light';
    let color = d3.interpolateRgbBasis(RAMP.dark);
    const tone = (v: number) => color(Math.max(0, Math.min(1, (v - LOW) / (HIGH - LOW))));

    // ---------- map ----------
    const inNcr = (f: Shape) => f.properties.slug.startsWith('ncr-');
    const collection = (list: Shape[]): FeatureCollection<Geometry, GeoProps> => ({ type: 'FeatureCollection', features: list });
    const coast = svg.append('path').attr('class', 'coast'); // behind the provinces, so only its outer edge shows
    const shapeLayer = svg.append('g'), inset = svg.append('g').attr('class', 'inset');
    const insetBox = inset.append('rect').attr('rx', 8);
    const insetLabel = inset.append('text').text('Metro Manila');
    const draw = (g: d3.Selection<SVGGElement, unknown, HTMLElement, unknown>, list: Shape[]) => g.selectAll<SVGPathElement, Shape>('path').data(list).join('path')
        .on('pointermove', (e: PointerEvent, f) => { if (e.pointerType !== 'touch') showTip(e, f.properties.slug); })
        .on('pointerleave', () => { tip.hidden = true; })
        .on('click', (_e, f) => select(selected === f.properties.slug ? '' : f.properties.slug));
    const main = draw(shapeLayer, features), manila = draw(inset, features.filter(inNcr));

    function layoutMap() {
        const box = svg.node()!.getBoundingClientRect(), w = box.width, h = box.height;
        if (!w || !h) return;
        // Planar projection: the shards are plain lon/lat and the country is close to the equator.
        const draw = d3.geoPath(d3.geoIdentity().reflectY(true).fitExtent([[12, 12], [w - 12, h - 12]], collection(features)));
        main.attr('d', draw); coast.attr('d', draw(collection(features)));
        const s = Math.min(130, w * .28), x = w - s - 14, y = Math.max(14, h * .1);
        insetBox.attr('x', x).attr('y', y).attr('width', s).attr('height', s + 20);
        insetLabel.attr('x', x + s / 2).attr('y', y + s + 11);
        manila.attr('d', d3.geoPath(d3.geoIdentity().reflectY(true).fitExtent([[x + 8, y + 8], [x + s - 8, y + s - 4]], collection(features.filter(inNcr)))));
    }
    /** The numbers under the year run with the strip and are exact when it rests on an election. */
    function count() {
        const i = Math.min(last, Math.floor(at)), j = Math.min(last, i + 1), t = at - i, near = Math.round(at);
        const a = selected ? share(selected, i) : national(i), b = selected ? share(selected, j) : national(j);
        const total = selected ? cell(selected, near)?.[mode][1] : data.totals[near]![mode][1];
        const here = total != null;
        const v = a == null ? b : b == null ? a : a + (b - a) * t;
        const n0 = blocs(selected, i), n1 = blocs(selected, j), n = Math.round(a == null ? n1 : b == null ? n0 : n0 + (n1 - n0) * t);
        el('tl-pct').textContent = here ? pct(v) : '–';
        el('tl-of').textContent = here ? `of ${fmt(total)} ${UNIT[mode]} held by surname blocs${selected ? ` in ${name(selected)}` : ''}` : 'No records for this election';
        el('tl-sur').textContent = here ? fmt(n) : '';
        el('tl-sur-of').textContent = here ? `surname bloc${n === 1 ? '' : 's'}` : '';
    }
    function paint() {
        count();
        const i = Math.min(last, Math.floor(at)), j = Math.min(last, i + 1), t = at - i;
        const fill = (f: Shape) => {
            const a = share(f.properties.slug, i), b = share(f.properties.slug, j);
            const v = a == null ? b : b == null ? a : a + (b - a) * t;
            return v == null ? 'var(--none)' : tone(v);
        };
        for (const layer of [main, manila]) layer.attr('fill', fill);
    }
    function markSelected() {
        for (const layer of [main, manila]) layer.classed('sel', f => f.properties.slug === selected).filter(f => f.properties.slug === selected).raise();
        svg.classed('has-sel', !!selected);
    }
    function showTip(e: PointerEvent, slug: string) {
        const i = Math.round(at), c = cell(slug, i), v = shareOf(c), since = change(slug, i);
        tip.innerHTML = `<b>${esc(name(slug))}</b> · ${years[i]}<br>${c && v != null ? `<strong>${pct(v)}</strong> · ${c[mode][0]} of ${c[mode][1]} ${UNIT[mode]}${since ? `<br><span>${since}</span>` : ''}` : 'No records'}${unit(slug, i) !== slug ? `<br><span>Counted with ${esc(name(unit(slug, i)))}</span>` : ''}${c?.partial ? '<br><span>Incomplete records</span>' : ''}`;
        tip.hidden = false;
        const box = tip.parentElement!.getBoundingClientRect();
        tip.style.left = `${Math.max(6, Math.min(e.clientX - box.left + 14, box.width - tip.offsetWidth - 6))}px`;
        tip.style.top = `${Math.max(6, Math.min(e.clientY - box.top + 14, box.height - tip.offsetHeight - 6))}px`;
    }

    // ---------- side panel ----------
    function renderSide() {
        const i = shown, year = years[i]!, side = el('tl-side');
        const t0 = data.totals[0]!, t9 = data.totals[last]!, of = (c: [number, number]) => pct(c[0] / c[1], 0);
        // Always visible: the middle-name half of the atlas rule finds more links where records are fuller.
        const caveat = `<p class="tl-caveat">Part of the rise comes from fuller records: ${pct(t0.middle, 0)} of ${first} winners are listed with a full middle name, ${pct(t9.middle, 0)} in ${years[last]}. Matching last names only, the national share goes from ${of(t0.last[mode])} to ${of(t9.last[mode])}.</p>`;
        const note = `<details class="tl-note"><summary>How to read this</summary>
      <p>A <b>surname bloc</b> is two or more officials elected in the same province, in the same election, who share a surname as a last or middle name. This is the <a href="/">atlas</a> rule at its default of 2+ seats, and <b>all local seats</b> gives the same numbers as the atlas for each election.</p>
      <p>The map uses one color scale for every year. The atlas colors each election against its own highest province, so its shades differ.</p>
      <p><b>Top offices</b> are governor, vice governor, representative, board member, mayor and vice mayor. Councilors are left out.</p>
      <p>A shared surname is a signal, not proof of kinship. Common surnames match by chance, and relatives with no surname in common are missed. Records start in ${first}, so many blocs are older than the timeline.</p>
      <p>The 2010 and 2013 records filed many city officials under the wrong town; most are back in place, but some councilors have no town. 2007 is missing about 100 towns. Provinces created after ${first} show their parent province until they have records of their own.</p></details>`;
        if (!selected) {
            const t = data.totals[i]!;
            const rows = provinceOptions.filter(s => unit(s, i) === s && share(s, i) != null).map(s => ({ s, v: share(s, i)!, c: cell(s, i)! })).sort((a, b) => b.v - a.v || b.c[mode][1] - a.c[mode][1]);
            const half = rows.filter(r => r.v >= .5).length;
            side.innerHTML = `<header><h2>Philippines, ${year}</h2><p>${i ? `<span>${points(national(i) - national(0))}</span> since ${first}` : 'First election on record'}</p></header>${caveat}
      <div class="stats tl-stats"><div class="stat"><b>${half}<small> of ${rows.length}</small></b><span>provinces with half or more in blocs</span></div><div class="stat"><b>${pct(t.pair[0] / t.pair[1])}</b><span>of towns where mayor and vice mayor share a surname</span></div></div>
      <div class="tl-list"><h3>Provinces, highest first</h3>${rows.map((r, n) => `<button type="button" class="tl-row" data-prov="${esc(r.s)}"><i>${n + 1}</i><span class="nm">${esc(name(r.s))}<small>${esc(regionLabel(data.provinces[r.s]!.region))}${r.c.partial ? ' · incomplete' : ''}</small></span><span class="n">${pct(r.v, 0)}</span><span class="bar"><i style="width:${Math.min(100, r.v / .85 * 100)}%;background:${tone(r.v)}"></i></span></button>`).join('')}</div>${note}`;
        } else {
            const u = unit(selected, i), c = cell(selected, i), since = change(selected, i);
            const k = mode === 'top' ? 2 : 1, own0 = data.parent[selected] ? data.provinces[selected]!.cells.findIndex(Boolean) : 0;
            const groups = (c?.groups ?? []).filter(g => g[k] > 1).sort((a, b) => b[k] - a[k] || b[1] - a[1]);
            const held = (sur: string, n: number) => cell(selected, n)?.groups.find(g => g[0] === sur)?.[k] ?? 0;
            const most = Math.max(4, ...groups.map(g => Math.max(...years.map((_y, n) => held(g[0], n)))));
            side.innerHTML = `<header><button type="button" class="tl-back" data-prov="">← Whole country</button><h2>${esc(name(selected))}, ${year}</h2>
      ${since ? `<p><span>${since}</span></p>` : c ? '' : '<p>No records for this election.</p>'}
      ${own0 > 0 ? `<p class="mute">Its own records start in ${years[own0]}. Earlier elections show ${esc(name(data.parent[selected]!))}, which it was part of.</p>` : ''}${c?.partial ? '<p class="mute">Records for this election are incomplete.</p>' : ''}</header>${caveat}
      <div class="tl-list"><h3>${groups.length} surname bloc${groups.length === 1 ? '' : 's'} in ${year}</h3>
      ${groups.length ? `<div class="tl-grid"><span></span>${years.map((y, n) => `<b${n === i ? ' class="now"' : ''}>’${String(y).slice(2)}</b>`).join('')}${groups.slice(0, 25).map(g => `<a href="/search?q=${encodeURIComponent(g[0])}" title="Search officials named ${esc(title(g[0]))}">${esc(title(g[0]))}</a>${years.map((y, n) => { const x = held(g[0], n); return `<i${n === i ? ' class="now"' : ''} title="${esc(title(g[0]))}, ${y}: ${x ? `${x} ${UNIT[mode]}` : 'none on record'}" style="--a:${x ? Math.round(20 + 80 * x / most) : 0}%">${x || '·'}</i>`; }).join('')}`).join('')}</div><p class="mute tl-small">Number of ${UNIT[mode]} each surname holds per election. A dot means none on record.${groups.length > 25 ? ` Showing the 25 largest of ${groups.length}.` : ''}</p>` : `<p class="mute">No surname holds two or more ${UNIT[mode]}.</p>`}
      <p><a class="tl-link" href="/province/${esc(u)}?year=${year}">All ${year} results in ${esc(name(u))}</a></p></div>${note}`;
        }
    }

    // ---------- strip ----------
    function layoutStrip() {
        const w = scroller.clientWidth, h = track.clientHeight || 120;
        step = Math.max(110, Math.min(170, w / 4.5));
        track.style.width = `${w + step * last}px`;
        const x = (i: number) => w / 2 + step * i;
        track.querySelectorAll<HTMLElement>('.tl-stop').forEach((b, i) => {
            b.style.left = `${x(i) - step / 2}px`; b.style.width = `${step}px`;
            const v = selected ? share(selected, i) : national(i);
            b.querySelector('span')!.textContent = pct(v, 0);
            b.setAttribute('aria-label', `${years[i]}: ${pct(v)} of ${UNIT[mode]} in surname blocs`);
        });
        const series = (f: (i: number) => number | null) => years.map((_y, i) => ({ i, v: f(i) })).filter((p): p is { i: number; v: number } => p.v != null);
        const country = series(national), own = selected ? series(i => share(selected, i)) : country;
        const y = d3.scaleLinear([0, Math.max(.36, d3.max([...country, ...own], p => p.v)!)], [h - 26, 24]);
        const line = d3.line<{ i: number; v: number }>(p => x(p.i), p => y(p.v)), area = d3.area<{ i: number; v: number }>(p => x(p.i), h - 26, p => y(p.v));
        const base = h - 26;
        d3.select('#tl-chart').attr('width', w + step * last).attr('height', h).html(`<defs><linearGradient id="tl-g" gradientUnits="userSpaceOnUse" x1="${x(0)}" x2="${x(last)}" y1="0" y2="0">${own.map(p => `<stop offset="${p.i / last}" stop-color="${tone(p.v)}"/>`).join('')}</linearGradient></defs>
      <line class="base" x1="${x(0) - step / 2}" x2="${x(last) + step / 2}" y1="${base}" y2="${base}"/>
      <path d="${area(own)}" fill="url(#tl-g)" opacity=".22"/>${selected ? `<path class="ref" d="${line(country)}"/>` : ''}<path class="line" d="${line(own)}" stroke="url(#tl-g)"/>
      ${own.map(p => `<circle cx="${x(p.i)}" cy="${y(p.v)}" r="5" fill="${tone(p.v)}"/>`).join('')}`);
        track.querySelectorAll<HTMLElement>('.tl-stop span').forEach((s, i) => { const p = own.find(q => q.i === i); s.style.top = `${(p ? y(p.v) : base) - 24}px`; });
        el('tl-key').innerHTML = selected ? `<span><i></i>${esc(name(selected))}</span><span><i class="ref"></i>Philippines</span>` : `<span>Share of ${UNIT[mode]} held by surname blocs</span>`;
        scroller.scrollLeft = at * step;
    }

    /** Move to a position on the strip. Colors follow continuously, text switches at the nearest election. */
    function go(p: number, scroll = true) {
        at = Math.max(0, Math.min(last, p));
        if (scroll) scroller.scrollLeft = at * step;
        paint();
        const i = Math.round(at);
        if (i === shown) return;
        shown = i;
        el('tl-year').textContent = String(years[i]);
        track.querySelectorAll('.tl-stop').forEach((b, n) => b.setAttribute('aria-current', String(n === i)));
        tip.hidden = true;
        const keep = el('tl-side').scrollTop;
        renderSide();
        el('tl-side').scrollTop = keep;
    }
    function syncUrl() {
        if (location.pathname !== '/timeline') return;
        const q = new URLSearchParams();
        if (shown) q.set('year', String(years[shown]));
        if (selected) q.set('province', selected);
        if (mode === 'top') q.set('seats', 'top');
        history.replaceState(null, '', '/timeline' + (q.size ? `?${q}` : ''));
    }
    function rested() {
        syncUrl();
        el('tl-live').textContent = `${years[shown]}: ${pct(selected ? share(selected, shown) : national(shown))} of ${UNIT[mode]} held by surname blocs${selected ? ` in ${name(selected)}` : ''}, ${fmt(blocs(selected, shown))} surname blocs`;
    }
    function playLabel() {
        play.querySelector('path')!.setAttribute('d', playing ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M8 5v14l11-7z');
        play.querySelector('span')!.textContent = playing ? 'Pause' : at >= last ? 'Replay' : 'Play';
        scroller.classList.toggle('free', playing);
    }
    function stop() {
        if (!playing) return;
        playing = false; cancelAnimationFrame(frame); playLabel();
    }
    function animate(to: number, duration: number, done: () => void) {
        cancelAnimationFrame(frame);
        const from = at, t0 = performance.now();
        const tick = (now: number) => {
            const t = calm.matches ? 1 : Math.min(1, Math.max(0, (now - t0) / duration));
            go(from + (to - from) * d3.easeCubicInOut(t));
            if (t < 1) frame = requestAnimationFrame(tick); else done();
        };
        frame = requestAnimationFrame(tick);
    }
    /** Runs at a steady speed without resting on elections, and loops until paused. */
    function start() {
        if (at >= last - .01) go(0);
        playing = true; playLabel();
        let before = performance.now(), since = 0;
        const tick = (now: number) => {
            const dt = Math.max(0, Math.min(100, now - before)); // a hidden tab resumes where it left off
            before = now;
            if (calm.matches) { // reduced motion: switch elections instead of sliding
                since += dt;
                if (since >= MOVE) { since = 0; go(Math.round(at) >= last ? 0 : Math.round(at) + 1); }
            } else if (at >= last) {
                animate(0, REWIND, () => { before = performance.now(); frame = requestAnimationFrame(tick); });
                return;
            } else go(at + dt / MOVE);
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
    }
    /** Glide to one election from a click or key. */
    function jump(i: number) {
        stop();
        scroller.classList.add('free');
        animate(Math.max(0, Math.min(last, i)), 450, () => { scroller.classList.remove('free'); playLabel(); rested(); });
    }
    function select(slug: string) {
        selected = slug;
        el<HTMLSelectElement>('tl-prov').value = slug;
        markSelected(); count(); layoutStrip(); renderSide(); el('tl-side').scrollTop = 0; syncUrl();
    }
    function setMode(m: Mode) {
        mode = m;
        root.querySelectorAll<HTMLButtonElement>('#tl-mode button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset['mode'] === m)));
        el('tl-legend-t').textContent = `Share of ${UNIT[m]} held by surname blocs`;
    }
    function retheme() {
        const stops = RAMP[isLight() ? 'light' : 'dark'];
        color = d3.interpolateRgbBasis(stops);
        el('tl-ramp').style.background = `linear-gradient(90deg, ${d3.range(0, 1.01, .1).map(t => color(t)).join(',')})`;
    }

    // ---------- events ----------
    play.addEventListener('click', () => { if (playing) { stop(); jump(Math.round(at)); } else start(); });
    root.querySelector('#tl-mode')!.addEventListener('click', e => { const m = (e.target as HTMLElement).closest('button')?.dataset['mode'] as Mode | undefined; if (m) { setMode(m); layoutStrip(); paint(); renderSide(); syncUrl(); } });
    el('tl-prov').addEventListener('change', e => select((e.target as HTMLSelectElement).value));
    el('tl-side').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-prov]'); if (b) select(b.dataset['prov']!); });
    scroller.addEventListener('scroll', () => {
        if (playing || scroller.classList.contains('free') && !dragging) return; // moved by our own animation
        go(scroller.scrollLeft / step, false);
        playLabel();
        clearTimeout(settle); settle = window.setTimeout(rested, 180);
    });
    // A vertical wheel moves the strip sideways; one notch is one election.
    let wheelAt = 0;
    scroller.addEventListener('wheel', e => {
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { stop(); return; }
        e.preventDefault();
        if (e.timeStamp - wheelAt < 260 || Math.abs(e.deltaY) < 4) return;
        wheelAt = e.timeStamp; jump(Math.round(at) + Math.sign(e.deltaY));
    }, { passive: false });
    // Mouse drag; touch uses native scrolling.
    let dragging = false, dragX = 0, dragFrom = 0, moved = false;
    scroller.addEventListener('pointerdown', e => { moved = false; if (e.pointerType !== 'mouse') { cancelAnimationFrame(frame); stop(); scroller.classList.remove('free'); return; } if (e.button) return; cancelAnimationFrame(frame); stop(); dragging = true; dragX = e.clientX; dragFrom = scroller.scrollLeft; scroller.classList.add('free'); });
    const onMove = (e: PointerEvent) => { if (!dragging) return; if (Math.abs(e.clientX - dragX) > 4) moved = true; scroller.scrollLeft = dragFrom - (e.clientX - dragX); };
    const onUp = () => { if (!dragging) return; dragging = false; jump(Math.round(at)); };
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
    track.addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('.tl-stop'); if (b && !moved) jump(Number(b.dataset['i'])); });
    const onKey = (e: KeyboardEvent) => {
        if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('input,select,textarea')) return;
        const to = { ArrowRight: Math.round(at) + 1, ArrowLeft: Math.round(at) - 1, Home: 0, End: last }[e.key];
        if (to != null) { e.preventDefault(); jump(to); }
        else if (e.key === ' ' && !(e.target as HTMLElement).closest('button,a,summary')) { e.preventDefault(); play.click(); }
    };
    window.addEventListener('keydown', onKey);
    const onTheme = () => { retheme(); layoutStrip(); paint(); renderSide(); };
    window.addEventListener('themechange', onTheme);
    const sizes = new ResizeObserver(() => { layoutMap(); layoutStrip(); });

    setMode(mode); retheme();
    el<HTMLSelectElement>('tl-prov').value = selected;
    layoutMap(); layoutStrip(); go(at); markSelected(); playLabel();
    sizes.observe(svg.node()!); sizes.observe(scroller);

    return () => {
        playing = false; cancelAnimationFrame(frame); clearTimeout(settle); sizes.disconnect();
        window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp);
        window.removeEventListener('keydown', onKey); window.removeEventListener('themechange', onTheme);
    };
}
