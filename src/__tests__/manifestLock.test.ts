import fs from 'fs';
import os from 'os';
import path from 'path';
import { upsertMatch, listMatches } from '../main/recordings/matchStore';
import { MatchRecord } from '../models/MatchRecord';

jest.mock('electron-log', () => {
    const l = { warn: jest.fn(), error: jest.fn(), info: jest.fn() };
    return { __esModule: true, default: { ...l, scope: () => l }, ...l };
});

function record(id: string, folder: string): MatchRecord {
    return {
        id,
        level: 'Qualification',
        matchNumber: 3,
        playNumber: 1,
        eventName: 'Test',
        eventCode: null,
        fileName: null,
        filePath: null,
        saveFolder: folder,
        startedAt: 1,
        endedAt: null,
        status: 'recording',
    } as MatchRecord;
}

describe('manifest lock', () => {
    // FIMVIDEO2, 2026-12-05: the event folder did not exist, so the lock file
    // could never be created and the lock loop spun forever on the main
    // thread at each FTC Match Start.
    it('returns when the folder is missing and saves the record', () => {
        const base = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-'));
        const folder = path.join(base, 'Event');
        const t = Date.now();
        upsertMatch(folder, record('a', folder));
        expect(Date.now() - t).toBeLessThan(1000);
        expect(listMatches(folder).map((m) => m.id)).toEqual(['a']);
    });

    it('returns when the folder cannot be created', () => {
        const base = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-'));
        const file = path.join(base, 'not-a-dir');
        fs.writeFileSync(file, 'x');
        const folder = path.join(file, 'Event');
        const t = Date.now();
        upsertMatch(folder, record('a', folder));
        expect(Date.now() - t).toBeLessThan(1000);
        expect(listMatches(folder)).toEqual([]);
    });

    it('still waits for a lock someone else holds, then writes', () => {
        const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-'));
        fs.writeFileSync(path.join(folder, 'fimav-matches.json.lock'), '');
        const t = Date.now();
        upsertMatch(folder, record('a', folder));
        expect(Date.now() - t).toBeGreaterThanOrEqual(4900);
        expect(listMatches(folder).map((m) => m.id)).toEqual(['a']);
    }, 10000);
});
