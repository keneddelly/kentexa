import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { LiveDiscussionsService } from './live-discussions.service';

// Owner 2026-12-15: the organiser sets the cover, one summary line and the score of the room.
describe('live discussion details (organiser only)', () => {
  function service(organiserUserId: number) {
    let saved: any = null;
    const db: any = {
      query: jest.fn(async (sql: string, params: any[]) => {
        if (sql.includes('SELECT "organiserUserId"')) return [{ organiserUserId, eventDetails: { keep: 1 } }];
        if (sql.includes('UPDATE public.live_discussion SET "eventDetails"')) { saved = JSON.parse(params[1]); return []; }
        if (sql.includes('FROM public.live_discussion d')) return [{ id: 7, eventDetails: saved }];
        return [];
      }),
    };
    const s = new LiveDiscussionsService(db);
    return { s, saved: () => saved };
  }

  it('refuses someone who is not the organiser and not an admin', async () => {
    const { s } = service(5);
    await expect(s.updateDetails(7, { summary: 'x' }, 9, false)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lets the organiser set cover, summary and score, and keeps existing fields', async () => {
    const { s, saved } = service(5);
    await s.updateDetails(7, {
      coverImageUrl: 'https://cdn.example.com/c.jpg',
      summary: 'Simba wanaongoza',
      score: { homeName: 'Simba', awayName: 'Yanga', home: 1, away: 0, minute: "34'", note: 'Goli: Chama' },
    }, 5, false);
    expect(saved()).toMatchObject({
      keep: 1,
      coverImageUrl: 'https://cdn.example.com/c.jpg',
      summary: 'Simba wanaongoza',
      score: { homeName: 'Simba', awayName: 'Yanga', home: 1, away: 0, minute: "34'", note: 'Goli: Chama' },
    });
  });

  it('keeps up to three short category detail lines', async () => {
    const { s, saved } = service(5);
    await s.updateDetails(7, { facts: ['Duka la Mama', '0712 000 000', 'Kariakoo', 'ziada'] }, 5, false);
    expect(saved().facts).toEqual(['Duka la Mama', '0712 000 000', 'Kariakoo']);
  });

  it('lets an admin edit any room', async () => {
    const { s, saved } = service(5);
    await s.updateDetails(7, { summary: 'Admin' }, 99, true);
    expect(saved().summary).toBe('Admin');
  });

  it('refuses a cover link that is not https or a site path', async () => {
    const { s } = service(5);
    await expect(s.updateDetails(7, { coverImageUrl: 'javascript:alert(1)' }, 5, false)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('keeps scores between 0 and 99 and bounds the text', async () => {
    const { s, saved } = service(5);
    await s.updateDetails(7, { summary: 'a'.repeat(500), score: { home: 250, away: -3, homeName: 'S'.repeat(80) } }, 5, false);
    expect(saved().score.home).toBe(0);
    expect(saved().score.away).toBe(0);
    expect(saved().summary.length).toBe(200);
    expect(saved().score.homeName.length).toBe(30);
  });
});
