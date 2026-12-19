import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditLogService } from '../audit-log/audit-log.service';
import {
  APPROVAL_TTL_MS, GROWTH_ACTIONS, GROWTH_LANGUAGES, GROWTH_PLATFORMS, LEAD_STATUSES,
  checkSendAllowed, contentHash, normalizeRecipient, scoreLead, ScoreInput,
} from './growth-rules';
import { KB_FEATURES, KB_VERSION } from './knowledge/kentexa-features';

/** Owner decision: approvers are listed by user id in GROWTH_APPROVER_USER_IDS. Empty = nobody can approve. */
export function growthApproverIds(): Set<number> {
  return new Set(String(process.env.GROWTH_APPROVER_USER_IDS || '')
    .split(',').map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0));
}

const isHttpUrl = (s: string) => /^https?:\/\/[^\s]+$/i.test(s);

@Injectable()
export class GrowthService {
  constructor(private readonly db: DataSource, private readonly audit: AuditLogService) {}

  knowledge() {
    return { version: KB_VERSION, approved: KB_VERSION >= 1, features: KB_FEATURES.map((f) => ({ key: f.key, title: f.title })) };
  }

  private async isSuppressed(platform: string, recipient: string): Promise<boolean> {
    const rows = await this.db.query(
      `SELECT 1 FROM public.growth_do_not_contact WHERE platform = $1 AND lower(recipient) = lower($2) LIMIT 1`,
      [platform, normalizeRecipient(recipient)]);
    return rows.length > 0;
  }

  async listLeads(status?: string) {
    if (status && !LEAD_STATUSES.includes(status as any)) throw new BadRequestException('status');
    const params: any[] = [];
    let where = '1=1';
    if (status) { params.push(status); where += ` AND status = $1`; }
    return this.db.query(
      `SELECT id, name, platform, "sourceUrl", category, location, status, score, "scoreBreakdown", notes, "createdAt", "updatedAt"
         FROM public.growth_leads WHERE ${where} ORDER BY COALESCE(score, -1) DESC, id DESC LIMIT 200`, params);
  }

  /** Drafts waiting for approval, or approved and not yet sent by hand. */
  async listDrafts(status?: string) {
    const allowed = ['draft', 'pending_approval', 'approved', 'rejected'];
    if (status && !allowed.includes(status)) throw new BadRequestException('status');
    const params: any[] = [];
    let where = '1=1';
    if (status) { params.push(status); where += ' AND d.status = $1'; }
    return this.db.query(
      `SELECT d.id, d."leadId", l.name AS "leadName", d.platform, d.recipient, d.action, d.language, d."featureKey",
              d.body, d."contentHash", d.status, d."createdAt",
              (SELECT a."expiresAt" FROM public.growth_approvals a WHERE a."draftId" = d.id AND NOT a.revoked ORDER BY a.id DESC LIMIT 1) AS "approvedUntil",
              EXISTS (SELECT 1 FROM public.growth_actions x WHERE x."draftId" = d.id) AS "sentByHand"
         FROM public.growth_drafts d JOIN public.growth_leads l ON l.id = d."leadId"
        WHERE ${where} ORDER BY d.id DESC LIMIT 200`, params);
  }

  async addLead(userId: number, body: any) {
    const name = String(body?.name ?? '').trim().slice(0, 160);
    const platform = String(body?.platform ?? '');
    const sourceUrl = String(body?.sourceUrl ?? '').trim().slice(0, 1000);
    if (!name) throw new BadRequestException('name');
    if (!GROWTH_PLATFORMS.includes(platform as any)) throw new BadRequestException('platform');
    if (!isHttpUrl(sourceUrl)) throw new BadRequestException('sourceUrl');
    if (await this.isSuppressed(platform, sourceUrl)) throw new ConflictException('do_not_contact');
    const category = String(body?.category ?? '').trim().slice(0, 60) || null;
    const location = String(body?.location ?? '').trim().slice(0, 120) || null;
    try {
      const [row] = await this.db.query(
        `INSERT INTO public.growth_leads (name, platform, "sourceUrl", category, location, "createdByUserId")
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, name, platform, "sourceUrl", status`,
        [name, platform, sourceUrl, category, location, userId]);
      await this.audit.record({ actorId: userId, actorRole: 'admin', action: 'growth.lead.add', entityType: 'growth_lead', entityId: row.id, newValue: { platform, sourceUrl } }).catch(() => {});
      return row;
    } catch (e: any) {
      if (e?.code === '23505') throw new ConflictException('duplicate');
      throw e;
    }
  }

  async updateLead(id: number, userId: number, body: any) {
    const sets: string[] = []; const params: any[] = [id];
    if (body?.status !== undefined) {
      if (!LEAD_STATUSES.includes(body.status)) throw new BadRequestException('status');
      params.push(body.status); sets.push(`status = $${params.length}`);
    }
    if (body?.notes !== undefined) {
      params.push(String(body.notes ?? '').trim().slice(0, 2000) || null); sets.push(`notes = $${params.length}`);
    }
    if (!sets.length) throw new BadRequestException('nothing to update');
    sets.push(`"updatedAt" = now()`);
    const [row] = await this.db.query(`UPDATE public.growth_leads SET ${sets.join(', ')} WHERE id = $1 RETURNING id, status, notes`, params);
    if (!row) throw new NotFoundException('lead');
    await this.audit.record({ actorId: userId, actorRole: 'admin', action: 'growth.lead.update', entityType: 'growth_lead', entityId: id, newValue: { status: body?.status } }).catch(() => {});
    return row;
  }

  async scoreLeadById(id: number, userId: number, dims: ScoreInput) {
    let result;
    try { result = scoreLead(dims); } catch (e: any) { throw new BadRequestException(e?.message || 'score'); }
    const [row] = await this.db.query(
      `UPDATE public.growth_leads SET score = $2, "scoreBreakdown" = $3::jsonb, "updatedAt" = now() WHERE id = $1 RETURNING id, score`,
      [id, result.total, JSON.stringify(result)]);
    if (!row) throw new NotFoundException('lead');
    await this.audit.record({ actorId: userId, actorRole: 'admin', action: 'growth.lead.score', entityType: 'growth_lead', entityId: id, newValue: { total: result.total, band: result.band } }).catch(() => {});
    return result;
  }

  private async leadOrThrow(id: number) {
    const [lead] = await this.db.query(`SELECT id, platform, "sourceUrl", status FROM public.growth_leads WHERE id = $1`, [id]);
    if (!lead) throw new NotFoundException('lead');
    return lead;
  }

  async createDraft(leadId: number, userId: number, body: any) {
    const lead = await this.leadOrThrow(leadId);
    if (KB_VERSION < 1) throw new ConflictException('knowledge_base_not_approved');
    const language = String(body?.language ?? '');
    const featureKey = String(body?.featureKey ?? '');
    const action = String(body?.action ?? '');
    const text = String(body?.body ?? '').normalize('NFC').trim();
    if (!GROWTH_LANGUAGES.includes(language as any)) throw new BadRequestException('language');
    if (!KB_FEATURES.some((f) => f.key === featureKey)) throw new BadRequestException('featureKey');
    if (!GROWTH_ACTIONS.includes(action as any)) throw new BadRequestException('action');
    if (text.length < 10 || text.length > 2000) throw new BadRequestException('body');
    if (await this.isSuppressed(lead.platform, lead.sourceUrl)) throw new ConflictException('do_not_contact');
    const hash = contentHash({ recipient: lead.sourceUrl, platform: lead.platform, action, body: text });
    const [row] = await this.db.query(
      `INSERT INTO public.growth_drafts ("leadId", language, "featureKey", body, recipient, platform, action, "contentHash", "kbVersion", "createdByUserId")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id, status, "contentHash"`,
      [leadId, language, featureKey, text, lead.sourceUrl, lead.platform, action, hash, KB_VERSION, userId]);
    return row;
  }

  async submitDraft(draftId: number, userId: number) {
    const [d] = await this.db.query(`SELECT id, "leadId", platform, recipient, status FROM public.growth_drafts WHERE id = $1`, [draftId]);
    if (!d) throw new NotFoundException('draft');
    if (d.status !== 'draft') throw new ConflictException('not_a_draft');
    if (await this.isSuppressed(d.platform, d.recipient)) throw new ConflictException('do_not_contact');
    await this.db.query(`UPDATE public.growth_drafts SET status = 'pending_approval' WHERE id = $1`, [draftId]);
    await this.db.query(`UPDATE public.growth_leads SET status = 'draft_ready', "updatedAt" = now() WHERE id = $1`, [d.leadId]);
    await this.audit.record({ actorId: userId, actorRole: 'admin', action: 'growth.draft.submit', entityType: 'growth_draft', entityId: draftId }).catch(() => {});
    return { id: draftId, status: 'pending_approval' };
  }

  async approveDraft(draftId: number, userId: number) {
    if (!growthApproverIds().has(Number(userId))) throw new ForbiddenException('not_an_approver');
    const [d] = await this.db.query(`SELECT id, recipient, platform, action, "contentHash", status FROM public.growth_drafts WHERE id = $1`, [draftId]);
    if (!d) throw new NotFoundException('draft');
    if (d.status !== 'pending_approval') throw new ConflictException('not_pending');
    if (await this.isSuppressed(d.platform, d.recipient)) throw new ConflictException('do_not_contact');
    const expires = new Date(Date.now() + APPROVAL_TTL_MS);
    const [ap] = await this.db.query(
      `INSERT INTO public.growth_approvals ("draftId", recipient, platform, action, "contentHash", "approvedByUserId", "expiresAt")
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, "expiresAt"`,
      [draftId, d.recipient, d.platform, d.action, d.contentHash, userId, expires]);
    await this.db.query(`UPDATE public.growth_drafts SET status = 'approved' WHERE id = $1`, [draftId]);
    await this.audit.record({ actorId: userId, actorRole: 'admin', action: 'growth.draft.approve', entityType: 'growth_draft', entityId: draftId, newValue: { approvalId: ap.id } }).catch(() => {});
    return { id: draftId, status: 'approved', approvalId: ap.id, expiresAt: ap.expiresAt };
  }

  async rejectDraft(draftId: number, userId: number) {
    if (!growthApproverIds().has(Number(userId))) throw new ForbiddenException('not_an_approver');
    const [row] = await this.db.query(
      `UPDATE public.growth_drafts SET status = 'rejected' WHERE id = $1 AND status = 'pending_approval' RETURNING id, "leadId"`, [draftId]);
    if (!row) throw new ConflictException('not_pending');
    await this.db.query(`UPDATE public.growth_leads SET status = 'rejected', "updatedAt" = now() WHERE id = $1`, [row.leadId]);
    await this.audit.record({ actorId: userId, actorRole: 'admin', action: 'growth.draft.reject', entityType: 'growth_draft', entityId: draftId }).catch(() => {});
    return { id: draftId, status: 'rejected' };
  }

  /** The person has sent the approved message by hand. Refused unless the gate passes now. */
  async markSentByHand(draftId: number, userId: number, note?: string) {
    const [d] = await this.db.query(
      `SELECT id, "leadId", recipient, platform, action, "contentHash", status FROM public.growth_drafts WHERE id = $1`, [draftId]);
    if (!d) throw new NotFoundException('draft');
    const [ap] = await this.db.query(
      `SELECT id, recipient, platform, action, "contentHash", "expiresAt", revoked FROM public.growth_approvals
        WHERE "draftId" = $1 ORDER BY id DESC LIMIT 1`, [draftId]);
    const gate = checkSendAllowed(ap ?? null, { recipient: d.recipient, platform: d.platform, action: d.action, contentHash: d.contentHash });
    if (!gate.ok) throw new ConflictException(`approval_${gate.reason}`);
    if (await this.isSuppressed(d.platform, d.recipient)) throw new ConflictException('do_not_contact');
    const [act] = await this.db.query(
      `INSERT INTO public.growth_actions ("draftId", "approvalId", note, "recordedByUserId") VALUES ($1,$2,$3,$4) RETURNING id, status`,
      [draftId, ap.id, String(note ?? '').trim().slice(0, 500) || null, userId]);
    await this.db.query(`UPDATE public.growth_leads SET status = 'contacted', "updatedAt" = now() WHERE id = $1`, [d.leadId]);
    await this.audit.record({ actorId: userId, actorRole: 'admin', action: 'growth.draft.sent_by_hand', entityType: 'growth_draft', entityId: draftId, newValue: { actionId: act.id } }).catch(() => {});
    return { id: act.id, status: act.status };
  }

  async listDnc() {
    return this.db.query(`SELECT id, platform, recipient, reason, "createdAt" FROM public.growth_do_not_contact ORDER BY id DESC LIMIT 500`);
  }

  async addDnc(userId: number, body: any) {
    const platform = String(body?.platform ?? '');
    const recipient = normalizeRecipient(String(body?.recipient ?? ''));
    const reason = String(body?.reason ?? '').trim().slice(0, 300) || null;
    if (!GROWTH_PLATFORMS.includes(platform as any)) throw new BadRequestException('platform');
    if (!recipient) throw new BadRequestException('recipient');
    const [row] = await this.db.query(
      `INSERT INTO public.growth_do_not_contact (platform, recipient, reason, "createdByUserId") VALUES ($1,$2,$3,$4)
       ON CONFLICT (platform, lower(recipient)) DO UPDATE SET reason = EXCLUDED.reason RETURNING id, platform, recipient`,
      [platform, recipient, reason, userId]);
    await this.audit.record({ actorId: userId, actorRole: 'admin', action: 'growth.dnc.add', entityType: 'growth_do_not_contact', entityId: row.id }).catch(() => {});
    return row;
  }
}
