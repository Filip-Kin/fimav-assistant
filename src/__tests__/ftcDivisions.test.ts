import FtcScorekeeper from '../main/addons/ftc-scorekeeper';

// Divisional championships: each division follows its own event and presses
// its own Companion buttons. A one-event setup (no ftc.divisions) behaves as
// before.

jest.mock('os', () => ({ networkInterfaces: () => ({}) }));
jest.mock('electron-log', () => {
    const l = { warn: jest.fn(), error: jest.fn(), info: jest.fn() };
    return { ...l, scope: () => l };
});
jest.mock('../main/bitfocus', () => ({
    companionUrl: () => 'http://127.0.0.1:8888',
}));
const store: Record<string, unknown> = {};
jest.mock('../main/store', () => ({
    getStore: () => ({
        get: (k: string, d: unknown) => (k in store ? store[k] : d),
        set: (k: string, v: unknown) => {
            store[k] = v;
        },
    }),
}));
if (!(AbortSignal as any).timeout) {
    (AbortSignal as any).timeout = () => new AbortController().signal;
}

// Two division events plus an archived one on one scorekeeper.
const EVENTS: Record<string, { status: string; start: number }> = {
    mistatea: { status: 'Active', start: 2 },
    mistateb: { status: 'Active', start: 3 },
    old: { status: 'Archived', start: 1 },
};

const pressed: string[] = [];
global.fetch = jest.fn(async (url: any) => {
    const u = String(url);
    if (u.includes('/api/location/')) {
        pressed.push(u.replace('http://127.0.0.1:8888/api/location/', ''));
        return { ok: true } as any;
    }
    const ev = /\/api\/v1\/events\/([^/]+)\/$/.exec(u);
    if (ev) {
        return {
            ok: true,
            json: async () => ({ name: ev[1], ...EVENTS[ev[1]] }),
        } as any;
    }
    return { ok: false, status: 404 } as any;
}) as any;

const msg = (updateType: string, number: number, field: number) =>
    JSON.stringify({
        updateTime: 1,
        updateType,
        payload: { number, shortName: `Q${number}`, field },
    });

const flush = () =>
    new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
    });

const reset = () => {
    Object.keys(store).forEach((k) => delete store[k]);
    pressed.length = 0;
};

describe('FTC divisions', () => {
    beforeEach(reset);

    it('one event: no divisions, division 1 presses ftc.triggers', async () => {
        store['ftc.triggers'] = {
            'SHOW_MATCH:1': { page: 1, row: 0, column: 1 },
        };
        const sk = new (FtcScorekeeper as any)();
        expect(sk.division).toBe(1);
        sk.onMessage(msg('SHOW_MATCH', 3, 1));
        await flush();
        expect(pressed).toEqual(['1/0/1/press']);
    });

    it('division 2 presses its own triggers, not division 1 ones', async () => {
        store['ftc.address'] = '10.0.0.5';
        store['ftc.triggers'] = {
            'SHOW_MATCH:1': { page: 1, row: 0, column: 1 },
        };
        store['ftc.divisions'] = [
            {
                address: '',
                eventCode: 'mistateb',
                triggers: { 'SHOW_MATCH:1': { page: 3, row: 2, column: 1 } },
            },
        ];
        const d2 = new (FtcScorekeeper as any)(2);
        d2.onMessage(msg('SHOW_MATCH', 3, 1));
        await flush();
        expect(pressed).toEqual(['3/2/1/press']);
    });

    it('division 2 with a blank address uses division 1 scorekeeper', () => {
        store['ftc.address'] = '10.0.0.5';
        store['ftc.divisions'] = [
            { address: '', eventCode: 'mistateb', triggers: {} },
        ];
        const d2 = new (FtcScorekeeper as any)(2);
        expect(d2.settings().address).toBe('10.0.0.5');
        store['ftc.divisions'] = [
            { address: '10.0.0.9', eventCode: 'mistateb', triggers: {} },
        ];
        expect(d2.settings().address).toBe('10.0.0.9');
    });

    it('division 2 with no event stays disconnected and says so', () => {
        store['ftc.address'] = '10.0.0.5';
        store['ftc.divisions'] = [{ address: '', eventCode: '', triggers: {} }];
        const d2 = new (FtcScorekeeper as any)(2);
        d2.start();
        expect(d2.getStatus()).toMatchObject({
            division: 2,
            connected: false,
            error: 'No event set',
        });
        d2.stop();
    });

    it('division 1 guess skips the event another division follows', async () => {
        const codes = Object.keys(EVENTS);
        // Alone, the newest active event is picked.
        const alone = await (FtcScorekeeper as any).pickEvent(
            'http://x',
            codes,
            ''
        );
        expect(alone.code).toBe('mistateb');
        // Division 2 follows mistateb, so division 1 takes mistatea.
        const shared = await (FtcScorekeeper as any).pickEvent(
            'http://x',
            codes,
            '',
            ['mistateb']
        );
        expect(shared.code).toBe('mistatea');
        // A pinned event is kept even when another division names it.
        const pinned = await (FtcScorekeeper as any).pickEvent(
            'http://x',
            codes,
            'mistateb',
            ['mistateb']
        );
        expect(pinned.code).toBe('mistateb');
    });

    it('startAll makes one client per division and stops removed ones', () => {
        store['ftc.divisions'] = [
            { address: '', eventCode: 'mistateb', triggers: {} },
            { address: '', eventCode: 'mistatec', triggers: {} },
        ];
        FtcScorekeeper.startAll();
        expect(FtcScorekeeper.allStatus().map((s) => s.division)).toEqual([
            1, 2, 3,
        ]);
        store['ftc.divisions'] = [];
        FtcScorekeeper.startAll();
        expect(FtcScorekeeper.allStatus().map((s) => s.division)).toEqual([1]);
        FtcScorekeeper.stopAll();
    });
});
