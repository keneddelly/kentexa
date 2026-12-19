import { Injectable, ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';

const CAMPAIGN_ID = 2;
const STALLED_BEFORE = new Date('2026-12-18T21:00:00.000Z');
const EXPECTED_STALLED_COUNT = 100;
const REASON = 'Delivery outcome is ambiguous after worker interruption. Not automatically retried; manual review required.';

@Injectable()
export class AudienceCampaignRecoveryService {
  constructor(private readonly dataSource: DataSource) {}

  async classifyKnownStalledDeliveries() {
    return this.dataSource.transaction(async (manager) => {
      // Serialize this one-time reconciliation and fail closed if production data differs.
      await manager.query('SELECT pg_advisory_xact_lock($1, $2)', [20261218, CAMPAIGN_ID]);
      const already = await manager.query(
        `SELECT COUNT(*)::int AS count
         FROM public.audience_email_campaign_delivery
         WHERE "campaignId" = $1 AND status = 'unknown'
           AND "claimedAt" IS NULL AND "lastError" = $2`,
        [CAMPAIGN_ID, REASON],
      );
      if (Number(already[0]?.count) === EXPECTED_STALLED_COUNT) {
        return { campaignId: CAMPAIGN_ID, updated: 0, alreadyReconciled: true, status: 'unknown' };
      }
      if (Number(already[0]?.count) !== 0) {
        throw new ConflictException('Recovery stopped: matching unknown records already exist but the count is not the expected 100.');
      }

      const rows = await manager.query(
        `SELECT id FROM public.audience_email_campaign_delivery
         WHERE "campaignId" = $1 AND status = 'sending'
           AND "claimedAt" < $2
           AND "smtpAcceptedAt" IS NULL AND "smtpMessageId" IS NULL
           AND "sentAt" IS NULL
         ORDER BY id
         FOR UPDATE`,
        [CAMPAIGN_ID, STALLED_BEFORE],
      );
      if (rows.length !== EXPECTED_STALLED_COUNT) {
        throw new ConflictException(
          `Recovery stopped without changes: expected exactly 100 matching stalled records, found ${rows.length}.`,
        );
      }

      // PostgreSQL bigint columns are returned by node-postgres as strings.
      // Keep IDs as strings and compare against bigint[], not int[].
      const ids = rows.map((row: { id: string | number }) => String(row.id));
      const updated = await manager.query(
        `UPDATE public.audience_email_campaign_delivery
         SET status = 'unknown', "claimedAt" = NULL, "lastError" = $3
         WHERE "campaignId" = $1 AND id = ANY($2::bigint[])
           AND status = 'sending'
           AND "claimedAt" < $4
           AND "smtpAcceptedAt" IS NULL AND "smtpMessageId" IS NULL
           AND "sentAt" IS NULL
         RETURNING id`,
        [CAMPAIGN_ID, ids, REASON, STALLED_BEFORE],
      );
      if (updated.length !== EXPECTED_STALLED_COUNT) {
        throw new ConflictException('Recovery stopped: not all 100 locked records matched the safety conditions.');
      }
      return { campaignId: CAMPAIGN_ID, updated: updated.length, alreadyReconciled: false, status: 'unknown' };
    });
  }
}
