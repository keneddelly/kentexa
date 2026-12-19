import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { createHmac, timingSafeEqual } from 'crypto';
import { MailService } from '../mail/mail.service';
import { FRONTEND_URL } from '../config/urls.config';

const BATCH = 4;
const MAX_ATTEMPTS = 4;
const clean = (v: unknown) => String(v ?? '').trim();
const escapeHtml = (v: string) => v.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] as string));
@Injectable()
export class AudienceEmailCampaignService {
  private readonly logger = new Logger(AudienceEmailCampaignService.name);
  private running = false;
  constructor(private readonly db: DataSource, private readonly mail: MailService) {}

  private token(subscriberId: number): string {
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new Error('JWT_SECRET is not configured');
    const payload = Buffer.from(String(subscriberId)).toString('base64url');
    const signature = createHmac('sha256', secret).update(payload).digest('base64url');
    return payload + '.' + signature;
  }
  private verifyToken(token: string): number | null {
    try {
      const [payload, signature] = String(token || '').split('.');
      if (!payload || !signature || !process.env.JWT_SECRET) return null;
      const expected = createHmac('sha256', process.env.JWT_SECRET).update(payload).digest();
      const actual = Buffer.from(signature, 'base64url');
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
      const id = Number(Buffer.from(payload, 'base64url').toString('utf8'));
      return Number.isSafeInteger(id) && id > 0 ? id : null;
    } catch { return null; }
  }

  async list() {
    return this.db.query(`SELECT c.id,c.name,c.subject,c.status,c."recipientCount",c."sentCount",c."failedCount",c."queuedAt",c."completedAt",c."createdAt",
      COUNT(d.id)::int AS "deliveryCount",
      COUNT(d.id) FILTER (WHERE d.status='pending')::int AS pending,
      COUNT(d.id) FILTER (WHERE d.status='sent')::int AS sent,
      COUNT(d.id) FILTER (WHERE d.status='failed')::int AS failed,
      COUNT(d.id) FILTER (WHERE d.status='unknown')::int AS unknown
      FROM public.audience_email_campaign c LEFT JOIN public.audience_email_campaign_delivery d ON d."campaignId"=c.id
      GROUP BY c.id ORDER BY c.id DESC LIMIT 100`);
  }

  async create(body: any, adminId?: number) {
    const name=clean(body?.name).slice(0,160), subject=clean(body?.subject).slice(0,200), message=clean(body?.body);
    if (!name || !subject || !message) throw new BadRequestException('Jaza jina la kampeni, subject na ujumbe.');
    if (message.length > 12000) throw new BadRequestException('Ujumbe ni mrefu sana (kiwango ni herufi 12,000).');
    const rows=await this.db.query(`INSERT INTO public.audience_email_campaign(name,subject,body,"createdBy") VALUES($1,$2,$3,$4) RETURNING id,name,subject,body,status,"createdAt"`,[name,subject,message,adminId || null]);
    return rows[0];
  }

  async preview(id: number) {
    const rows=await this.db.query(`SELECT id,name,subject,body,status FROM public.audience_email_campaign WHERE id=$1`,[id]);
    if (!rows.length) throw new NotFoundException('Kampeni haijapatikana.');
    const [eligible]=await this.db.query(`SELECT COUNT(*)::int AS count FROM public.audience_subscriber
      WHERE status='active' AND "consentStatus"='verified' AND "consentedAt" IS NOT NULL AND "consentEvidence" IS NOT NULL`);
    return {campaign:rows[0],eligibleRecipients:eligible.count};
  }

  async queue(id: number) {
    return this.db.transaction(async manager => {
      const rows=await manager.query(`SELECT * FROM public.audience_email_campaign WHERE id=$1 FOR UPDATE`,[id]);
      const campaign=rows[0];
      if (!campaign) throw new NotFoundException('Kampeni haijapatikana.');
      if (campaign.status !== 'draft') throw new BadRequestException('Kampeni hii tayari imewekwa kwenye foleni au imefungwa.');
      const inserted=await manager.query(`INSERT INTO public.audience_email_campaign_delivery("campaignId","subscriberId")
        SELECT $1,s.id FROM public.audience_subscriber s
        WHERE s.status='active' AND s."consentStatus"='verified' AND s."consentedAt" IS NOT NULL AND s."consentEvidence" IS NOT NULL
        ON CONFLICT("campaignId","subscriberId") DO NOTHING RETURNING id`,[id]);
      if (!inserted.length) throw new BadRequestException('Hakuna subscriber mwenye ruhusa ya marketing iliyothibitishwa. Hakuna email iliyotumwa.');
      await manager.query(`UPDATE public.audience_email_campaign SET status='sending',"recipientCount"=$2,"queuedAt"=now(),"updatedAt"=now() WHERE id=$1`,[id,inserted.length]);
      return {id,queued:inserted.length,status:'sending'};
    });
  }

  async cancel(id: number) {
    const rows=await this.db.query(`UPDATE public.audience_email_campaign SET status='cancelled',"updatedAt"=now()
      WHERE id=$1 AND status IN ('draft','sending') RETURNING id,status`,[id]);
    if (!rows.length) throw new BadRequestException('Kampeni haiwezi kusitishwa katika hali yake ya sasa.');
    await this.db.query(`UPDATE public.audience_email_campaign_delivery SET status='failed',"lastError"='Campaign cancelled',"claimedAt"=NULL
      WHERE "campaignId"=$1 AND status='pending'`,[id]);
    return rows[0];
  }

  async unsubscribePage(token: string): Promise<string> {
    if (!this.verifyToken(token)) return '<!doctype html><html><body><h2>Link si sahihi au imeisha muda.</h2></body></html>';
    return '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="font-family:Arial;max-width:520px;margin:48px auto;padding:20px"><h2>Unsubscribe from Kentexa emails</h2><p>Confirm below to stop marketing emails from Kentexa.</p><form method="post" action="/audience-subscribers/unsubscribe"><input type="hidden" name="token" value="'+escapeHtml(token)+'"><button style="padding:12px 18px;background:#111827;color:white;border:0;border-radius:8px">Unsubscribe</button></form></body></html>';
  }
  async unsubscribe(token: string) {
    const id=this.verifyToken(token);
    if (!id) throw new BadRequestException('Unsubscribe link si sahihi.');
    const rows=await this.db.query(`UPDATE public.audience_subscriber SET status='unsubscribed',"updatedAt"=now() WHERE id=$1 RETURNING id`,[id]);
    if (!rows.length) throw new NotFoundException('Subscriber hajapatikana.');
    return {unsubscribed:true};
  }

  @Cron('*/5 * * * *', { name: 'audience-email-campaign-dispatch' })
  async dispatch(): Promise<void> {
    if (process.env.AUDIENCE_EMAIL_DISPATCH_PAUSED === 'true') {
      this.logger.warn('Audience email dispatcher paused by AUDIENCE_EMAIL_DISPATCH_PAUSED.');
      return;
    }
    if (this.running) return;
    const missing = ['MAIL_USER', 'MAIL_PASS', 'JWT_SECRET'].filter(key => !process.env[key]);
    if (missing.length) {
      this.logger.error('Audience email dispatcher disabled; missing configuration: ' + missing.join(', '));
      return;
    }
    // A PostgreSQL session advisory lock prevents overlapping dispatchers across
    // process restarts or multiple service instances. Keep this QueryRunner connected
    // for the entire dispatch so the session lock cannot be returned to the pool.
    const dispatchLock = this.db.createQueryRunner();
    try {
      await dispatchLock.connect();
      const lockRows = await dispatchLock.query('SELECT pg_try_advisory_lock($1) AS locked', [81273420261219]);
      if (!lockRows?.[0]?.locked) {
        await dispatchLock.release();
        this.logger.log('Audience email dispatcher skipped; another worker holds the dispatch lock.');
        return;
      }
    } catch (lockError: any) {
      try { await dispatchLock.release(); } catch {}
      this.logger.error('Audience email dispatcher could not acquire its database lock: ' + String(lockError?.message || lockError));
      return;
    }
    this.running=true;
    try {
      // A stale in-flight delivery has an ambiguous SMTP outcome. Never retry it automatically:
      // SMTP may have accepted the message immediately before the worker restarted.
      await this.db.query(`UPDATE public.audience_email_campaign_delivery SET status='unknown',"claimedAt"=NULL,
        "lastError"=COALESCE("lastError",'Worker stopped before delivery outcome was recorded')
        WHERE status='sending' AND "claimedAt" < now()-interval '20 minutes'`);
      const rawJobs=await this.db.transaction(async manager=>manager.query(`WITH picked AS (
        SELECT d.id FROM public.audience_email_campaign_delivery d JOIN public.audience_email_campaign c ON c.id=d."campaignId"
        WHERE (d.status='pending' OR (d.status='sending' AND d."claimedAt" < now()-interval '20 minutes')) AND d.attempts < $1 AND c.status='sending'
        ORDER BY d.id LIMIT $2 FOR UPDATE OF d SKIP LOCKED
      ) UPDATE public.audience_email_campaign_delivery d SET status='sending',attempts=d.attempts+1,"claimedAt"=now()
        FROM picked WHERE d.id=picked.id
        RETURNING d.id AS "deliveryId",d."campaignId" AS "campaignId",d."subscriberId" AS "subscriberId",d.attempts AS "attempts"`,[MAX_ATTEMPTS,BATCH]));
      // Normalize the PostgreSQL result before dispatch. Some TypeORM/driver combinations
      // expose raw query rows as [rows, metadata]; iterating that wrapper treats metadata
      // as a delivery and leaves job identifiers undefined.
      const jobs: any[] = Array.isArray(rawJobs?.[0]) ? rawJobs[0] : rawJobs;
      if (jobs.length) this.logger.log('Audience email dispatcher claimed ' + jobs.length + ' delivery job(s).');
      // Process a small number concurrently so a slow SMTP connection cannot
      // hold the whole batch for many minutes. Each job records its own outcome.
      await Promise.all(jobs.map(async (job) => {
        try {
          this.logger.log('Audience campaign delivery ' + job.deliveryId + ': worker started; loading eligible subscriber.');
          const [row]=await this.db.query(`SELECT c.subject,c.body,s.email,s.id AS "subscriberId"
            FROM public.audience_email_campaign c JOIN public.audience_subscriber s ON s.id=$2
            WHERE c.id=$1 AND c.status='sending' AND s.status='active' AND s."consentStatus"='verified'
              AND s."consentedAt" IS NOT NULL AND s."consentEvidence" IS NOT NULL`,[job.campaignId,job.subscriberId]);
          if (!row) {
            this.logger.warn('Audience campaign delivery ' + job.deliveryId + ': subscriber is no longer eligible; marking failed.');
            await this.db.query(`UPDATE public.audience_email_campaign_delivery SET status='failed',"lastError"='Subscriber no longer eligible',"claimedAt"=NULL WHERE id=$1`,[job.deliveryId]);
            return;
          }
          const token=this.token(Number(row.subscriberId));
          const unsubscribeUrl=process.env.BACKEND_URL + '/audience-subscribers/unsubscribe?token=' + encodeURIComponent(token);
          const paragraphs=String(row.body).split(/\r?\n/).map(x=>x.trim()).filter(Boolean).map(x=>'<p style="font-size:15px;line-height:1.65;color:#273449;margin:0 0 14px">'+escapeHtml(x)+'</p>').join('');
          const html='<div style="font-family:Arial,Helvetica,sans-serif;max-width:580px;margin:0 auto;padding:24px;color:#111827"><div style="font-size:25px;font-weight:800">Kentexa</div><div style="padding:20px 0">'+paragraphs+'<p style="margin-top:24px"><a href="'+FRONTEND_URL+'/" style="color:#1d4ed8;font-weight:700">Tembelea Kentexa</a></p></div><hr style="border:0;border-top:1px solid #e5e7eb"><p style="font-size:12px;color:#64748b">Umepokea ujumbe huu kwa sababu ulijiunga na taarifa za Bishoo Tanzania. <a href="'+escapeHtml(unsubscribeUrl)+'" style="color:#64748b">Jiondoe kwenye email za matangazo</a>.</p></div>';
          this.logger.log('Audience campaign delivery ' + job.deliveryId + ': subscriber loaded; starting SMTP submission.');
          let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
          const result = await Promise.race([
            this.mail.sendCampaignEmailWithResult(String(row.email),String(row.subject),html,String(row.body),unsubscribeUrl),
            new Promise<{ accepted: false; error: string }>((resolve) => {
              timeoutHandle = setTimeout(
                () => resolve({ accepted: false, error: 'SMTP submission exceeded 60 seconds; delivery outcome is ambiguous' }),
                60_000,
              );
            }),
          ]);
          if (timeoutHandle) clearTimeout(timeoutHandle);
          this.logger.log('Audience campaign delivery ' + job.deliveryId + ': SMTP submission returned; accepted=' + String(result.accepted) + '.');
          if (!result.accepted) {
            // A failed/timeout SMTP call can still be ambiguous; hold for manual reconciliation.
            await this.db.query(`UPDATE public.audience_email_campaign_delivery SET status='unknown',"claimedAt"=NULL,
              "lastError"=$2 WHERE id=$1`,[job.deliveryId,String(result.error || 'SMTP outcome unknown').slice(0,500)]);
            this.logger.warn('Audience campaign delivery ' + job.deliveryId + ' requires SMTP outcome review.');
            return;
          }
          await this.db.query(`UPDATE public.audience_email_campaign_delivery SET status='sent',"sentAt"=now(),"claimedAt"=NULL,
            "smtpAcceptedAt"=now(),"smtpMessageId"=$2,"lastError"=NULL WHERE id=$1`,[job.deliveryId,result.messageId || null]);
          this.logger.log('Audience campaign delivery ' + job.deliveryId + ': recorded sent; SMTP messageId=' + String(result.messageId || 'unavailable') + '.');
        } catch(error:any) {
          await this.db.query(`UPDATE public.audience_email_campaign_delivery SET status='unknown',
            "lastError"=$2,"claimedAt"=NULL WHERE id=$1`,[job.deliveryId,String(error?.message||error).slice(0,500)]);
          this.logger.warn(
            'Audience campaign delivery ' + job.deliveryId + ' failed (attempt ' +
            job.attempts + '/' + MAX_ATTEMPTS + '): ' +
            String(error?.code || '') + ' ' + String(error?.message || error).slice(0, 400),
          );
        }
      }));
      await this.db.query(`UPDATE public.audience_email_campaign c SET
        "sentCount"=(SELECT COUNT(*)::int FROM public.audience_email_campaign_delivery d WHERE d."campaignId"=c.id AND d.status='sent'),
        "failedCount"=(SELECT COUNT(*)::int FROM public.audience_email_campaign_delivery d WHERE d."campaignId"=c.id AND d.status='failed'),
        status=CASE WHEN NOT EXISTS(SELECT 1 FROM public.audience_email_campaign_delivery d WHERE d."campaignId"=c.id AND d.status IN ('pending','sending','unknown')) THEN 'completed' ELSE c.status END,
        "completedAt"=CASE WHEN NOT EXISTS(SELECT 1 FROM public.audience_email_campaign_delivery d WHERE d."campaignId"=c.id AND d.status IN ('pending','sending','unknown')) THEN COALESCE(c."completedAt",now()) ELSE c."completedAt" END
        WHERE c.status='sending'`);
    } catch(error:any) { this.logger.error('Audience email dispatcher failed: '+String(error?.message||error)); }
    finally {
      this.running=false;
      try {
        await dispatchLock.query('SELECT pg_advisory_unlock($1)', [81273420261219]);
      } catch (unlockError: any) {
        this.logger.error('Audience email dispatcher lock release failed: ' + String(unlockError?.message || unlockError));
      } finally {
        await dispatchLock.release();
      }
    }
  }
}