import { EventEmitter } from 'events';

// FIMVIDEO2, 2026-12-05: every SoundVolumeView run hung in a kernel wait and
// could not be killed; one new one a minute piled up to 23.
const spawned: EventEmitter[] = [];
jest.mock('child_process', () => ({
    spawn: jest.fn(() => {
        const p = Object.assign(new EventEmitter(), {
            pid: 1000 + spawned.length,
            exitCode: null as number | null,
            signalCode: null as string | null,
            stdout: new EventEmitter(),
            kill: jest.fn(() => true), // "succeeds", process lives on
        });
        spawned.push(p);
        return p;
    }),
    exec: jest.fn(),
}));
jest.mock('electron-log', () => {
    const l = { warn: jest.fn(), error: jest.fn(), info: jest.fn() };
    return { __esModule: true, default: { ...l, scope: () => l }, ...l };
});
jest.mock('../main/util', () => ({
    elevatedPSCommand: jest.fn(),
    psCommand: jest.fn(),
}));
jest.mock('../main/addons/hw-ping', () => ({
    __esModule: true,
    default: {},
    probeSwitch: jest.fn(),
}));
jest.mock('ping', () => ({}));

describe('stuck SoundVolumeView', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('starts no new run while a timed-out one is alive', async () => {
        // eslint-disable-next-line global-require
        const hw = require('../main/events/HWCheck');
        const log = { warn: jest.fn(), error: jest.fn(), info: jest.fn() };
        const first = hw.fetchAndParseAudioDevices(log);
        jest.advanceTimersByTime(10_000);
        await first;
        expect(spawned).toHaveLength(1);

        await hw.fetchAndParseAudioDevices(log);
        await hw.setVolumePercent('X', 50);
        expect(spawned).toHaveLength(1);

        // It finally dies: the next run starts.
        Object.assign(spawned[0], { exitCode: 1 });
        const next = hw.fetchAndParseAudioDevices(log);
        expect(spawned).toHaveLength(2);
        spawned[1].emit('exit', 0);
        await next;
    });
});
