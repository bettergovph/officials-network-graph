import './styles.css';
import { province, town } from './views/places';
import { person } from './views/person';
import { search } from './views/search';
import { national } from './views/national';
import { officials } from './views/officials';
import { regional } from './views/regional';
import { about } from './views/about';
import { developers } from './views/developers';
import { mountDynasties } from './views/dynasties';
import { timeline } from './views/timeline';

type View = (root: HTMLElement, params: string[], query: URLSearchParams) => void | (() => void) | Promise<void | (() => void)>;
const routes: { pattern: RegExp; view: View; nav?: string }[] = [
    { pattern: /^\/$/, view: root => mountDynasties(root, 'atlas'), nav: 'dynasties' },
    { pattern: /^\/(atlas|network|ledger)\/?$/, view: (root, [d]) => mountDynasties(root, d as 'atlas' | 'network' | 'ledger'), nav: 'dynasties' },
    { pattern: /^\/(?:regional|map|regions)\/?$/, view: (root, _p, q) => regional(root, q), nav: 'regional' },
    { pattern: /^\/national(?:\/(\d{4}))?\/?$/, view: (root, [y]) => national(root, y), nav: 'national' },
    { pattern: /^\/region\/([^/]+)\/?$/, view: (root, [s]) => regional(root, new URLSearchParams({ open: s! })), nav: 'regional' },
    { pattern: /^\/province\/([^/]+)\/?$/, view: (root, [s], q) => province(root, s!, q), nav: 'regional' },
    { pattern: /^\/province\/([^/]+)\/([^/]+)\/?$/, view: (root, [s, c], q) => town(root, s!, c!, q), nav: 'regional' },
    { pattern: /^\/person\/([^/]+)\/([^/]+)\/?$/, view: (root, [s, id]) => person(root, s!, id!), nav: 'officials' },
    { pattern: /^\/(?:officials|people)\/?$/, view: (root, _p, q) => officials(root, q), nav: 'officials' },
    { pattern: /^\/search\/?$/, view: (root, _p, q) => search(root, q), nav: 'officials' },
    { pattern: /^\/dynasties\/?$/, view: root => mountDynasties(root), nav: 'dynasties' },
    { pattern: /^\/timeline\/?$/, view: (root, _p, q) => timeline(root, q), nav: 'timeline' },
    { pattern: /^\/about\/?$/, view: root => about(root), nav: 'about' },
    { pattern: /^\/(?:developers|api-docs)\/?$/, view: root => developers(root), nav: 'developers' },
];

const view = document.getElementById('view')!;
let cleanup: (() => void) | null = null;

async function render() {
    const path = location.pathname.replace(/\/+$/, '') || '/';
    lastPath = location.pathname;
    const query = new URLSearchParams(location.search);
    if (cleanup) { cleanup(); cleanup = null; }
    document.body.classList.toggle('full', ['/', '/dynasties', '/atlas', '/network', '/ledger', '/timeline'].includes(path));
    for (const r of routes) {
        const m = path.match(r.pattern);
        if (!m) continue;
        document.querySelectorAll<HTMLAnchorElement>('nav.topnav a').forEach(a => a.setAttribute('aria-current', String(a.dataset['nav'] === r.nav)));
        const result = await r.view(view, m.slice(1) as string[], query);
        if (typeof result === 'function') cleanup = result;
        const h1 = view.querySelector('.page h1, .tl h1')?.textContent?.trim();
        document.title = h1 && r.nav !== 'dynasties' ? `${h1} · Dynasties by BetterGov.ph` : 'Dynasties by BetterGov.ph: the political map of the Philippines';
        if (!location.hash) view.scrollTop = 0;
        return;
    }
    view.innerHTML = `<div class="page"><div class="empty"><b>Page not found</b><a href="/regional">Back to the regions</a></div></div>`;
}

document.addEventListener('click', e => {
    const a = (e.target as HTMLElement).closest('a');
    if (!a || a.target === '_blank' || a.origin !== location.origin || e.metaKey || e.ctrlKey || e.shiftKey || a.hasAttribute('download') || (a.getAttribute('href') ?? '').startsWith('#')) return;
    e.preventDefault();
    if (a.href !== location.href) history.pushState(null, '', a.href);
    render();
});
const DYN = /^\/(?:dynasties|atlas|network|ledger)?$/;
let lastPath = '';
window.addEventListener('popstate', () => {
    // Inside a dynasty view, a history step that only changes the query is a scope change: apply it in place.
    if (cleanup && DYN.test(lastPath) && lastPath === location.pathname) { window.dispatchEvent(new Event('dyn:popstate')); return; }
    render();
});

// Theme: dark by default, remembered per browser. Views that paint with canvas or Leaflet listen for 'themechange'.
const themeBtn = document.getElementById('theme') as HTMLButtonElement;
function applyTheme(t: 'dark' | 'light') {
    if (t === 'light') document.documentElement.dataset['theme'] = 'light'; else delete document.documentElement.dataset['theme'];
    themeBtn.textContent = t === 'light' ? '☀' : '☾';
    try { localStorage.setItem('theme', t); } catch { /* ignore */ }
    window.dispatchEvent(new Event('themechange'));
}
let storedTheme: string | null = null;
try { storedTheme = localStorage.getItem('theme'); } catch { /* ignore */ }
applyTheme(storedTheme === 'light' ? 'light' : 'dark');
themeBtn.addEventListener('click', () => applyTheme(document.documentElement.dataset['theme'] === 'light' ? 'dark' : 'light'));

// Mobile menu: the nav, search and theme toggle fold behind a hamburger below 900px.
const menuBtn = document.getElementById('menu') as HTMLButtonElement;
const setMenu = (open: boolean) => { document.body.classList.toggle('nav-open', open); menuBtn.setAttribute('aria-expanded', String(open)); };
menuBtn.addEventListener('click', () => setMenu(!document.body.classList.contains('nav-open')));
document.querySelector('nav.topnav')!.addEventListener('click', e => { if ((e.target as HTMLElement).closest('a')) setMenu(false); });
window.addEventListener('resize', () => { if (window.innerWidth > 900) setMenu(false); });

const form = document.getElementById('topsearch') as HTMLFormElement;
form.addEventListener('submit', e => {
    e.preventDefault();
    const q = (form.querySelector('input') as HTMLInputElement).value.trim();
    history.pushState(null, '', `/search?q=${encodeURIComponent(q)}`);
    setMenu(false);
    render();
});

render();
