<script lang="ts">
    /**
     * macOS-only AirPlay control. Same icon button as the rest of the player;
     * hidden everywhere else, because the system picker doesn't exist there.
     */
    import { airplay, airplaySupported, openAirPlayPicker } from "$lib/state/airplay.svelte";

    let { disabled = false }: { disabled?: boolean } = $props();
    const mac = airplaySupported();
</script>

{#if mac}
    <button
        class="icon-btn sm"
        class:on={airplay.grouped}
        type="button"
        title={airplay.error ?? "AirPlay"}
        aria-label="AirPlay"
        aria-pressed={airplay.grouped}
        {disabled}
        onclick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            // AppKit positions windows in points (CSS pixels at 100% zoom, not
            // device pixels) with the origin at the bottom-left of the screen.
            // The title bar is hidden, so the page starts at the window's top.
            const zoom = window.outerWidth / window.innerWidth || 1;
            const left = window.screenX + rect.left * zoom;
            const bottom = window.screenY + rect.bottom * zoom;
            void openAirPlayPicker({
                x: left,
                y: window.screen.height - bottom,
                width: rect.width * zoom,
                height: rect.height * zoom,
            });
        }}
    >
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 15.5a8 8 0 0 1 12 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            <path d="M8.8 18.2a4.2 4.2 0 0 1 6.4 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            <path d="M12 21.2 14.2 18.4h-4.4Z" fill="currentColor" />
            <rect x="3" y="3" width="18" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2" />
        </svg>
    </button>
{/if}
