import dgram from 'dgram';
import {
    nodeDb,
    nodeOn,
    nodeTap,
    parseNodeText,
    queryXair,
    queryXairNodes,
    setXair,
    writeXair,
} from '../main/checks/xair';
import XairWatch from '../main/checks/xairWatch';
import { dbToLevel, FADER_STEPS } from '../utils/xairLaw';

// A fake X-Air: answers a query (address, no arguments) with the value it
// holds and stores a set (address with one float or int), the way the
// mixer does on UDP 10024. Sets are not acknowledged.
function pad4(b: Buffer) {
    const out = Buffer.alloc(Math.ceil((b.length + 1) / 4) * 4);
    b.copy(out);
    return out;
}

function str(buf: Buffer, at: number): [string, number] {
    const end = buf.indexOf(0, at);
    return [buf.toString('ascii', at, end), Math.ceil((end + 1) / 4) * 4];
}

function fakeXair(state: Map<string, { t: 'f' | 'i'; v: number }>) {
    const sock = dgram.createSocket('udp4');
    const log: string[] = [];
    // Clients that asked for /xremote get every change pushed.
    const remotes: dgram.RemoteInfo[] = [];
    sock.on('message', (msg, rinfo) => {
        const [address, a] = str(msg, 0);
        const [tags, b] = str(msg, a);
        if (address === '/xremote') {
            remotes.push(rinfo);
            return;
        }
        if (tags === ',') {
            const cur = state.get(address);
            if (!cur) return;
            const val = Buffer.alloc(4);
            if (cur.t === 'f') val.writeFloatBE(cur.v);
            else val.writeInt32BE(cur.v);
            sock.send(
                Buffer.concat([
                    pad4(Buffer.from(address)),
                    pad4(Buffer.from(`,${cur.t}`)),
                    val,
                ]),
                rinfo.port,
                rinfo.address
            );
            return;
        }
        log.push(`${address} ${tags}`);
        if (tags === ',f')
            state.set(address, { t: 'f', v: msg.readFloatBE(b) });
        if (tags === ',i')
            state.set(address, { t: 'i', v: msg.readInt32BE(b) });
    });
    // A change made on the desk: stored, and pushed to /xremote clients.
    const deskMove = (address: string, value: number) => {
        state.set(address, { t: 'f', v: value });
        const val = Buffer.alloc(4);
        val.writeFloatBE(value);
        const m = Buffer.concat([
            pad4(Buffer.from(address)),
            pad4(Buffer.from(',f')),
            val,
        ]);
        remotes.forEach((r) => sock.send(m, r.port, r.address));
    };
    return new Promise<{
        port: number;
        close: () => void;
        log: string[];
        remotes: dgram.RemoteInfo[];
        deskMove: typeof deskMove;
    }>((resolve) => {
        sock.bind(0, '127.0.0.1', () =>
            resolve({
                port: sock.address().port,
                close: () => sock.close(),
                log,
                remotes,
                deskMove,
            })
        );
    });
}

describe('X-Air OSC writes', () => {
    it('sets faders and reads them back', async () => {
        const state = new Map<string, { t: 'f' | 'i'; v: number }>([
            ['/lr/mix/fader', { t: 'f', v: 0.75 }],
            ['/ch/03/mix/01/grpon', { t: 'i', v: 1 }],
        ]);
        const x = await fakeXair(state);
        try {
            const lr = dbToLevel(-50, FADER_STEPS);
            const got = await setXair(
                '127.0.0.1',
                [
                    { address: '/lr/mix/fader', value: lr },
                    { address: '/ch/03/mix/01/grpon', value: 0, int: true },
                ],
                x.port
            );
            expect(x.log).toEqual([
                '/lr/mix/fader ,f',
                '/ch/03/mix/01/grpon ,i',
            ]);
            // Float32 on the wire.
            expect(got.get('/lr/mix/fader')).toBeCloseTo(lr, 6);
            expect(got.get('/ch/03/mix/01/grpon')).toBe(0);
        } finally {
            x.close();
        }
    });

    it('a fire-and-forget write lands; a missing address is not answered', async () => {
        const state = new Map<string, { t: 'f' | 'i'; v: number }>([
            ['/ch/01/mix/fader', { t: 'f', v: 0.5 }],
        ]);
        const x = await fakeXair(state);
        try {
            await writeXair(
                '127.0.0.1',
                [{ address: '/ch/01/mix/fader', value: 0.6 }],
                x.port
            );
            const got = await queryXair(
                '127.0.0.1',
                ['/ch/01/mix/fader', '/ch/09/mix/fader'],
                1500,
                x.port
            );
            expect(got.get('/ch/01/mix/fader')).toBeCloseTo(0.6, 6);
            expect(got.has('/ch/09/mix/fader')).toBe(false);
        } finally {
            x.close();
        }
    });

    it('a fader moved on the desk is pushed to the /xremote watch', async () => {
        const x = await fakeXair(new Map());
        const watch = new XairWatch();
        const got: [string, string | number][] = [];
        const changed = jest.fn();
        watch.onParam = (a, v) => got.push([a, v]);
        watch.onChange = changed;
        try {
            watch.start('127.0.0.1', x.port);
            const until = async (ok: () => boolean) => {
                for (let k = 0; k < 100 && !ok(); k += 1)
                    // eslint-disable-next-line no-await-in-loop
                    await new Promise((resolve) => {
                        setTimeout(resolve, 10);
                    });
            };
            await until(() => x.remotes.length > 0);
            x.deskMove('/ch/01/mix/fader', 0.625);
            await until(() => got.length > 0);
            expect(got).toEqual([['/ch/01/mix/fader', 0.625]]);
            expect(changed).toHaveBeenCalled();
        } finally {
            watch.stop();
            x.close();
        }
    });
});

// A fake X-Air answering `/node ,s <node>` with the node's text, as the
// mixer on cart 11 did on 2026-12-04. The first query of each node in
// `dropFirst` goes unanswered, like a reply lost from a UDP burst.
function fakeNodeXair(nodes: Record<string, string>, dropFirst: string[]) {
    const sock = dgram.createSocket('udp4');
    const asked: string[] = [];
    sock.on('message', (msg, rinfo) => {
        const [address, a] = str(msg, 0);
        const [tags, b] = str(msg, a);
        if (address !== '/node' || tags !== ',s') return;
        const node = str(msg, b)[0];
        asked.push(node);
        const text = nodes[node];
        if (text === undefined) return;
        if (
            dropFirst.includes(node) &&
            asked.filter((n) => n === node).length === 1
        )
            return;
        sock.send(
            Buffer.concat([
                pad4(Buffer.from('node')),
                pad4(Buffer.from(',s')),
                pad4(Buffer.from(text)),
            ]),
            rinfo.port,
            rinfo.address
        );
    });
    return new Promise<{ port: number; close: () => void; asked: string[] }>(
        (resolve) => {
            sock.bind(0, '127.0.0.1', () =>
                resolve({
                    port: sock.address().port,
                    close: () => sock.close(),
                    asked,
                })
            );
        }
    );
}

describe('X-Air /node reads', () => {
    const cart11 = {
        'ch/15/config': '/ch/15/config "vMixPCL" 10 In15 U01\n',
        'ch/15/mix': [
            '/ch/15/mix ON  -2.5 ON -100.0000',
            '/ch/15/mix/01  +4.8 OFF POSTEQ -100.0000',
            '/ch/15/mix/02  +4.8 OFF POSTEQ',
            '',
        ].join('\n'),
        'ch/03/mix': [
            '/ch/03/mix ON  +1.7 ON -100.0000',
            '/ch/03/mix/01   -oo OFF POSTEQ -100.0000',
            '',
        ].join('\n'),
    };

    it('parses names, switches, dB and taps', () => {
        const mix = parseNodeText(cart11['ch/15/mix']);
        const main = mix.get('/ch/15/mix')!;
        expect(nodeOn(main[0])).toBe(true);
        expect(nodeDb(main[1])).toBe(-2.5);
        expect(nodeOn(main[2])).toBe(true);
        const send = mix.get('/ch/15/mix/01')!;
        expect(nodeDb(send[0])).toBe(4.8);
        expect(nodeTap(send[2])).toBe(2);
        expect(
            nodeDb(parseNodeText(cart11['ch/03/mix']).get('/ch/03/mix/01')![0])
        ).toBe(-Infinity);
        expect(
            parseNodeText(cart11['ch/15/config']).get('/ch/15/config')![0]
        ).toBe('vMixPCL');
    });

    it('asks again for a node whose reply was lost', async () => {
        const x = await fakeNodeXair(cart11, ['ch/15/mix']);
        try {
            const got = await queryXairNodes(
                '127.0.0.1',
                ['ch/15/config', 'ch/15/mix', 'ch/03/mix'],
                300,
                x.port
            );
            expect([...got.keys()].sort()).toEqual([
                'ch/03/mix',
                'ch/15/config',
                'ch/15/mix',
            ]);
            expect(x.asked.filter((n) => n === 'ch/15/mix')).toHaveLength(2);
        } finally {
            x.close();
        }
    });

    it('a node that never answers is missing; nothing at all is asked once', async () => {
        const x = await fakeNodeXair(cart11, []);
        try {
            const got = await queryXairNodes(
                '127.0.0.1',
                ['ch/15/mix', 'ch/09/mix'],
                200,
                x.port
            );
            expect(got.has('ch/15/mix')).toBe(true);
            expect(got.has('ch/09/mix')).toBe(false);
            expect(x.asked.filter((n) => n === 'ch/09/mix')).toHaveLength(2);
        } finally {
            x.close();
        }
        const none = await fakeNodeXair({}, []);
        try {
            const got = await queryXairNodes(
                '127.0.0.1',
                ['ch/15/mix'],
                200,
                none.port
            );
            expect(got.size).toBe(0);
            expect(none.asked).toEqual(['ch/15/mix']);
        } finally {
            none.close();
        }
    });
});
