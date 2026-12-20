/**
 * macOS AirPlay for the song that is playing.
 *
 * One click opens the system picker. Pick one or more speakers and they play
 * along; this Mac keeps playing through Zeta's own player throughout. The
 * native player is only the copy those speakers receive: it stays muted until
 * a speaker is in use and is kept slightly ahead to cover AirPlay's buffer.
 * Closing the picker without choosing a speaker, or the speaker dropping off,
 * stops the copy. Other platforms get no control at all.
 */
import { client } from "$lib/ephaptic";
import { onAirPlay } from "$lib/mpris";

export interface AirPlayState {
    active: boolean;
    /** Sound is leaving this Mac for an AirPlay receiver. */
    external: boolean;
    status: "playing" | "paused" | "waiting";
    position: number;
    duration: number;
    /** Speakers besides this Mac are in the group. */
    grouped: boolean;
    error: string | null;
}

export const airplay = $state<AirPlayState>({
    active: false,
    external: false,
    status: "paused",
    position: 0,
    duration: 0,
    grouped: false,
    error: null,
});

let available: boolean | null = null;

export function airplaySupported(): boolean {
    if (available !== null) return available;
    available = typeof document !== "undefined" && document.documentElement.dataset.os === "mac";
    return available;
}

export async function openAirPlayPicker(anchor?: { x: number; y: number; width: number; height: number }): Promise<void> {
    if (!airplaySupported()) return;
    airplay.error = null;
    // Opening the picker is what opts this song into the native player. Until
    // the user picks a receiver, Zeta's own audio keeps playing.
    airplay.active = true;
    try {
        await client.airplayShowPicker(anchor);
    } catch (err) {
        airplay.active = false;
        airplay.error = err instanceof Error ? err.message : "AirPlay couldn't be opened.";
    }
}

/** Share the song already playing and start the speaker copy from it. */
export async function handoffToAirPlay(
    audio: { data?: Uint8Array; mimetype?: string; url?: string },
    position: number,
    volume: number,
    paused: boolean,
): Promise<void> {
    if (!airplaySupported()) return;
    airplay.error = null;
    try {
        const url = audio.url && /^https?:/i.test(audio.url)
            ? audio.url
            : await client.airplayShare(audio.data ? $state.snapshot(audio.data) : new Uint8Array(), audio.mimetype ?? "audio/mp4");
        await client.airplayLoad(url, position, volume, paused);
    } catch (err) {
        airplay.active = false;
        airplay.error = err instanceof Error ? err.message : "AirPlay couldn't play this song.";
    }
}

export async function airplaySetPaused(paused: boolean): Promise<void> {
    if (!airplay.active) return;
    await client.airplayTransport(paused ? "pause" : "play").catch(() => {});
}

export async function airplaySeek(seconds: number): Promise<void> {
    if (!airplay.active) return;
    airplay.position = seconds;
    await client.airplayTransport("seek", seconds).catch(() => {});
}

export async function airplaySetVolume(volume: number): Promise<void> {
    if (!airplay.active) return;
    await client.airplayTransport("volume", volume).catch(() => {});
}

export async function stopAirPlay(): Promise<number> {
    const position = airplay.position;
    airplay.active = false;
    airplay.external = false;
    airplay.grouped = false;
    try {
        await client.airplayStop();
    } catch {
        /* the local player still resumes */
    }
    return position;
}

/** How long a route has to appear after the picker closes before we give up on it. */
const ROUTE_GRACE_MS = 2500;
let pickerCloseTimer: ReturnType<typeof setTimeout> | undefined;

if (typeof window !== "undefined") {
    onAirPlay((event) => {
        if (event.type === "ended") {
            airplay.status = "paused";
            return;
        }
        if (event.type === "error") {
            airplay.error = event.message ?? "AirPlay stopped unexpectedly.";
            return;
        }
        if (event.type === "picker") {
            clearTimeout(pickerCloseTimer);
            // Closed without choosing a speaker: stop the muted copy instead of
            // leaving it running in the background.
            if (event.open === false && airplay.active) {
                pickerCloseTimer = setTimeout(() => {
                    if (airplay.active && !airplay.external) void stopAirPlay();
                }, ROUTE_GRACE_MS);
            }
            return;
        }
        if (event.type !== "state") return;
        // `active` is the renderer's choice (picker opened / AirPlay stopped);
        // the helper only reports the route and playback.
        const wasExternal = airplay.external;
        airplay.external = !!event.external;
        airplay.status = event.status ?? "paused";
        airplay.position = event.position ?? airplay.position;
        airplay.duration = event.duration ?? airplay.duration;
        airplay.grouped = !!event.external;
        airplay.error = event.error ?? null;
        // The speaker went away (switched off, or unticked in the menu bar).
        if (wasExternal && !airplay.external && airplay.active) void stopAirPlay();
    });
}
