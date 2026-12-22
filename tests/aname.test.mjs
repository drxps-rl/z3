import test from 'node:test';
import assert from 'node:assert/strict';
import { anameCatalogUrl, anameLink, parseAnamePage } from '../src/lib/aname.ts';

const anime = { format: 'TV', query: '', page: 1 };
const movie = { format: 'Movie', query: '  A & B #1?  ', page: 2 };

test('Aname catalogue and browser fallback retain format, encoded search and page', () => {
    assert.equal(anameCatalogUrl(anime), 'https://aname.c00l.site/api/catalog?format=TV');
    assert.equal(anameLink(movie), 'https://aname.c00l.site/discover?format=Movie&q=A+%26+B+%231%3F&page=2');
    assert.equal(new URL(anameCatalogUrl(movie)).search, new URL(anameLink(movie)).search);
    assert.equal(anameLink('CSi9oF8YudfHuKvod'), 'https://aname.c00l.site/anime/CSi9oF8YudfHuKvod');
});

test('native routes never accept arbitrary destinations or invalid filters', () => {
    for (const target of ['', '../watch', 'https://example.org', '//example.org', 'id?x', { ...anime, page: 0 }, { ...anime, format: 'Other' }]) {
        assert.throws(() => anameLink(target));
    }
    assert.throws(() => anameCatalogUrl({ ...anime, query: null }));
});

test('only unique, non-adult titles for the requested collection reach the grid', () => {
    const item = {
        id: 'a_1', format: 'TV', title: ' Frieren ', year: 2023, episodes: 28,
        image: 'https://s4.anilist.co/poster.jpg', available: { sub: 28, dub: 0 },
    };
    const items = [item, item, null, { ...item, id: 'b', format: 'Movie' }, { ...item, id: 'c', isAdult: true },
        { ...item, id: '../escape' }, { ...item, id: 'd', title: ' ' }];
    assert.deepEqual(parseAnamePage({ items, hasMore: true }, 'TV'), {
        items: [{ id: 'a_1', title: 'Frieren', image: item.image, year: 2023, episodes: 28, duration: 0, sub: true, dub: false }],
        hasMore: true,
    });
});

test('bad responses fail separately from empty searches; untrusted images are omitted', () => {
    assert.throws(() => parseAnamePage({ error: 'offline' }, 'Movie'));
    assert.deepEqual(parseAnamePage({ items: [] }, 'Movie'), { items: [], hasMore: false });
    for (const image of ['not a URL', 'http://s4.anilist.co/x', 'https://s4.anilist.co.evil.test/x', 'blob:https://s4.anilist.co/poster']) {
        const item = { id: 'b', title: 'Spirited Away', format: 'Movie', image, duration: 124 };
        const result = parseAnamePage({ items: [item] }, 'Movie').items[0];
        assert.equal(result.image, '');
        assert.equal(result.duration, 124);
    }
});
