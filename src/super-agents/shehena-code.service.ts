import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomInt } from 'crypto';
import { DataSource } from 'typeorm';

/**
 * Shehena hand-over code (owner approved 2026-11-02, sketch "Hand-over Codes").
 *
 * When an office dispatches a shehena, KenteXa makes one 6-digit code. The sending staff
 * write it on the package and the receiving office gets it in the dispatch SMS.
 *   - Office -> transport: a transporter on KenteXa types it to confirm "Nimepokea shehena"
 *     (a bus that is not on KenteXa: nothing changes, the office types the ticket).
 *   - Transport -> receiving office: the office types it and every parcel in the shehena
 *     arrives in one step; a lost label: receive without it by giving a reason (saved).
 * Five wrong codes stop code entry for that shehena (the reason path stays open).
 * Before migration 1794400000000 runs, everything here is off and nothing changes.
 */
export const SHEHENA_CODE_MAX_ATTEMPTS = 5;

export const SHEHENA_CODE_MESSAGES = {
  wrong: 'Namba ya shehena si sahihi. Angalia namba iliyoandikwa kwenye mzigo.',
  locked: 'Umekosea namba mara 5. Pokea kwa kueleza sababu (mf. lebo imepotea).',
  needCodeOrReason: 'Andika namba ya shehena, au eleza kwa nini huna namba.',
  reasonShort: 'Eleza sababu kwa maneno machache (angalau herufi 5).',
  notYours: 'Shehena hii haiji kwenye ofisi yako.',
  notCarrier: 'Shehena hii haijapakiwa kwenye usafiri wako.',
  notOnTheWay: 'Shehena hii haiko njiani tena.',
  missing: 'Shehena haipatikani.',
} as const;

export const newShehenaCode = () => String(randomInt(100000, 1000000));

/** Pure: is this what the person typed? Spaces are ignored. */
export const sameShehenaCode = (stored: string | null | undefined, typed: unknown) =>
  !!stored && typeof typed === 'string' && typed.replace(/\s+/g, '') === stored;

@Injectable()
export class ShehenaCodeService {
  private columnReady = false;
  private checkedAt = 0;

  constructor(private readonly db: DataSource) {}

  /** bulk_shipment."handoverCode" exists once migration 1794400000000 ran. */
  async ready(): Promise<boolean> {
    if (!this.columnReady && Date.now() - this.checkedAt > 60_000) {
      this.checkedAt = Date.now();
      try {
        const [row] = await this.db.query(`SELECT 1 AS ok FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'bulk_shipment' AND column_name = 'handoverCode'`);
        this.columnReady = Boolean(row?.ok);
      } catch { this.columnReady = false; }
    }
    return this.columnReady;
  }

  /** Called once the shehena is dispatched: its code (kept if it already has one), or null before the migration. */
  async issue(bulkId: number): Promise<string | null> {
    if (!(await this.ready())) return null;
    const [row] = await this.db.query(
      `UPDATE public.bulk_shipment SET "handoverCode" = COALESCE("handoverCode", $2) WHERE id = $1 RETURNING "handoverCode"`,
      [bulkId, newShehenaCode()]);
    return row?.handoverCode ?? null;
  }

  /** The sending office's own dispatched shehena with their codes (to write on the package again). */
  async sentBy(officeId: number) {
    if (!(await this.ready())) return [];
    const rows: any[] = await this.db.query(
      `SELECT b.id, b."shipmentCode", b."destinationCity", b."totalParcels", b."handoverCode", b.status::text AS status,
              b."dispatchTime", b."transportCompany", b."transportConfirmedAt", b."arrivedTime"
         FROM public.bulk_shipment b
        WHERE b."superAgentId" = $1 AND b.status::text IN ('dispatched', 'arrived')
        ORDER BY b."dispatchTime" DESC NULLS LAST LIMIT 20`, [officeId]);
    return rows.map((r) => ({ ...r, id: Number(r.id), totalParcels: Number(r.totalParcels) || 0 }));
  }

  /** Shehena on the way to this office (never the code: it is on the package and in the office's SMS). */
  async incomingFor(officeId: number) {
    if (!(await this.ready())) return [];
    const rows: any[] = await this.db.query(
      `SELECT b.id, b."shipmentCode", b."originCity", b."totalParcels", b."dispatchTime", b."transportCompany",
              b."transportRef", b."transportConfirmedAt", o."businessName" AS "fromOffice", o.phone AS "fromPhone"
         FROM public.bulk_shipment b
         LEFT JOIN public.super_agent o ON o.id = b."superAgentId"
        WHERE b."lastMileSuperAgentId" = $1 AND b.status::text = 'dispatched'
        ORDER BY b."dispatchTime" ASC NULLS LAST LIMIT 30`, [officeId]);
    return rows.map((r) => ({ ...r, id: Number(r.id), totalParcels: Number(r.totalParcels) || 0 }));
  }

  /** Serialize code checks so concurrent wrong attempts cannot bypass the five-attempt lock. */
  private async checkCode(bulk: any, code: unknown) {
    const outcome = await this.db.transaction(async (manager) => {
      const [current] = await manager.query(
        `SELECT "handoverCode", "codeAttempts" FROM public.bulk_shipment WHERE id = $1 FOR UPDATE`,
        [bulk.id],
      );
      if (!current) return { missing: true as const };
      const attempts = Number(current.codeAttempts) || 0;
      if (attempts >= SHEHENA_CODE_MAX_ATTEMPTS) return { locked: true as const };
      if (sameShehenaCode(current.handoverCode, code)) return { valid: true as const };
      const nextAttempts = attempts + 1;
      await manager.query(
        `UPDATE public.bulk_shipment SET "codeAttempts" = $2 WHERE id = $1`,
        [bulk.id, nextAttempts],
      );
      return { wrong: true as const, locked: nextAttempts >= SHEHENA_CODE_MAX_ATTEMPTS };
    });
    if ('missing' in outcome) throw new NotFoundException(SHEHENA_CODE_MESSAGES.missing);
    if ('locked' in outcome && outcome.locked) throw new BadRequestException(SHEHENA_CODE_MESSAGES.locked);
    if ('wrong' in outcome) throw new BadRequestException(SHEHENA_CODE_MESSAGES.wrong);
  }

  private async bulk(bulkId: number) {
    if (!(await this.ready())) throw new NotFoundException(SHEHENA_CODE_MESSAGES.missing);
    const [b] = await this.db.query(
      `SELECT id, status::text AS status, "superAgentId", "lastMileSuperAgentId", "transportProviderId", "handoverCode",
              "codeAttempts", "transportConfirmedAt", "destinationCity", "transportCompany"
         FROM public.bulk_shipment WHERE id = $1`, [bulkId]);
    if (!b) throw new NotFoundException(SHEHENA_CODE_MESSAGES.missing);
    return b;
  }

  /**
   * Office -> transport: the transporter on KenteXa (the one the office loaded it onto)
   * types the code. Returns the shehena's parcels for the waybill note.
   */
  async transporterConfirm(userId: number, bulkId: number, code: unknown) {
    if (!(await this.ready())) throw new NotFoundException(SHEHENA_CODE_MESSAGES.missing);
    // Lock the shehena across code validation and confirmation. Without one
    // transaction, two concurrent valid requests can both pass checkCode()
    // and both report replay=false; a stale preflight can also race arrival.
    const outcome = await this.db.transaction(async (manager) => {
      const [b] = await manager.query(
        `SELECT id, status::text AS status, "transportProviderId", "handoverCode",
                "codeAttempts", "transportConfirmedAt"
           FROM public.bulk_shipment WHERE id = $1 FOR UPDATE`, [bulkId]);
      if (!b) return { kind: 'missing' as const };
      const [carrier] = b.transportProviderId == null ? [] : await manager.query(
        `SELECT id, name FROM public.transport_provider WHERE id = $1 AND "userId" = $2`,
        [b.transportProviderId, userId]);
      if (!carrier) return { kind: 'not_carrier' as const };
      if (b.transportConfirmedAt) {
        return { kind: 'replay' as const, id: Number(b.id), confirmedAt: b.transportConfirmedAt, carrierName: String(carrier.name) };
      }
      if (b.status !== 'dispatched') return { kind: 'not_on_the_way' as const };
      const attempts = Number(b.codeAttempts) || 0;
      if (attempts >= SHEHENA_CODE_MAX_ATTEMPTS) return { kind: 'locked' as const };
      if (!sameShehenaCode(b.handoverCode, code)) {
        const nextAttempts = attempts + 1;
        await manager.query(
          `UPDATE public.bulk_shipment SET "codeAttempts" = $2 WHERE id = $1`,
          [b.id, nextAttempts]);
        return { kind: nextAttempts >= SHEHENA_CODE_MAX_ATTEMPTS ? 'locked' as const : 'wrong' as const };
      }
      // Lock every parcel in the batch and verify the whole set before recording
      // custody. The batch confirmation and parcel-level custody evidence must
      // commit together; otherwise the carrier could appear confirmed while
      // the receiving hub has no auditable previous custodian.
      const parcels: any[] = await manager.query(
        `SELECT id, status::text AS status, "superAgentId", "trackingNumber"
           FROM public.parcel WHERE "bulkShipmentId" = $1 ORDER BY id FOR UPDATE`,
        [b.id]);
      if (!parcels.length || parcels.some((p) =>
        !['dispatched', 'in_transit'].includes(String(p.status)) ||
        p.superAgentId == null)) return { kind: 'conflict' as const };
      const [row] = await manager.query(
        `UPDATE public.bulk_shipment SET "transportConfirmedAt" = now()
          WHERE id = $1 AND "transportConfirmedAt" IS NULL RETURNING "transportConfirmedAt"`,
        [b.id]);
      if (!row?.transportConfirmedAt) return { kind: 'conflict' as const };
      for (const parcel of parcels) {
        const inserted = await manager.query(
          `INSERT INTO public.parcel_custody_event
            ("parcelId", "eventKind", "operationKey", "fromCustodianType", "fromCustodianId",
             "toCustodianType", "toCustodianId", "actorSource", "actorUserId",
             "actorProviderId", "hubId", "evidenceRef", "recordedAt")
           VALUES ($1, 'transport_provider_collected', $2, 'super_agent', $3,
                   'transport_provider', $4, 'transport_provider', $5, $4, $3, $6, now())
           ON CONFLICT ("parcelId", "operationKey") DO NOTHING
           RETURNING id`,
          [parcel.id, `shehena-transporter-collected:${b.id}:${carrier.id}`,
            parcel.superAgentId, carrier.id, userId, `shehena:${b.id}`]);
        if (!inserted?.length) {
          throw new ConflictException('Parcel already has conflicting Shehena custody evidence');
        }
      }
      return { kind: 'confirmed' as const, id: Number(b.id), confirmedAt: row.transportConfirmedAt, carrierName: String(carrier.name) };
    });
    if (outcome.kind === 'missing') throw new NotFoundException(SHEHENA_CODE_MESSAGES.missing);
    if (outcome.kind === 'not_carrier') throw new ForbiddenException(SHEHENA_CODE_MESSAGES.notCarrier);
    if (outcome.kind === 'not_on_the_way') throw new ConflictException(SHEHENA_CODE_MESSAGES.notOnTheWay);
    if (outcome.kind === 'locked') throw new BadRequestException(SHEHENA_CODE_MESSAGES.locked);
    if (outcome.kind === 'wrong') throw new BadRequestException(SHEHENA_CODE_MESSAGES.wrong);
    if (outcome.kind === 'conflict') throw new ConflictException('Shehena confirmation changed; refresh and try again.');
    if (outcome.kind === 'replay') return { id: outcome.id, confirmedAt: outcome.confirmedAt, carrierName: outcome.carrierName, replay: true };
    return { id: outcome.id, confirmedAt: outcome.confirmedAt, carrierName: outcome.carrierName, replay: false };
  }

  /**
   * Transport -> receiving office: the code, or a reason when the label is lost. Returns the
   * parcels still to receive; the caller receives each one with the normal arrival rule.
   */
  async checkReceive(officeId: number, bulkId: number, input: { code?: unknown; reason?: unknown }) {
    const b = await this.bulk(bulkId);
    if (Number(b.lastMileSuperAgentId) !== Number(officeId)) throw new ForbiddenException(SHEHENA_CODE_MESSAGES.notYours);
    if (b.status !== 'dispatched') throw new ConflictException(SHEHENA_CODE_MESSAGES.notOnTheWay);
    const code = typeof input?.code === 'string' ? input.code.trim() : '';
    const reason = typeof input?.reason === 'string' ? input.reason.trim().slice(0, 300) : '';
    if (code) await this.checkCode(b, code);
    else if (!reason) throw new BadRequestException(SHEHENA_CODE_MESSAGES.needCodeOrReason);
    else if (reason.length < 5) throw new BadRequestException(SHEHENA_CODE_MESSAGES.reasonShort);
    const parcels: any[] = await this.db.query(
      `SELECT "trackingNumber", status::text AS status FROM public.parcel
        WHERE "bulkShipmentId" = $1 ORDER BY id`, [b.id]);
    if (parcels.length === 0) {
      throw new ConflictException('Shehena haina vifurushi vya kupokea.');
    }
    // AWAITING_BUYER is the canonical completed destination receipt. Only
    // dispatched/in-transit/arrived parcels may be newly received; any other
    // state is surfaced as skipped instead of silently completing the batch.
    const receivable = new Set(['dispatched', 'in_transit', 'arrived_at_hub']);
    const trackingNumbers = parcels
      .filter((p) => receivable.has(String(p.status)))
      .map((p) => String(p.trackingNumber));
    const skippedTrackingNumbers = parcels
      .filter((p) => !receivable.has(String(p.status)) && String(p.status) !== 'awaiting_buyer')
      .map((p) => String(p.trackingNumber));
    return { withCode: !!code, reason: code ? null : reason, trackingNumbers, skippedTrackingNumbers };
  }

  async markArrived(bulkId: number, reason: string | null) {
    // Re-check completion in the write itself. A parcel may have changed after
    // checkReceive() read the batch, so never hide a partially received shehena.
    const rows = await this.db.query(
      `UPDATE public.bulk_shipment b
          SET status = 'arrived',
              "arrivedTime" = COALESCE(b."arrivedTime", now()),
              "receivedWithoutCodeReason" = $2
        WHERE b.id = $1
          AND b.status::text = 'dispatched'
          AND EXISTS (
            SELECT 1 FROM public.parcel p WHERE p."bulkShipmentId" = b.id
          )
          AND NOT EXISTS (
            SELECT 1 FROM public.parcel p
             WHERE p."bulkShipmentId" = b.id
               AND p.status::text <> 'awaiting_buyer'
          )
        RETURNING b.id`,
      [bulkId, reason],
    );
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new ConflictException('Shehena bado ina vifurushi ambavyo havijathibitishwa kupokelewa. Kagua tena kabla ya kukamilisha.');
    }
  }
}
