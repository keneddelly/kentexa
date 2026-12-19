import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { MailService } from '../mail/mail.service';

const TEST_RECIPIENT = 'jumahsaa@gmail.com';

@Injectable()
export class AudienceSmtpTestService {
  private readonly logger = new Logger(AudienceSmtpTestService.name);
  constructor(private readonly mail: MailService) {}

  async sendApprovedTest(): Promise<{ sent: boolean; recipient: string }> {
    const configuredRecipient = String(process.env.AUDIENCE_EMAIL_TEST_RECIPIENT || '').trim().toLowerCase();
    if (configuredRecipient !== TEST_RECIPIENT) {
      throw new ServiceUnavailableException('SMTP test recipient is not configured for the approved test address.');
    }

    const result = await this.mail.sendSmtpTest(TEST_RECIPIENT);
    if (!result.accepted) {
      this.logger.error('Approved SMTP test failed through the shared MailService transporter: ' + String(result.error || 'unknown error'));
      throw new ServiceUnavailableException('SMTP test failed. Check production mail logs for the SMTP response.');
    }
    this.logger.log('Approved SMTP test accepted through the shared MailService transporter.');
    return { sent: true, recipient: TEST_RECIPIENT };
  }
}
