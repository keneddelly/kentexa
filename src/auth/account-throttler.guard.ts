import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { normalizeTzPhone } from '../common/utils/phone.util';

/**
 * Sign-in limits count per ACCOUNT on the auth routes, not per internet address. Before,
 * everyone on one office Wi-Fi or mobile connection shared one allowance, so one person's
 * attempts blocked the others (owner report 2026-12-07). Every other route is unchanged:
 * it is still counted per address.
 */
@Injectable()
export class AccountThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    const path: string = req?.path || req?.url || '';
    if (path.startsWith('/auth/')) {
      const raw = req?.body?.identifier ?? req?.body?.phone ?? req?.body?.email;
      if (typeof raw === 'string' && raw.trim()) {
        const id = raw.includes('@') ? raw.trim().toLowerCase() : normalizeTzPhone(raw);
        if (id) return `acct:${id}`;
      }
    }
    return super.getTracker(req);
  }
}
