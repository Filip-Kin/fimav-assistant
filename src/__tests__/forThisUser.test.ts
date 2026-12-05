import { forThisUser } from '../main/checks/vmixSettings';

describe('forThisUser', () => {
    const none = () => false;
    it('moves a missing folder from another user to this one', () => {
        expect(
            forThisUser(
                'C:\\Users\\FIM\\Documents\\vMixStorage',
                'C:\\Users\\fimvi',
                none
            )
        ).toBe('C:\\Users\\fimvi\\Documents\\vMixStorage');
    });
    it('keeps a folder that exists', () => {
        expect(
            forThisUser('C:\\Users\\FIM\\Videos', 'C:\\Users\\fimvi', () => true)
        ).toBe('C:\\Users\\FIM\\Videos');
    });
    it('keeps this user and paths outside C:\\Users', () => {
        expect(
            forThisUser('C:\\Users\\FIMVI\\Videos', 'C:\\Users\\fimvi', none)
        ).toBe('C:\\Users\\FIMVI\\Videos');
        expect(forThisUser('D:\\Recordings', 'C:\\Users\\fimvi', none)).toBe(
            'D:\\Recordings'
        );
    });
    it('moves the profile root itself', () => {
        expect(forThisUser('C:\\Users\\FIM', 'C:\\Users\\fimvi\\', none)).toBe(
            'C:\\Users\\fimvi'
        );
    });
});
