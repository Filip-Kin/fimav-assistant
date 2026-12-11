import { useEffect, useState } from 'react';
import {
    AutoComplete,
    Button,
    Form,
    Input,
    Modal,
    Select,
    Space,
    Typography,
    message,
} from 'antd';
import { AutoAVStatus } from 'models/AutoAVStatus';
import {
    FtcEventOption,
    FtcScorekeeperStatus,
    FtcSettings,
} from 'models/Ftc';
import { useOneShot } from '../hooks/ipc_busy';

const { Text } = Typography;

type ProgramSetting = 'auto' | 'frc' | 'ftc';

const send = (channel: string, ...args: unknown[]) =>
    window.electron?.ipcRenderer.sendMessage(channel, args);

// App-wide settings, opened from "Settings" in the menu bar: FRC / FTC
// (detected, with an override), the FRC off-season audience display (reset
// to FMS at each new event), FRC off-season match video upload (off by
// default; turns on the uploader and the Upload tab) and the FTC Live
// scorekeeper, with divisions 2 and up for a divisional championship (each its
// own event, on division 1's scorekeeper unless set). FTC recording length
// lives in Auto AV's settings.

// A division 2+ row as edited here; triggers are the Bitfocus tab's.
type DivisionRow = { address: string; eventCode: string };
export default function GlobalSettings() {
    const [open, setOpen] = useState(false);
    const [program, setProgram] = useState<ProgramSetting>('auto');
    const [detected, setDetected] =
        useState<AutoAVStatus['programDetected']>(null);
    const [frcAd, setFrcAd] = useState<'fms' | 'customAd'>('fms');
    const [offSeason, setOffSeason] = useState(false);
    const [address, setAddress] = useState('');
    const [ftcStatus, setFtcStatus] = useState<FtcScorekeeperStatus | null>(
        null
    );
    const [divisions, setDivisions] = useState<DivisionRow[]>([]);
    const [divisionStatus, setDivisionStatus] = useState<
        FtcScorekeeperStatus[]
    >([]);
    // Event lists by scorekeeper address, for the division event fields.
    const [eventsAt, setEventsAt] = useState<Record<string, FtcEventOption[]>>(
        {}
    );
    const [scanning, setScanning] = useState(false);
    const [found, setFound] = useState<string[] | null>(null);
    const oneShot = useOneShot(60000);

    useEffect(() => {
        if (!window.electron) return undefined;
        const { ipcRenderer } = window.electron;
        const offs = [
            ipcRenderer.on('app:openSettings', () => {
                setFound(null);
                setOpen(true);
                send('app:getSettings');
                send('ftc:getState');
                send('autoav:getState');
            }),
            ipcRenderer.on(
                'app:settings',
                (s: {
                    program: ProgramSetting;
                    frcAudienceDisplay: 'fms' | 'customAd';
                }) => {
                    setProgram(s.program);
                    setFrcAd(s.frcAudienceDisplay);
                }
            ),
            ipcRenderer.on('ftc:settings', (s: FtcSettings) => {
                setAddress(s.address);
                setDivisions(
                    (s.divisions ?? []).map((d) => ({
                        address: d.address,
                        eventCode: d.eventCode,
                    }))
                );
            }),
            ipcRenderer.on(
                'ftc:divisions',
                (list: FtcScorekeeperStatus[]) => setDivisionStatus(list)
            ),
            ipcRenderer.on(
                'ftc:events',
                (r: {
                    address?: string;
                    events: FtcEventOption[];
                    error?: string;
                }) => {
                    if (r.error) console.warn('[settings] FTC events', r.error);
                    if (r.address)
                        setEventsAt((prev) => ({
                            ...prev,
                            [r.address as string]: r.events,
                        }));
                }
            ),
            ipcRenderer.on('ftc:status', (s: FtcScorekeeperStatus) => {
                setFtcStatus(s);
                // Several found by the automatic scan: offer them.
                if (s.found?.length > 1) setFound((prev) => prev ?? s.found);
            }),
            ipcRenderer.on('autoav:status', (s: AutoAVStatus) => {
                setDetected(s.programDetected);
                setOffSeason(s.season === 'off-season');
            }),
        ];
        return () => offs.forEach((off) => off());
    }, []);

    const scan = () => {
        const sent = oneShot<string[]>(
            'ftc:scanResult',
            (list) => {
                setScanning(false);
                setFound(list);
                if (list.length === 1) setAddress(list[0]);
            },
            () => send('ftc:scan'),
            () => {
                setScanning(false);
                setFound([]);
            }
        );
        if (sent) setScanning(true);
    };

    const save = () => {
        send('app:saveSettings', {
            program,
            frcAudienceDisplay: frcAd,
        });
        if (program !== 'frc') {
            send('ftc:saveSettings', { address, divisions });
        }
        message.success('Saved');
        setOpen(false);
    };

    // Division rows: a blank address is division 1's scorekeeper.
    const divisionAddress = (d: DivisionRow) => d.address.trim() || address;
    const listEvents = (a: string) => {
        if (a.trim()) send('ftc:listEvents', a.trim());
    };
    const setDivision = (i: number, patch: Partial<DivisionRow>) =>
        setDivisions((prev) =>
            prev.map((d, j) => (j === i ? { ...d, ...patch } : d))
        );

    const detectedLabel = { frc: 'FRC', ftc: 'FTC' }[detected ?? 'frc'];
    // What the app runs as: the override, or the detected program on Auto.
    const effective = program === 'auto' ? detected : program;

    return (
        <Modal
            title="Settings"
            open={open}
            onCancel={() => setOpen(false)}
            onOk={save}
            okText="Save"
            destroyOnClose
        >
            <Form layout="vertical">
                <Form.Item label="Program">
                    <Select
                        value={program}
                        onChange={setProgram}
                        options={[
                            {
                                value: 'auto',
                                label: detected
                                    ? `Auto (${detectedLabel})`
                                    : 'Auto',
                            },
                            { value: 'frc', label: 'FRC' },
                            { value: 'ftc', label: 'FTC' },
                        ]}
                    />
                </Form.Item>
                {effective !== 'ftc' && offSeason && (
                    <Form.Item label="FRC audience display">
                        <Select
                            value={frcAd}
                            onChange={setFrcAd}
                            options={[
                                { value: 'fms', label: 'FMS' },
                                {
                                    value: 'customAd',
                                    label: 'Custom AD (off-season)',
                                },
                            ]}
                        />
                    </Form.Item>
                )}
                {program !== 'frc' && (
                    <Form.Item label="FTC scorekeeper">
                        <Space.Compact style={{ width: '100%' }}>
                            <Input
                                placeholder="172.18.5.212"
                                value={address}
                                onChange={(e) => setAddress(e.target.value)}
                                status={
                                    ftcStatus?.address === address &&
                                    address &&
                                    !ftcStatus.connected
                                        ? 'error'
                                        : undefined
                                }
                            />
                            <Button loading={scanning} onClick={scan}>
                                Scan
                            </Button>
                        </Space.Compact>
                        {found && found.length > 1 && (
                            <Select
                                style={{ width: '100%', marginTop: 8 }}
                                placeholder="Scorekeepers"
                                options={found.map((f) => ({
                                    value: f,
                                    label: f,
                                }))}
                                onChange={setAddress}
                            />
                        )}
                        {found && found.length === 0 && (
                            <Text type="secondary">None found</Text>
                        )}
                        {ftcStatus?.connected &&
                            ftcStatus.address === address && (
                                <Text type="secondary">
                                    {ftcStatus.eventName} ·{' '}
                                    {ftcStatus.eventCode}
                                </Text>
                            )}
                    </Form.Item>
                )}
                {program !== 'frc' &&
                    divisions.map((d, i) => {
                        const n = i + 2;
                        const st = divisionStatus.find(
                            (x) => x.division === n
                        );
                        const saved =
                            st &&
                            st.address === divisionAddress(d) &&
                            st.eventCode === d.eventCode.trim();
                        const events = eventsAt[divisionAddress(d)] ?? [];
                        return (
                            // eslint-disable-next-line react/no-array-index-key
                            <Form.Item key={n} label={`Division ${n}`}>
                                <Space.Compact style={{ width: '100%' }}>
                                    <Input
                                        aria-label={`Division ${n} scorekeeper`}
                                        placeholder={address || 'Scorekeeper'}
                                        value={d.address}
                                        onChange={(e) =>
                                            setDivision(i, {
                                                address: e.target.value,
                                            })
                                        }
                                    />
                                    <AutoComplete
                                        aria-label={`Division ${n} event`}
                                        style={{ width: '50%' }}
                                        placeholder="Event"
                                        value={d.eventCode}
                                        onFocus={() =>
                                            listEvents(divisionAddress(d))
                                        }
                                        onChange={(v) =>
                                            setDivision(i, { eventCode: v })
                                        }
                                        options={events.map((e) => ({
                                            value: e.code,
                                            label: `${e.name} · ${e.code}`,
                                        }))}
                                        status={
                                            saved && !st.connected
                                                ? 'error'
                                                : undefined
                                        }
                                    />
                                    <Button
                                        aria-label={`Remove division ${n}`}
                                        onClick={() =>
                                            setDivisions((prev) =>
                                                prev.filter((_, j) => j !== i)
                                            )
                                        }
                                    >
                                        Remove
                                    </Button>
                                </Space.Compact>
                                {saved && st.connected && (
                                    <Text type="secondary">
                                        {st.eventName} · {st.eventCode}
                                    </Text>
                                )}
                                {saved && !st.connected && st.error && (
                                    <Text type="danger">{st.error}</Text>
                                )}
                            </Form.Item>
                        );
                    })}
                {program !== 'frc' && (
                    <Button
                        onClick={() =>
                            setDivisions((prev) => [
                                ...prev,
                                { address: '', eventCode: '' },
                            ])
                        }
                    >
                        Add division
                    </Button>
                )}
            </Form>
        </Modal>
    );
}
