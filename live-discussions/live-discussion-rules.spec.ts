import { canGoLive, canMoveStatus, cleanLiveDescription, cleanLiveTitle, isLiveStatus, validEventTimes, LIVE_TITLE_MAX } from './live-discussion-rules';

describe('live discussion rules', () => {
  it('moves forward through upcoming, active, ended, archived', () => {
    expect(canMoveStatus('upcoming', 'active')).toBe(true);
    expect(canMoveStatus('active', 'ended')).toBe(true);
    expect(canMoveStatus('ended', 'archived')).toBe(true);
    expect(canMoveStatus('upcoming', 'archived')).toBe(true);
  });

  it('does not move backwards or out of archived', () => {
    expect(canMoveStatus('active', 'upcoming')).toBe(false);
    expect(canMoveStatus('ended', 'active')).toBe(false);
    expect(canMoveStatus('archived', 'active')).toBe(false);
    expect(canMoveStatus('upcoming', 'ended')).toBe(false);
  });

  it('accepts only known statuses', () => {
    expect(isLiveStatus('active')).toBe(true);
    expect(isLiveStatus('live')).toBe(false);
    expect(isLiveStatus(undefined)).toBe(false);
  });

  it('cleans and limits the title', () => {
    expect(cleanLiveTitle('  Simba v Yanga   derby ')).toBe('Simba v Yanga derby');
    expect(() => cleanLiveTitle('ab')).toThrow('TITLE_TOO_SHORT');
    expect(() => cleanLiveTitle('x'.repeat(LIVE_TITLE_MAX + 1))).toThrow('TITLE_TOO_LONG');
  });

  it('treats an empty description as none', () => {
    expect(cleanLiveDescription('   ')).toBeNull();
    expect(cleanLiveDescription(null)).toBeNull();
    expect(cleanLiveDescription(' hello ')).toBe('hello');
  });

  it('requires the end after the start only when both are given', () => {
    const a = new Date('2026-12-14T16:00:00Z');
    const b = new Date('2026-12-14T18:00:00Z');
    expect(validEventTimes(a, b)).toBe(true);
    expect(validEventTimes(b, a)).toBe(false);
    expect(validEventTimes(null, a)).toBe(true);
  });

  it('lets a verified creator go live with 500 followers or admin approval only', () => {
    expect(canGoLive({ verified: true, followers: 500, approved: false })).toBe(true);
    expect(canGoLive({ verified: true, followers: 499, approved: false })).toBe(false);
    expect(canGoLive({ verified: true, followers: 3, approved: true })).toBe(true);
    expect(canGoLive({ verified: false, followers: 5000, approved: true })).toBe(false);
  });
});
