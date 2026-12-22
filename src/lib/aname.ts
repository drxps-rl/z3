// Use the same public catalogue as Aname's /discover page. Playback and
// sign-in stay on Aname. Neither native bridge accepts a URL from the UI.
const origin = 'https://aname.c00l.site';
const titleId = /^[a-zA-Z0-9_-]{1,80}$/;

export type AnameQuery = { format: 'TV' | 'Movie'; query: string; page: number };
export type AnameTitle = {
    id: string;
    title: string;
    image: string;
    year: number;
    episodes: number;
    duration: number;
    sub: boolean;
    dub: boolean;
};
export type AnamePage = { items: AnameTitle[]; hasMore: boolean };

function catalogParams({ format, query, page }: AnameQuery) {
    if ((format !== 'TV' && format !== 'Movie') || typeof query !== 'string' || !Number.isSafeInteger(page) || page < 1) {
        throw new Error('Invalid Aname search.');
    }
    const params = new URLSearchParams({ format });
    if (query.trim()) params.set('q', query.trim().slice(0, 120));
    if (page > 1) params.set('page', String(page));
    return params;
}

export function anameCatalogUrl(search: AnameQuery) {
    return `${origin}/api/catalog?${catalogParams(search)}`;
}

export function anameLink(target: string | AnameQuery) {
    if (typeof target !== 'string') return `${origin}/discover?${catalogParams(target)}`;
    if (!titleId.test(target)) throw new Error('Invalid Aname title.');
    return `${origin}/anime/${target}`;
}

function poster(value: unknown) {
    if (typeof value !== 'string' || !URL.canParse(value)) return '';
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return '';
    if (![origin, 'https://s4.anilist.co', 'https://cdn.myanimelist.net'].includes(url.origin)) return '';
    return url.href;
}

function positive(value: unknown) {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

export function parseAnamePage(data: unknown, format: AnameQuery['format']): AnamePage {
    if (!data || typeof data !== 'object' || !('items' in data) || !Array.isArray(data.items)) {
        throw new Error('Aname returned an invalid catalogue.');
    }
    const titles = new Map<string, AnameTitle>();
    for (const entry of data.items) {
        if (!entry || entry.format !== format || entry.isAdult === true || typeof entry.id !== 'string' || !titleId.test(entry.id)) continue;
        if (typeof entry.title !== 'string' || !entry.title.trim()) continue;
        titles.set(entry.id, {
            id: entry.id, title: entry.title.trim(), image: poster(entry.image),
            year: positive(entry.year), episodes: positive(entry.episodes), duration: positive(entry.duration),
            sub: positive(entry.available?.sub) > 0, dub: positive(entry.available?.dub) > 0,
        });
    }
    return { items: [...titles.values()], hasMore: 'hasMore' in data && data.hasMore === true };
}
