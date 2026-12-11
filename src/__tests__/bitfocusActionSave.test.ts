import { ACTION_DEFS, actionSaveOptions } from '../models/Bitfocus';

const transition = ACTION_DEFS.find(
    (d) => d.key === 'studiocoast-vmix:transitionMix'
)!;
const same = (_f: unknown, raw: unknown) => raw;

describe('actionSaveOptions', () => {
    it('keeps the mix of an existing transition action when it is edited', () => {
        // As read from Companion, then the operator changes the duration.
        const existing = {
            functionID: 'Fade',
            duration: '500',
            input: 'guid-1',
            mix: 2,
        };
        const edited = { ...existing, duration: '1000' };
        const saved = actionSaveOptions(transition, edited, same);
        expect(saved.mix).toBe(2);
        expect(saved).toEqual(edited);
    });

    it('sends no mix for a new or re-typed action, so it gets the default', () => {
        const saved = actionSaveOptions(
            transition,
            { functionID: 'Cut', input: 'guid-1' },
            same
        );
        expect('mix' in saved).toBe(false);
    });

    it('resolves the fields the editor shows', () => {
        const saved = actionSaveOptions(
            transition,
            { input: 'title', mix: 2 },
            (_f, raw) => `resolved:${raw}`
        );
        expect(saved).toEqual({ input: 'resolved:title', mix: 2 });
    });

    it('still drops the pre-split overlay functionID', () => {
        const overlay = ACTION_DEFS.find(
            (d) => d.definitionId === 'overlayFunctions'
        )!;
        const saved = actionSaveOptions(
            overlay,
            { functionID: 'OverlayInput3In', type: 'In', overlay: '3' },
            same
        );
        expect('functionID' in saved).toBe(false);
    });
});
