/**
 * macOS AirPlay for the current song.
 *
 * AVRoutePickerView only routes audio that an AVPlayer is playing, and Zeta's
 * audible player is a Chromium <audio> element. This helper plays the same URL
 * through a small AVPlayer (electron/lib/airplay.swift) and opens the system
 * AirPlay picker against that player. The renderer keeps Zeta's own <audio>
 * paused and in sync while the route is external, then takes the song back
 * when AirPlay disconnects.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import { createServer, type Server } from 'http';
import { createInterface } from 'readline';
import { existsSync } from 'fs';
import { chmod, mkdir } from 'fs/promises';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

export interface AirPlayState {
    active: boolean;
    status: 'playing' | 'paused' | 'waiting';
    external: boolean;
    position: number;
    duration: number;
    volume: number;
    loaded: boolean;
    error?: string;
}

type AirPlayEvent =
    | { type: 'ready' }
    | { type: 'ended' }
    | { type: 'picker'; open: boolean }
    | ({ type: 'state' } & AirPlayState)
    | { type: 'error'; message: string };

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, 'airplay.swift');

let child: ChildProcessWithoutNullStreams | null = null;
let starting: Promise<void> | null = null;
let stopped = false;

function helperPaths(): { binary: string; source: string } {
    // In dev the bundle runs from dist-electron, so the Swift source is one
    // folder up. A packaged build ships it as an extra resource.
    const candidates = [
        join(process.resourcesPath ?? '', 'airplay.swift'),
        join(here, 'airplay.swift'),
        join(here, '../electron/lib/airplay.swift'),
    ];
    const from = candidates.find((path) => existsSync(path));
    const compiled = join(process.resourcesPath ?? '', 'airplay-helper');
    return {
        binary: existsSync(compiled) ? compiled : join(tmpdir(), 'zeta-airplay-helper'),
        source: from ?? candidates[0],
    };
}

async function compile(binary: string, from: string): Promise<void> {
    await mkdir(dirname(binary), { recursive: true });
    await new Promise<void>((resolve, reject) => {
        const compiler = spawn('/usr/bin/swiftc', [
            '-O',
            '-parse-as-library',
            '-framework', 'AVFoundation',
            '-framework', 'AVKit',
            '-framework', 'AppKit',
            '-o', binary,
            from,
        ]);
        let errors = '';
        compiler.stderr.on('data', (chunk) => { errors += chunk.toString(); });
        compiler.on('error', reject);
        compiler.on('close', (code) => {
            if (code === 0) resolve();
            else reject(new Error(errors.trim() || `swiftc exited ${code}`));
        });
    });
    await chmod(binary, 0o755);
}

function listen(process: ChildProcessWithoutNullStreams) {
    const lines = createInterface({ input: process.stdout });
    lines.on('line', (line) => {
        let event: AirPlayEvent;
        try {
            event = JSON.parse(line) as AirPlayEvent;
        } catch {
            return;
        }
        if (event.type === 'state') {
            const { type: _type, ...state } = event;
            void _type;
            latest = state;
        } else if (event.type === 'error') {
            latest = { ...latest, error: event.message };
        }
        for (const listener of listeners) listener(event);
    });
    process.stderr.on('data', (chunk) => {
        const text = chunk.toString().trim();
        if (text) console.warn('[airplay]', text);
    });
    process.on('exit', () => {
        if (child === process) child = null;
    });
}

async function ensure(): Promise<ChildProcessWithoutNullStreams> {
    if (child && child.exitCode === null && !child.killed) return child;
    if (starting) {
        await starting;
        if (child) return child;
    }
    starting = (async () => {
        const { binary, source: from } = helperPaths();
        if (!existsSync(binary)) {
            if (!existsSync(from)) throw new Error('AirPlay helper source is missing.');
            await compile(binary, from);
        }
        const next = spawn(binary, [], { stdio: ['pipe', 'pipe', 'pipe'] });
        child = next;
        listen(next);
    })();
    try {
        await starting;
    } finally {
        starting = null;
    }
    if (!child) throw new Error('AirPlay helper did not start.');
    return child;
}

function send(message: Record<string, unknown>) {
    child?.stdin.write(`${JSON.stringify(message)}\n`);
}

let latest: AirPlayState = {
    active: false,
    status: 'paused',
    external: false,
    position: 0,
    duration: 0,
    volume: 1,
    loaded: false,
};
const listeners = new Set<(event: AirPlayEvent) => void>();

export function onAirPlay(listener: (event: AirPlayEvent) => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/**
 * AVPlayer only opens a URL, and Zeta plays from bytes it already decoded.
 * Serve those bytes on localhost for as long as the song is being shared.
 */
let share: { server: Server; url: string } | null = null;

function shareAudio(bytes: Uint8Array, mimetype: string): Promise<string> {
    share?.server.close();
    const body = Buffer.from(bytes);
    const type = mimetype || 'audio/mp4';
    return new Promise((resolve, reject) => {
        const server = createServer((request, response) => {
            const match = request.headers.range && /bytes=(\d+)-(\d*)/.exec(request.headers.range);
            if (match) {
                const start = Number(match[1]);
                const end = match[2] ? Number(match[2]) : body.length - 1;
                response.writeHead(206, {
                    'Content-Type': type,
                    'Content-Range': `bytes ${start}-${end}/${body.length}`,
                    'Content-Length': end - start + 1,
                    'Accept-Ranges': 'bytes',
                });
                response.end(body.subarray(start, end + 1));
                return;
            }
            response.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length, 'Accept-Ranges': 'bytes' });
            response.end(body);
        });
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const address = server.address();
            const port = address && typeof address === 'object' ? address.port : 0;
            share = { server, url: `http://127.0.0.1:${port}/song` };
            resolve(share.url);
        });
    });
}

export async function airplayLoad(url: string, position: number, volume: number, paused: boolean): Promise<AirPlayState> {
    stopped = false;
    await ensure();
    send({ type: 'load', url, position, volume, paused });
    return latest;
}

export async function airplayTransport(action: 'play' | 'pause' | 'seek' | 'volume', value = 0): Promise<void> {
    if (stopped) return;
    await ensure();
    if (action === 'seek') send({ type: 'seek', seconds: value });
    else if (action === 'volume') send({ type: 'volume', volume: value });
    else send({ type: action });
}

export async function airplayShowPicker(anchor?: { x: number; y: number; width: number; height: number }): Promise<void> {
    await ensure();
    send({ type: 'showPicker', ...(anchor ?? {}) });
}

export async function airplayStop(): Promise<AirPlayState> {
    stopped = true;
    if (child) send({ type: 'stop' });
    share?.server.close();
    share = null;
    latest = { ...latest, active: false, external: false, status: 'paused' };
    return latest;
}

/** Share the bytes of the song that is already playing. Returns a local URL. */
export async function airplayShare(data: Uint8Array, mimetype: string): Promise<string> {
    if (!data?.byteLength) throw new Error('This song has no audio to share yet.');
    return shareAudio(data, mimetype);
}

export function airplayState(): AirPlayState {
    return latest;
}

export function shutdownAirPlay() {
    if (!child) return;
    child.kill();
    child = null;
}

/** Renderer-facing controls. State changes are pushed on `zeta:airplay`. */
export const airplayRoutes = {
    airplayAvailable(): boolean {
        return process.platform === 'darwin';
    },
    airplayState,
    airplayLoad,
    airplayShare,
    airplayTransport,
    airplayShowPicker,
    airplayStop,
};
