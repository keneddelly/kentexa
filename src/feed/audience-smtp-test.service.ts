import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import * as nodemailer from 'nodemailer';

const TEST_RECIPIENT = 'jumahsaa@gmail.com';

@Injectable()
export class AudienceSmtpTestService {
  private readonly logger = new Logger(AudienceSmtpTestService.name);

  async sendApprovedTest(): Promise<{ sent: boolean; recipient: string }> {
    const configuredRecipient = String(process.env.AUDIENCE_EMAIL_TEST_RECIPIENT || '').trim().toLowerCase();
    if (configuredRecipient !== TEST_RECIPIENT) {
      throw new ServiceUnavailableException('SMTP test recipient is not configured for the approved test address.');
    }

    const missing = ['MAIL_USER', 'MAIL_PASS'].filter((key) => !process.env[key]);
    if (missing.length) {
      throw new ServiceUnavailableException('SMTP test is unavailable; missing configuration: ' + missing.join(', '));
    }

    const transporter = nodemailer.createTransport({
      host: process.env.MAIL_HOST || 'smtp.gmail.com',
      port: Number.parseInt(process.env.MAIL_PORT || '587', 10),
      secure: process.env.MAIL_SECURE === 'true',
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 45000,
      auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS },
    });

    try {
      const info = await transporter.sendMail({
        from: '"Kentexa SMTP Test" <' + process.env.MAIL_USER + '>',
        to: TEST_RECIPIENT,
        subject: 'Kentexa email delivery test',
        text: 'This is a one-time technical email test from Kentexa. It confirms that the production SMTP service can submit a message. No action is required.',
        html: '<div style="font-family:Arial,sans-serif;max-width:520px;margin:24px auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px"><h2>Kentexa email test</h2><p>This is a one-time technical email test from Kentexa.</p><p>It confirms that the production SMTP service accepted a message for delivery.</p><p>No action is required.</p></div>',
      });
      this.logger.log('Approved SMTP test accepted by mail server; messageId=' + String(info.messageId || 'unknown'));
      return { sent: true, recipient: TEST_RECIPIENT };
    } catch (error) {
      const err = error as any;
      this.logger.error('Approved SMTP test failed: ' + String(err?.code || 'UNKNOWN') + ' ' + String(err?.responseCode || '') + ' ' + String(err?.message || error).slice(0, 400));
      throw new ServiceUnavailableException('SMTP test failed. Check production mail logs for the SMTP response.');
    } finally {
      transporter.close();
    }
  }
}
