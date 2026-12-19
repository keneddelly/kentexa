import React,{useState} from 'react';
import api from '../../api/api';

const ink='#0f1419',muted='#536471',line='#e5e7eb';
const button={border:0,borderRadius:9,padding:'11px 16px',background:ink,color:'#fff',fontWeight:700,cursor:'pointer'};

export default function AudienceEmailCampaigns(){
  const [subject,setSubject]=useState('Bishoo Tanzania is now Kentexa — we have grown together');
  const [body,setBody]=useState('Habari,\n\nUnaweza kutukumbuka kama Bishoo Tanzania. Tulianza kama tovuti ya matangazo ambapo watu waliweza kutangaza na kugundua bidhaa.\n\nSafari yetu imekua. Tumejenga Kentexa, mtandao wa social commerce unaowaunganisha watu, biashara, wauzaji na watoa huduma. Sasa unaweza kugundua bidhaa na huduma, kujiunga na jumuiya, kushiriki maarifa, kufanya biashara na kutumia huduma za biashara na usafirishaji sehemu moja.\n\nBishoo Tanzania haijatoweka; safari yake imeendelea na kukua kuwa Kentexa.\n\nKaribu uitembelee: https://kentexa.com\n\nTimu ya Kentexa');
  const [busy,setBusy]=useState(false),[testBusy,setTestBusy]=useState(false),[message,setMessage]=useState(''),[testMessage,setTestMessage]=useState(''),[error,setError]=useState('');

  const testSmtp=async()=>{
    if(testBusy)return;
    setTestBusy(true);setError('');setTestMessage('');
    try{
      const result=await api.post('/audience-email-campaigns/admin/test-smtp');
      if(!result.data?.sent)throw new Error('SMTP test haikuthibitishwa.');
      setTestMessage('Test email imekubaliwa na SMTP. Angalia inbox na Spam ya anwani ya majaribio.');
    }catch(e){setError(e?.response?.data?.message||e?.message||'SMTP test imeshindikana.');}
    finally{setTestBusy(false);}
  };

  const send=async()=>{
    if(busy||!subject.trim()||!body.trim())return;
    setBusy(true);setError('');setMessage('');
    try{
      const created=await api.post('/audience-email-campaigns/admin',{
        name:'Bishoo Tanzania is now Kentexa',subject:subject.trim(),body:body.trim()
      });
      const id=created.data?.id;
      if(!id)throw new Error('Kampeni haikuhifadhiwa vizuri.');
      const preview=await api.get('/audience-email-campaigns/admin/'+id+'/preview');
      const count=Number(preview.data?.eligibleRecipients||0);
      if(!count)throw new Error('Hakuna subscribers wenye ruhusa iliyothibitishwa. Hakuna email iliyotumwa.');
      if(!window.confirm('Tuma email hii kwa '+count+' subscribers wenye ruhusa ya kupokea email?')){setMessage('Draft imehifadhiwa. Hakuna email iliyotumwa.');return;}
      const queued=await api.post('/audience-email-campaigns/admin/'+id+'/queue');
      setMessage('Email imewekwa kwenye foleni kwa '+Number(queued.data?.queued||count)+' recipients. Kentexa itatuma kupitia mfumo wake wa email.');
    }catch(e){setError(e?.response?.data?.message||e?.message||'Imeshindikana kuanzisha utumaji.');}
    finally{setBusy(false);}
  };

  return <section style={{background:'#fff',border:'1px solid '+line,borderRadius:12,padding:16,marginBottom:20}}>
    <h2 style={{fontSize:18,margin:'0 0 6px',color:ink}}>Tuma email kwa watumiaji wa Bishoo Tanzania</h2>
    <p style={{fontSize:13,color:muted,lineHeight:1.5,margin:'0 0 14px'}}>CSV ya email inaingizwa kwenye sehemu ya Import hapo juu. Hariri ujumbe huu kisha bonyeza Send.</p>
    {error&&<p role="alert" style={{color:'#b91c1c',fontSize:13}}>{error}</p>}
    {message&&<p role="status" style={{color:'#166534',fontSize:13}}>{message}</p>}
    {testMessage&&<p role="status" style={{color:'#166534',fontSize:13}}>{testMessage}</p>}
    <div style={{display:'grid',gap:10}}>
      <label style={{fontSize:13,color:muted}}>Subject
        <input value={subject} onChange={e=>setSubject(e.target.value)} maxLength={200} style={{display:'block',width:'100%',boxSizing:'border-box',padding:11,border:'1px solid #cbd5e1',borderRadius:8,marginTop:5,fontSize:14}}/>
      </label>
      <label style={{fontSize:13,color:muted}}>Email message
        <textarea value={body} onChange={e=>setBody(e.target.value)} rows={12} maxLength={12000} style={{display:'block',width:'100%',boxSizing:'border-box',padding:11,border:'1px solid #cbd5e1',borderRadius:8,marginTop:5,fontFamily:'inherit',fontSize:14,lineHeight:1.6}}/>
      </label>
      <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
        <button type="button" disabled={testBusy} onClick={testSmtp} style={{...button,background:'#2563eb',opacity:testBusy?0.6:1}}>{testBusy?'Testing…':'Test email'}</button>
        <button type="button" disabled={busy||!subject.trim()||!body.trim()} onClick={send} style={{...button,opacity:busy?0.6:1}}>{busy?'Sending…':'Send email'}</button>
      </div>
    </div>
  </section>;
}
