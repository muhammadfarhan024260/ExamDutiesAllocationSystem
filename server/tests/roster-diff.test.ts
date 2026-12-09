import { dutyChanges, noticeLines, type RosterData } from '../src/roster';
import { seat } from './roster-helpers';

const seats = [seat(1, '09:00', '12:00', 2), seat(2, '11:00', '13:00', 1)];
const data = (duties: RosterData['duties']): RosterData => ({ seats, duties });

describe('dutyChanges', () => {
  it('is empty when nothing differs', () => {
    const same = [{ staffId: 10, sessionRoomId: 1 }];
    expect(dutyChanges(data(same), data(same))).toEqual([]);
  });

  it('names the person who left and the person who arrived after a replacement', () => {
    const prev = data([{ staffId: 10, sessionRoomId: 1 }, { staffId: 30, sessionRoomId: 2 }]);
    const next = data([{ staffId: 10, sessionRoomId: 1 }, { staffId: 50, sessionRoomId: 2 }]);
    const out = dutyChanges(prev, next);
    expect(out.map((c) => c.staffId)).toEqual([30, 50]); // 10 is untouched, so not listed
    expect(out[0]).toMatchObject({ staffId: 30, added: [], removed: [{ sessionRoomId: 2 }] });
    expect(out[1]).toMatchObject({ staffId: 50, added: [{ sessionRoomId: 2 }], removed: [] });
  });

  it('handles a person who moves between seats', () => {
    const out = dutyChanges(data([{ staffId: 10, sessionRoomId: 1 }]), data([{ staffId: 10, sessionRoomId: 2 }]));
    expect(out).toHaveLength(1);
    expect(out[0].added.map((s) => s.sessionRoomId)).toEqual([2]);
    expect(out[0].removed.map((s) => s.sessionRoomId)).toEqual([1]);
  });

  it('lists people in a steady order', () => {
    const out = dutyChanges(data([]), data([{ staffId: 9, sessionRoomId: 1 }, { staffId: 3, sessionRoomId: 2 }]));
    expect(out.map((c) => c.staffId)).toEqual([3, 9]);
  });
});

describe('noticeLines', () => {
  it('writes short plain lines with course, room, date and times', () => {
    const [change] = dutyChanges(data([]), data([{ staffId: 10, sessionRoomId: 2 }]));
    expect(noticeLines(change)).toEqual(['New duty: Course 2 (invented), Room 2, 2026-12-14 11:00 to 13:00.']);
  });

  it('says when a duty was removed', () => {
    const [change] = dutyChanges(data([{ staffId: 10, sessionRoomId: 1 }]), data([]));
    expect(noticeLines(change)).toEqual(['Duty removed: Course 1 (invented), Room 1, 2026-12-14 09:00 to 12:00.']);
  });
});
