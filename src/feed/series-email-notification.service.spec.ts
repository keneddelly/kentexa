import { SeriesEmailNotificationService } from './series-email-notification.service';

describe('SeriesEmailNotificationService', () => {
  const previous = {
    enabled: process.env.SERIES_EMAIL_NOTIFICATIONS_ENABLED,
    user: process.env.MAIL_USER,
    pass: process.env.MAIL_PASS,
    secret: process.env.JWT_SECRET,
  };

  afterEach(() => {
    if (previous.enabled === undefined) delete process.env.SERIES_EMAIL_NOTIFICATIONS_ENABLED;
    else process.env.SERIES_EMAIL_NOTIFICATIONS_ENABLED = previous.enabled;
    if (previous.user === undefined) delete process.env.MAIL_USER;
    else process.env.MAIL_USER = previous.user;
    if (previous.pass === undefined) delete process.env.MAIL_PASS;
    else process.env.MAIL_PASS = previous.pass;
    if (previous.secret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previous.secret;
  });

  it('sends a queued episode update and marks the outbox row sent', async () => {
    process.env.SERIES_EMAIL_NOTIFICATIONS_ENABLED = 'true';
    process.env.MAIL_USER = 'mailer@example.test';
    process.env.MAIL_PASS = 'test-password';
    process.env.JWT_SECRET = 'test-signing-secret';

    const claimed = [{ id: '91', subscriptionId: 12, postId: 44, attempts: 1 }];
    const db: any = {
      transaction: jest.fn(async (work: any) => work({ query: jest.fn(async () => claimed) })),
      query: jest.fn(async (sql: string) => {
        if (sql.includes('SELECT sub.email')) return [{
          email: 'reader@example.test',
          subscriptionId: 12,
          seriesId: 7,
          seriesTitle: 'Business Conversations',
          episodeTitle: 'The Cashless Economy',
          postTitle: 'Episode 4',
        }];
        return [];
      }),
    };
    const mail = { sendPostDigest: jest.fn().mockResolvedValue(true) };
    const service = new SeriesEmailNotificationService(db, mail as any);

    await expect(service.dispatchPending()).resolves.toEqual({ sent: 1, failed: 0, skipped: 0 });
    expect(mail.sendPostDigest).toHaveBeenCalledTimes(1);
    expect(mail.sendPostDigest.mock.calls[0][0]).toBe('reader@example.test');
    expect(mail.sendPostDigest.mock.calls[0][1]).toContain('Business Conversations');
    expect(mail.sendPostDigest.mock.calls[0][2]).toContain('The Cashless Economy');
    expect(mail.sendPostDigest.mock.calls[0][3]).toContain('/series/email-subscriptions/unsubscribe?token=');
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining("SET status = 'sent'"),
      ['91'],
    );
  });

  it('does not send or query the database when explicitly disabled', async () => {
    process.env.SERIES_EMAIL_NOTIFICATIONS_ENABLED = 'false';
    const db: any = { query: jest.fn(), transaction: jest.fn() };
    const mail = { sendPostDigest: jest.fn() };
    const service = new SeriesEmailNotificationService(db, mail as any);

    await expect(service.dispatchPending()).resolves.toEqual({ sent: 0, failed: 0, skipped: 0 });
    expect(db.query).not.toHaveBeenCalled();
    expect(mail.sendPostDigest).not.toHaveBeenCalled();
  });
});
