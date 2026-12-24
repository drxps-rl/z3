<script lang="ts">
    import { client } from '$lib/ephaptic';
    import { isAndroid } from '$lib/platform';
    import type { AnamePage, AnameQuery, AnameTitle } from '$lib/aname';
    import { toasts } from '$lib/state/toast.svelte';
    import Icon from './Icon.svelte';
    import TitleBar from './TitleBar.svelte';

    let { format }: { format: AnameQuery['format'] } = $props();
    const movies = $derived(format === 'Movie');
    const name = $derived(movies ? 'Anime films' : 'Anime');
    let main: HTMLElement;
    let input = $state('');
    let page = $state(1);
    let retry = $state(0);
    let result = $state.raw<AnamePage>();
    let failed = $state(false);
    const search: AnameQuery = $derived({ format, query: input.trim(), page });

    $effect(() => {
        const request = search;
        // Retry the same query even if neither the text nor the page changed.
        void retry;
        let current = true;
        result = undefined;
        failed = false;
        main.scrollTop = 0;
        const timer = setTimeout(async () => {
            try {
                const response = await client.anameCatalog(request);
                if (current) result = response;
            } catch {
                if (current) failed = true;
            }
        }, request.query && request.page === 1 ? 350 : 0);
        return () => {
            current = false;
            clearTimeout(timer);
        };
    });

    async function open(target: string | AnameQuery) {
        try {
            await client.openAname(target);
        } catch {
            toasts.error('Could not open Aname. Check your default browser and try again.');
        }
    }

    function audio(item: AnameTitle) {
        return item.sub && item.dub ? 'Sub & Dub' : item.sub ? 'Sub' : item.dub ? 'Dub' : '';
    }

    function details(item: AnameTitle) {
        const length = movies
            ? item.duration && `${item.duration} min`
            : item.episodes && `${item.episodes} ${item.episodes === 1 ? 'episode' : 'episodes'}`;
        return [item.year, length].filter(Boolean).join(' · ');
    }
</script>

<svelte:head><title>{name} – Zeta</title></svelte:head>

{#if !isAndroid}<TitleBar />{/if}
<main bind:this={main} class:movies>
    <div class="page">
        <nav aria-label="Media">
            <a href="/" class="btn btn-ghost"><Icon name="arrow-left" />Home</a>
            {#if movies}
                <a class="btn" href="/watch/anime"><Icon name="sparkles" />Series</a>
            {:else}
                <a class="btn" href="/watch/anime/films"><Icon name="clapperboard" />Films</a>
            {/if}
        </nav>

        <header>
            <div>
                <h1 class="page-title">{name}</h1>
                <button class="source" onclick={() => open(search)}>
                    {movies ? 'Films' : 'TV series'} on Aname <Icon name="external-link" size={15} />
                </button>
            </div>
            <label>
                <Icon name="search" size={19} />
                <input class="input" type="search" placeholder={movies ? 'Search anime films' : 'Search anime series'}
                    aria-label={movies ? 'Search anime films' : 'Search anime series'} maxlength="120" autocomplete="off"
                    bind:value={input} oninput={() => page = 1} />
            </label>
        </header>

        {#if failed}
            <div class="notice" role="alert">
                <h2>Can’t load the Aname catalogue</h2>
                <p>Check your connection or open the search in your browser.</p>
                <div class="actions">
                    <button class="btn" onclick={() => retry++}><Icon name="refresh-cw" />Retry</button>
                    <button class="btn btn-primary" onclick={() => open(search)}>Open on Aname <Icon name="external-link" /></button>
                </div>
            </div>
        {:else if !result}
            <div class="grid" aria-label="Loading titles" aria-busy="true">
                {#each Array(12) as _}<div class="poster skeleton"></div>{/each}
            </div>
        {:else if !result.items.length}
            <div class="notice" role="status">
                <h2>{search.query ? `No matches for “${search.query}”` : 'No titles on this page'}</h2>
                <button class="btn" onclick={() => { input = ''; page = 1; retry++; }}>Browse all {name.toLowerCase()}</button>
            </div>
        {:else}
            <div class="grid" aria-label={name}>
                {#each result.items as item (item.id)}
                    <button class="title" onclick={() => open(item.id)} title={`Open ${item.title} on Aname`}
                        aria-label={[item.title, details(item), audio(item), 'Open on Aname'].filter(Boolean).join(', ')}>
                        <span class="poster">
                            <Icon name={movies ? 'clapperboard' : 'sparkles'} size={36} />
                            {#if item.image}
                                <img loading="lazy" src={item.image} alt="" referrerpolicy="no-referrer"
                                    onerror={(event) => event.currentTarget.classList.add('missing')} />
                            {/if}
                            {#if item.sub || item.dub}
                                <span class="audio">{audio(item)}</span>
                            {/if}
                            <span class="external"><Icon name="external-link" size={19} /></span>
                        </span>
                        <strong>{item.title}</strong>
                        <span class="details">{details(item)}</span>
                    </button>
                {/each}
            </div>
        {/if}
        {#if page > 1 || result?.hasMore}
            <div class="pager">
                <button class="btn" disabled={page === 1} onclick={() => page--}><Icon name="chevron-left" />Previous</button>
                <span aria-live="polite">Page {page}</span>
                <button class="btn" disabled={!result?.hasMore} onclick={() => page++}>Next<Icon name="chevron-right" /></button>
            </div>
        {/if}
    </div>
</main>

<style>
    main {
        --tint: #f694cf;
        position: absolute;
        inset: var(--titlebar-h) 0 0;
        overflow-y: auto;
        padding-bottom: env(safe-area-inset-bottom, 0px);
        background: radial-gradient(ellipse 70% 420px at 15% 0%, color-mix(in srgb, var(--tint) 11%, transparent), transparent);
    }
    main.movies { --tint: #ffac8c; }
    :global(:root.lite) main { --tint: var(--text); }
    nav, header, .source, .pager, .actions { display: flex; align-items: center; }
    nav, header { justify-content: space-between; }
    nav { margin: 8px 0 28px -14px; }
    .btn { min-height: 44px; }
    header { gap: 16px; margin-bottom: 20px; }
    .source { gap: 8px; color: var(--tint); min-height: 44px; font-weight: 550; }
    .source:hover { text-decoration: underline; }
    label { position: relative; width: min(42%, 390px); color: var(--text-2); }
    label :global(svg) { position: absolute; left: 16px; top: 14px; pointer-events: none; }
    .input { height: 48px; padding-left: 46px; border-radius: var(--r-full); }
    .input::placeholder { color: var(--text-2); }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(166px, 1fr)); gap: 28px 18px; }
    .title { display: flex; flex-direction: column; text-align: left; border-radius: var(--r-md); min-width: 0; }
    .poster {
        position: relative;
        width: 100%;
        aspect-ratio: 2 / 3;
        border-radius: var(--r-md);
        overflow: hidden;
        display: grid;
        place-items: center;
        color: var(--text-3);
        background-color: var(--surface-2);
    }
    img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transition: transform 0.3s var(--ease-out); }
    img:global(.missing) { display: none; }
    .audio, .external { position: absolute; background: rgb(7 6 11 / 85%); color: white; }
    .audio { left: 9px; bottom: 9px; padding: 4px 8px; font-size: 11px; font-weight: 650; border-radius: var(--r-xs); }
    .external { right: 9px; top: 9px; border-radius: 50%; padding: 9px; display: grid; opacity: 0; transition: opacity 0.2s; }
    .title:is(:hover, :focus-visible) .external { opacity: 1; }
    .title:is(:hover, :focus-visible) img { transform: scale(1.04); }
    .title:is(:hover, :focus-visible) strong { color: var(--tint); }
    strong { margin: 11px 0 3px; font: 700 15px/1.4 var(--font-display); overflow-wrap: anywhere; }
    .details, .notice p, .pager { color: var(--text-2); }
    .details { font-size: 13px; }
    .notice { text-align: center; padding: 64px 0; display: grid; justify-items: center; gap: 16px; overflow-wrap: anywhere; }
    .pager, .actions { justify-content: center; flex-wrap: wrap; gap: 12px; }
    .pager { margin-top: 40px; }
    .pager .btn { color: var(--text); }
    @media (max-width: 640px) {
        .page { padding-inline: 18px; }
        nav { margin-block: 4px 20px; }
        header { flex-direction: column; align-items: stretch; gap: 8px; }
        label { width: 100%; }
        .grid { grid-template-columns: repeat(auto-fill, minmax(135px, 1fr)); gap: 20px 12px; }
        .btn { padding-inline: 12px; }
        .pager { gap: 8px; }
    }
</style>
