import assert from 'node:assert/strict';
import { test } from 'node:test';
import { airplayShare, airplayStop } from '../electron/lib/airplay.ts';

test('the AirPlay audio share serves byte ranges only on its private URL', async () => {
    const bytes = Uint8Array.from({ length: 100 }, (_, i) => i);
    const url = await airplayShare(bytes, 'audio/mp4');
    try {
        assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f-]{36}$/);

        const whole = await fetch(url);
        assert.equal(whole.status, 200);
        assert.equal(whole.headers.get('content-type'), 'audio/mp4');
        assert.deepEqual(new Uint8Array(await whole.arrayBuffer()), bytes);

        const range = await fetch(url, { headers: { Range: 'bytes=10-19' } });
        assert.equal(range.status, 206);
        assert.equal(range.headers.get('content-range'), 'bytes 10-19/100');
        assert.deepEqual([...new Uint8Array(await range.arrayBuffer())], [10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);

        // An end past the file is clamped instead of producing a bad length.
        const tail = await fetch(url, { headers: { Range: 'bytes=95-500' } });
        assert.equal(tail.status, 206);
        assert.equal(tail.headers.get('content-range'), 'bytes 95-99/100');
        assert.equal((await tail.arrayBuffer()).byteLength, 5);

        const outside = await fetch(url, { headers: { Range: 'bytes=200-' } });
        assert.equal(outside.status, 416);
        assert.equal(outside.headers.get('content-range'), 'bytes */100');
        await outside.arrayBuffer();

        const guessed = await fetch(new URL('/song', url));
        assert.equal(guessed.status, 404);
        await guessed.arrayBuffer();
    } finally {
        await airplayStop();
    }
    await assert.rejects(fetch(url));
});

test('sharing an empty song fails clearly', async () => {
    await assert.rejects(airplayShare(new Uint8Array(), 'audio/mp4'), /no audio to share/);
});
