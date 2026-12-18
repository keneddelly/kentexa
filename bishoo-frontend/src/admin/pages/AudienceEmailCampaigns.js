import React,{useCallback,useEffect,useState} from 'react';
import api from '../../api/api';
const ink='#0f1419',muted='#536471',line='#e5e7eb',button={border:0,borderRadius:9,padding:'9px 13px',background:ink,color:'#fff',fontWeight:700,cursor:'pointer'};
export default function AudienceEmailCampaigns(){
  const [items,setItems]=useState([]),[name,setName]=useState('Bishoo Tanzania is now Kentexa'),[subject,setSubject]=useState('Bishoo Tanzania is now Kentexa — we have grown together'),[body,setBody]=useState('Habari,\n\nUnaweza kutukumbuka kama Bishoo Tanzania. Tulianza kama tovuti ya matangazo ambapo watu waliweza kutangaza na kugundua bidhaa.\n\nSafari yetu imekua. Tumejenga Kentexa, mtandao wa social commerce unaowaunganisha watu, biashara, wauzaji na watoa huduma. Sasa unaweza kugundua bidhaa na huduma, kujiunga na jumuiya, kushiriki maarifa, kufanya biashara na kutumia huduma za biashara na usafirishaji sehemu moja.\n\nBishoo Tanzania haijatoweka; safari yake imeendelea na kukua kuwa Kentexa.\n\nKaribu uitembelee: https://kentexa.com\n\nTimu ya Kentexa'),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState(''),[preview,setPreview]=useState(null),[smtpBusy,setSmtpBusy]=useState(false),[smtpSent,setSmtpSent]=useState(false);
  const refresh=useCallback(async()=>{try{const r=await api.get('/audience-email-campaigns/admin');setItems(Array.isArray(r.data)?r.data:[]);}catch(e){setError(e?.response?.data?.message||'Imeshindwa kupakia kampeni.');}},[]);
  useEffect(()=>{refresh();},[refresh]);
  const sendSmtpTest=async()=>{if(smtpBusy||smtpSent)return;if(!window.confirm('Send one SMTP diagnostic email to jumahsaa@gmail.com? This does not send the audience campaign.'))return;setSmtpBusy(true);setError('');setNotice('');try{const r=await api.post('/audience-email-campaigns/admin/test-smtp');setSmtpSent(true);setNotice(r.data?.message||'SMTP test accepted by the mail server for jumahsaa@gmail.com. Check Inbox and Spam.');}catch(e){setError(e?.response?.data?.message||'SMTP test failed. Check the production mail configuration and logs.');}finally{setSmtpBusy(false);}};
  const create=async()=>{setBusy(true);setError('');setNotice('');try{await api.post('/audience-email-campaigns/admin',{name,subject,body});setNotice('Kampeni imehifadhiwa kama draft.');await refresh();}catch(e){setError(e?.response?.data?.message||'Imeshindwa kuhifadhi kampeni.');}finally{setBusy(false);}};
  const inspect=async(id)=>{setError('');try{const r=await api.get('/audience-email-campaigns/admin/'+id+'/preview');setPreview(r.data);}catch(e){setError(e?.response?.data?.message||'Preview imeshindikana.');}};
  const queue=async(id)=>{if(!window.confirm('Tuma kampeni hii kwa subscribers wenye consent iliyothibitishwa pekee? Email zitaanza kutoka kwa batches ndogo.'))return;setBusy(true);setError('');try{const r=await api.post('/audience-email-campaigns/admin/'+id+'/queue');setNotice('Kampeni imewekwa kwenye foleni kwa '+r.data.queued+' recipients.');setPreview(null);await refresh();}catch(e){setError(e?.response?.data?.message||'Kampeni haijawekwa kwenye foleni.');}finally{setBusy(false);}};
  const cancel=async(id)=>{if(!window.confirm('Sitisha kampeni hii?'))return;try{await api.post('/audience-email-campaigns/admin/'+id+'/cancel');await refresh();}catch(e){setError(e?.response?.data?.message||'Imeshindikana kusitisha.');}};
  return <section style={{background:'#fff',border:'1px solid '+line,borderRadius:12,padding:16,marginBottom:20}}>
    <h2 style={{fontSize:18,margin:'0 0 6px',color:ink}}>Kentexa email campaigns</h2>
    <p style={{fontSize:13,color:muted,lineHeight:1.5}}>Tengeneza na tuma email kutoka Kentexa. Ni subscribers wenye consent iliyothibitishwa tu wanaoweza kupokea. Ku-import pekee hakumaanishi ruhusa ya kutuma.</p>
    <div style={{padding:12,margin:'12px 0',border:'1px solid '+line,borderRadius:10,background:'#f8fafc'}}>
      <strong style={{fontSize:14,color:ink}}>SMTP delivery test</strong>
      <p style={{fontSize:12,color:muted,margin:'5px 0 10px'}}>Sends one diagnostic email to jumahsaa@gmail.com only. It does not start or change any audience campaign.</p>
      <button disabled={smtpBusy||smtpSent} onClick={sendSmtpTest} style={{...button,opacity:smtpBusy||smtpSent?0.55:1}}>{smtpBusy?'Sending test…':smtpSent?'Test request sent':'Send SMTP Test'}</button>
    </div>
    {error&&<p role="alert" style={{color:'#b91c1c'}}>{error}</p>}{notice&&<p role="status" style={{color:'#166534'}}>{notice}</p>}
    <div style={{display:'grid',gap:9}}>
      <label style={{fontSize:12,color:muted}}>Jina la kampeni<input value={name} onChange={e=>setName(e.target.value)} style={{display:'block',width:'100%',boxSizing:'border-box',padding:10,border:'1px solid #cbd5e1',borderRadius:8,marginTop:4}}/></label>
      <label style={{fontSize:12,color:muted}}>Subject<input value={subject} onChange={e=>setSubject(e.target.value)} maxLength={200} style={{display:'block',width:'100%',boxSizing:'border-box',padding:10,border:'1px solid #cbd5e1',borderRadius:8,marginTop:4}}/></label>
      <label style={{fontSize:12,color:muted}}>Ujumbe<textarea value={body} onChange={e=>setBody(e.target.value)} rows={9} maxLength={12000} style={{display:'block',width:'100%',boxSizing:'border-box',padding:10,border:'1px solid #cbd5e1',borderRadius:8,marginTop:4,fontFamily:'inherit',lineHeight:1.5}}/></label>
      <div><button disabled={busy||!name.trim()||!subject.trim()||!body.trim()} onClick={create} style={{...button,opacity:busy?0.6:1}}>Hifadhi draft</button></div>
    </div>
    {preview&&<div style={{marginTop:14,padding:14,background:'#f8fafc',border:'1px solid '+line,borderRadius:9}}>
      <strong>Campaign preview: {preview.campaign.name}</strong><p style={{fontSize:13}}>Subject: {preview.campaign.subject}</p><p style={{fontSize:13}}>Eligible recipients: <strong>{preview.eligibleRecipients}</strong></p>
      <p style={{fontSize:13,whiteSpace:'pre-wrap'}}>{preview.campaign.body}</p>
      <button disabled={busy||!preview.eligibleRecipients} onClick={()=>queue(preview.campaign.id)} style={button}>Queue campaign</button> <button onClick={()=>setPreview(null)} style={{...button,background:'#64748b'}}>Close</button>
    </div>}
    <div style={{marginTop:16,borderTop:'1px solid '+line}}>
      <h3 style={{fontSize:15}}>Campaign history</h3>
      {items.length===0?<p style={{fontSize:13,color:muted}}>Hakuna kampeni bado.</p>:items.map(c=><div key={c.id} style={{padding:'11px 0',borderTop:'1px solid '+line,display:'flex',gap:10,alignItems:'center',justifyContent:'space-between',flexWrap:'wrap'}}>
        <div><strong style={{fontSize:13}}>{c.name}</strong><div style={{fontSize:12,color:muted}}>{c.status} · {c.sentCount||0}/{c.recipientCount||0} sent · {c.failedCount||0} failed</div></div>
        <div style={{display:'flex',gap:6}}>{c.status==='draft'&&<button onClick={()=>inspect(c.id)} style={{...button,padding:'7px 10px'}}>Review & send</button>}{c.status==='sending'&&<button onClick={()=>cancel(c.id)} style={{...button,padding:'7px 10px',background:'#991b1b'}}>Cancel</button>}</div>
      </div>)}
    </div>
  </section>;
}