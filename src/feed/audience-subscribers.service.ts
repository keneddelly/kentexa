import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
const cleanEmail = (v: unknown) => String(v ?? '').trim().toLowerCase();
const validEmail = (e: string) => e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
@Injectable()
export class AudienceSubscribersService {
  constructor(private readonly db: DataSource) {}
  async adminList(q: {search?:string;status?:string;consentStatus?:string;limit?:number;offset?:number} = {}) {
    const limit=Math.min(100,Math.max(1,Number(q.limit)||50)), offset=Math.max(0,Number(q.offset)||0);
    const p:any[]=[], w:string[]=[];
    if(q.search){p.push('%'+q.search.trim().toLowerCase()+'%');w.push('lower(email) LIKE $'+p.length);}
    if(q.status&&['active','unsubscribed'].includes(q.status)){p.push(q.status);w.push('status = $'+p.length);}
    if(q.consentStatus&&['unverified','verified','rejected'].includes(q.consentStatus)){p.push(q.consentStatus);w.push('"consentStatus" = $'+p.length);}
    const sql='SELECT id,email,source,"sourceLabel",status,"consentStatus","consentSource","sourceAddedAt","sourceModifiedAt","userId","importedAt","createdAt" FROM public.audience_subscriber '+
      (w.length?'WHERE '+w.join(' AND '):'')+' ORDER BY "importedAt" DESC,id DESC LIMIT $'+(p.length+1)+' OFFSET $'+(p.length+2);
    const rows=await this.db.query(sql,[...p,limit,offset]);
    const [counts]=await this.db.query(`SELECT COUNT(*)::int total,COUNT(*) FILTER(WHERE status='active')::int active,COUNT(*) FILTER(WHERE status='unsubscribed')::int unsubscribed,COUNT(*) FILTER(WHERE "consentStatus"='verified')::int verified,COUNT(*) FILTER(WHERE "consentStatus"='unverified')::int unverified,COUNT(*) FILTER(WHERE "userId" IS NOT NULL)::int converted FROM public.audience_subscriber`);
    return {rows,counts,limit,offset};
  }
  async importLegacy(rows: unknown) {
    if(!Array.isArray(rows)||rows.length<1||rows.length>1000) throw new BadRequestException('Tuma kati ya rekodi 1 na 1,000 kwa kila import.');
    let imported=0,unchanged=0,invalid=0;
    for(const raw of rows){
      const r=raw&&typeof raw==='object'?raw as Record<string,unknown>:{}, email=cleanEmail(r.email);
      if(!validEmail(email)){invalid++;continue;}
      const result=await this.db.query(`INSERT INTO public.audience_subscriber(email,source,"sourceLabel",status,"consentStatus","consentSource","sourceAddedAt","sourceModifiedAt")
        VALUES($1,'legacy_import','Bishoo Tanzania popup export','active','unverified','Original popup consent wording pending audit',$2::timestamptz,$3::timestamptz)
        ON CONFLICT(email) DO NOTHING RETURNING id`,[email,this.parseDate(r.addedAt),this.parseDate(r.modifiedAt)]);
      if(result.length) imported++; else unchanged++;
    }
    return {received:rows.length,imported,unchanged,invalid};
  }
  private parseDate(v:unknown):string|null {
    const m=String(v??'').trim().match(/^(\d{2})-(\d{2})-(\d{4})$/); if(!m)return null;
    const d=new Date(Date.UTC(Number(m[3]),Number(m[2])-1,Number(m[1])));return Number.isNaN(d.getTime())?null:d.toISOString();
  }
  async bulkReviewConsent(b:{decision?:string;consentSource?:string;evidence?:string}) {
    if(b?.decision!=='verified')throw new BadRequestException('Bulk action inaruhusu kuthibitisha ruhusa pekee.');
    const consentSource=String(b.consentSource??'').trim().slice(0,160);
    const evidence=String(b.evidence??'').trim().slice(0,2000);
    if(!consentSource||evidence.length<10)throw new BadRequestException('Weka chanzo na maelezo ya uthibitisho wa admin.');
    return this.db.transaction(async manager=>{
      const updated=await manager.query(`UPDATE public.audience_subscriber
        SET "consentStatus"='verified',"consentSource"=$1,"consentEvidence"=$2,
          "consentedAt"=COALESCE("consentedAt",now()),"updatedAt"=now()
        WHERE status='active' AND "consentStatus"='unverified'
        RETURNING id`,[consentSource,evidence]);
      const [remaining]=await manager.query(`SELECT COUNT(*)::int AS count FROM public.audience_subscriber
        WHERE status='active' AND "consentStatus"='unverified'`);
      return {updated:updated.length,unchanged:remaining.count,decision:'verified',scope:'active_unverified_subscribers'};
    });
  }
  async reviewConsent(id:number,b:{decision?:string;consentSource?:string;evidence?:string}) {
    if(!['verified','rejected'].includes(String(b?.decision)))throw new BadRequestException('Chagua verified au rejected.');
    const consentSource=String(b.consentSource??'').trim().slice(0,160), evidence=String(b.evidence??'').trim().slice(0,2000);
    if(b.decision==='verified'&&(!consentSource||evidence.length<10))throw new BadRequestException('Ili kuthibitisha ruhusa, weka chanzo na maandishi halisi ya ridhaa.');
    const rows=await this.db.query(`UPDATE public.audience_subscriber SET "consentStatus"=$2,"consentSource"=COALESCE(NULLIF($3,''),"consentSource"),"consentEvidence"=COALESCE(NULLIF($4,''),"consentEvidence"),"consentedAt"=CASE WHEN $2='verified' THEN COALESCE("consentedAt",now()) ELSE "consentedAt" END,"updatedAt"=now() WHERE id=$1 RETURNING id,email,status,"consentStatus"`,[id,b.decision,consentSource,evidence]);
    if(!rows.length)throw new NotFoundException('Subscriber hajapatikana.');return rows[0];
  }
  async setStatus(id:number,status:string) {
    if(!['active','unsubscribed'].includes(status))throw new BadRequestException('Status si sahihi.');
    const rows=await this.db.query(`UPDATE public.audience_subscriber SET status=$2,"updatedAt"=now() WHERE id=$1 RETURNING id,email,status,"consentStatus"`,[id,status]);
    if(!rows.length)throw new NotFoundException('Subscriber hajapatikana.');return rows[0];
  }
}