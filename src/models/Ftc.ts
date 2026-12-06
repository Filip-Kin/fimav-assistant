// FTC Live (FTC scoring system) shapes shared by the main process and the UI.

// updateType values of FTC Live's /api/v2/stream/ websocket (8.0 / BIOBUZZ;
// 7.5 also had SHOW_RANDOM, dropped in 8.0).
export const FTC_UPDATE_TYPES = [
    'MATCH_LOAD',
    'MATCH_START',
    'MATCH_ABORT',
    'MATCH_COMMIT',
    'MATCH_POST',
    'SHOW_PREVIEW',
    'SHOW_MATCH',
] as const;

export type FtcUpdateType = (typeof FTC_UPDATE_TYPES)[number];

export const FTC_UPDATE_LABELS: Record<FtcUpdateType, string> = {
    MATCH_LOAD: 'Match Load',
    MATCH_START: 'Match Start',
    MATCH_ABORT: 'Match Abort',
    MATCH_COMMIT: 'Match Commit',
    MATCH_POST: 'Match Post',
    SHOW_PREVIEW: 'Show Preview',
    SHOW_MATCH: 'Show Match',
};

export interface FtcUpdate {
    type: FtcUpdateType;
    time: number;
    number: number;
    shortName: string;
    field: number;
    // MATCH_POST only (FTC Live's ApiV2UpdateMatchResultsPayload); undefined
    // on every other type.
    redScore?: number;
    blueScore?: number;
}

export interface FtcScorekeeperStatus {
    // 1 for the main event; 2 and up for the extra divisions of a
    // divisional championship (FtcDivisionSettings).
    division: number;
    // host or host:port, '' when not set
    address: string;
    connected: boolean;
    eventCode: string | null;
    eventName: string | null;
    eventType: string | null;
    fieldCount: number;
    lastUpdate: FtcUpdate | null;
    error: string | null;
    // Scorekeepers the last scan found (manual or automatic).
    found: string[];
    // Codes of the non-archived events listed while no event is pinned in
    // settings. More than one means the pick was a guess.
    activeEvents: string[];
}

// One row of the event dropdown: an event the scorekeeper lists. status and
// start are null when FTC Live would not give the event's details.
export interface FtcEventOption {
    code: string;
    name: string;
    status: string | null;
    start: number | null;
}

// Bitfocus triggers: "<updateType>:<field>" -> Companion button location.
export type FtcTriggerMap = Record<
    string,
    { page: number; row: number; column: number }
>;

// Division 2 and up at a divisional championship. Division 1 is the main
// event (FtcSettings address/eventCode/triggers), so a one-event setup has no
// entries here. A blank address means division 1's scorekeeper. The event is
// never guessed: a division without an event code stays disconnected.
// Only division 1 records match videos.
export interface FtcDivisionSettings {
    address: string;
    eventCode: string;
    triggers: FtcTriggerMap;
}

export interface FtcSettings {
    address: string;
    eventCode: string;
    automations: boolean;
    triggers: FtcTriggerMap;
    matchSeconds: number;
    tailSeconds: number;
    divisions: FtcDivisionSettings[];
}
