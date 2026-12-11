/**
 * @jest-environment node
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relDl-'));
jest.mock('../main/util', () => ({ appdataPath: dir }));

// eslint-disable-next-line import/first
import {
    PinnedBuild,
    downloadRelease,
    ensurePinnedBuild,
    newestLocalVersion,
    pinnedUpdateInfo,
} from '../main/addons/release-download';

const BASE = 'https://github.com/FIRSTinMI/live-captions/releases';
const PIN: PinnedBuild = {
    label: '1.11.4-outputs',
    file: 'live-captions-1.11.4-outputs.exe',
    url: `${BASE}/download/outputs-preview/live-captions-1.11.4-outputs.exe`,
};
const logger = { log: jest.fn(), warn: jest.fn() } as never;
const { warn } = logger as unknown as { warn: jest.Mock };
const local = (v: string) => path.join(dir, `live-captions-${v}.exe`);
const pinned = path.join(dir, PIN.file);

function mockFetch(ok: boolean) {
    const urls: string[] = [];
    global.fetch = jest.fn(async (url: string) => {
        urls.push(url);
        return {
            ok,
            status: ok ? 200 : 404,
            body: new Response('exe-bytes').body,
        };
    }) as never;
    return urls;
}

function mockOffline() {
    const urls: string[] = [];
    global.fetch = jest.fn(async (url: string) => {
        urls.push(url);
        throw new Error('offline');
    }) as never;
    return urls;
}

beforeEach(() => {
    warn.mockClear();
    fs.readdirSync(dir).forEach((f) => fs.rmSync(path.join(dir, f)));
});

describe('ensurePinnedBuild', () => {
    it('downloads the pinned file from the pinned URL when it is missing', async () => {
        const urls = mockFetch(true);
        expect(await ensurePinnedBuild(PIN, logger)).toBe(true);
        expect(urls).toEqual([PIN.url]);
        expect(fs.readFileSync(pinned, 'utf8')).toBe('exe-bytes');
        expect(fs.existsSync(`${pinned}.part`)).toBe(false);
    });

    it('does not download when the pinned file is present, whatever local and latest are', async () => {
        fs.writeFileSync(pinned, 'x');
        fs.writeFileSync(local('1.11.4'), 'x');
        const urls = mockFetch(true);
        expect(await ensurePinnedBuild(PIN, logger)).toBe(true);
        expect(urls).toEqual([]);
        expect(fs.readFileSync(pinned, 'utf8')).toBe('x');
    });

    it('offline and missing: false, warns, leaves no file, local release is the fallback', async () => {
        fs.writeFileSync(local('1.11.4'), 'x');
        const urls = mockOffline();
        expect(await ensurePinnedBuild(PIN, logger)).toBe(false);
        expect(urls).toEqual([PIN.url]);
        expect(warn).toHaveBeenCalledTimes(1);
        expect(String(warn.mock.calls[0][0])).toContain('could not be fetched');
        expect(fs.existsSync(pinned)).toBe(false);
        expect(fs.existsSync(`${pinned}.part`)).toBe(false);
        expect(newestLocalVersion('live-captions')).toBe('1.11.4');
    });

    it('a failed HTTP answer leaves no file', async () => {
        mockFetch(false);
        expect(await ensurePinnedBuild(PIN, logger)).toBe(false);
        expect(fs.readdirSync(dir)).toEqual([]);
    });
});

describe('newestLocalVersion', () => {
    it('ignores the pinned file', () => {
        fs.writeFileSync(pinned, 'x');
        expect(newestLocalVersion('live-captions')).toBe('0.0.0');
        fs.writeFileSync(local('1.11.4'), 'x');
        expect(newestLocalVersion('live-captions')).toBe('1.11.4');
    });
});

describe('pinnedUpdateInfo', () => {
    it('reports no update while the pinned exe is present', () => {
        fs.writeFileSync(pinned, 'x');
        expect(pinnedUpdateInfo(PIN)).toEqual({
            current: PIN.label,
            latest: PIN.label,
            updateAvailable: false,
        });
    });

    it('reports the pin as the update when it is missing', () => {
        fs.writeFileSync(local('1.11.4'), 'x');
        expect(pinnedUpdateInfo(PIN)).toEqual({
            current: '1.11.4',
            latest: PIN.label,
            updateAvailable: true,
        });
    });
});

describe('downloadRelease', () => {
    it('still downloads the release URL into <name>-<version>.exe', async () => {
        const urls = mockFetch(true);
        await downloadRelease(BASE, 'live-captions', '1.12.0');
        expect(urls).toEqual([
            `${BASE}/download/v1.12.0/live-captions-1.12.0.exe`,
        ]);
        expect(fs.readFileSync(local('1.12.0'), 'utf8')).toBe('exe-bytes');
    });
});
