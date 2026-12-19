import React,{useCallback,useEffect,useState} from 'react';
import Sidebar from '../components/Sidebar';
import api from '../../api/api';
import AudienceEmailCampaigns from './AudienceEmailCampaigns';
const INK='#0f1419',MUTED='#536471',LINE='#e5e7eb';
const btn={border:0,borderRadius:9,padding:'10px 15px',background:INK,color:'#fff',fontWeight:700,cursor:'pointer'};
function parseCsv(text){
  const source=String(text||'').replace(/^\\uFEFF/,'');
  const firstLine=source.split(/\\r?\\n/,1)[0]||'';
  const commaCount=(firstLine.match(/,/g)||[]).length,semicolonCount=(firstLine.match(/;/g)||[]).length;
  const delimiter=semicolonCount>commaCount?';':',';
  const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<source.length;i++){
    const ch=source[i];
    if(ch==='"'&&quoted&&source[i+1]==='"'){cell+='"';i++;continue;}
    if(ch==='"'){quoted=!quoted;continue;}
    if(ch===delimiter&&!quoted){row.push(cell.trim());cell='';continue;}
    if((ch==='\\n'||ch==='\\r')&&!quoted){
      if(ch==='\\r'&&source[i+1]==='\\n')i++;
      row.push(cell.trim());cell='';
      if(row.some(value=>value.trim()))rows.push(row);
      row=[];continue;
    }
    cell+=ch;
  }
  row.push(cell.trim());if(row.some(value=>value.trim()))rows.push(row);
  if(!rows.length)return [];
  const headers=rows[0].map(x=>x.toLowerCase().replace(/^\\uFEFF/,'').trim());
  const emailIndex=headers.indexOf('email'),addedIndex=headers.indexOf('added_time'),modifiedIndex=headers.indexOf('modified_time');
  if(emailIndex<0)throw new Error('CSV lazima iwe na safu ya EMAIL.');
  return rows.slice(1).map(cols=>({email:cols[emailIndex]||'',addedAt:addedIndex>=0?cols[addedIndex]:'',modifiedAt:modifiedIndex>=0?cols[modifiedIndex]:''})).filter(x=>x.email);
}
export default function AudienceSubscribers({activePage,onNavigate,onLogout}){
  const [data,setData]=useState({rows:[],counts:{}}),[fileRows,setFileRows]=useState([]),[fileName,setFileName]=useState('');
  const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  const [search,setSearch]=useState('');
  const refresh=useCallback(async()=>{setLoading(true);setError('');try{const r=await api.get('/audience-subscribers/admin',{params:{search:search||undefined,limit:100}});setData(r.data||{rows:[],counts:{}});}catch(e){setError(e?.response?.data?.message||'Imeshindwa kupakia subscribers.');}finally{setLoading(false);}},[search]);
  useEffect(()=>{refresh();},[refresh]);
  const choose=async(e)=>{const f=e.target.files?.[0];if(!f)return;setError('');setMessage('');try{const rows=parseCsv(await f.text());const unique=new Map();rows.forEach(r=>{const email=r.email.trim().toLowerCase();if(email)unique.set(email,r);});setFileRows([...unique.values()]);setFileName(f.name);}catch(err){setFileRows([]);setError(err.message||'CSV haijasomeka.');}};
  const importRows=async()=>{if(!fileRows.length)return;setBusy(true);setError('');setMessage('');try{const r=await api.post('/audience-subscribers/admin/import',{rows:fileRows});setMessage('Import imekamilika: '+r.data.imported+' wapya, '+r.data.unchanged+' tayari walikuwepo, '+r.data.invalid+' si sahihi. Consent imewekwa pending review.');setFileRows([]);setFileName('');await refresh();}catch(e){setError(e?.response?.data?.message||'Import imeshindikana.');}finally{setBusy(false);}};
  const confirmAllBishoo=async()=>{
    const ok=window.confirm('Thibitisha kwamba subscribers wote wa Bishoo Tanzania walio active kwenye orodha hii walikubali kupokea email. Hatua hii itaweka consent kuwa verified kwa wote wanaosubiri ukaguzi, na itaweka kumbukumbu kuwa ni uthibitisho wako kama admin (si nakala ya maandishi ya popup ya zamani). Unaendelea?');
    if(!ok)return;
    setBusy(true);setError('');setMessage('');
    try{
      const r=await api.patch('/audience-subscribers/admin/bulk-consent',{
        decision:'verified',
        consentSource:'Bishoo Tanzania historical agreement — admin attestation',
        evidence:'Admin attestation: account owner confirms that active legacy Bishoo Tanzania contacts agreed to receive email communications. This records the administrator confirmation, not the original popup wording.'
      });
      setMessage('Uthibitisho umerekodiwa: '+r.data.updated+' subscribers wamewekwa tayari kwa kampeni; '+r.data.unchanged+' hawakuhitaji mabadiliko.');
      await refresh();
    }catch(e){setError(e?.response?.data?.message||'Imeshindikana kuthibitisha subscribers.');}
    finally{setBusy(false);}
  };
  const review=async(row,decision)=>{let consentSource='',evidence='';if(decision==='verified'){consentSource=window.prompt('Chanzo cha ridhaa (mfano popup ya Bishoo Tanzania):')||'';if(!consentSource.trim())return;evidence=window.prompt('Bandika maandishi halisi yaliyoonyeshwa wakati wa kujiunga:')||'';if(evidence.trim().length<10){setError('Hatuwezi kuthibitisha bila maandishi halisi ya ridhaa.');return;}}else if(!window.confirm('Kataa ruhusa ya marketing kwa email hii?'))return;try{await api.patch('/audience-subscribers/admin/'+row.id+'/consent',{decision,consentSource,evidence});await refresh();}catch(e){setError(e?.response?.data?.message||'Imeshindikana kuhifadhi.');}};
  const counts=data.counts||{};
  return <div style={{display:'flex',minHeight:'100vh',background:'#f8fafc'}}><Sidebar activePage={activePage} onNavigate={onNavigate} onLogout={onLogout}/><main style={{marginLeft:250,flex:1,padding:28}}>
    <h1 style={{margin:'0 0 6px',fontSize:24,color:INK}}>Audience subscribers</h1><p style={{margin:'0 0 22px',color:MUTED}}>Wasajili wa email wa zamani wa Bishoo Tanzania. Hawa si akaunti za Kentexa.</p>
    {error&&<div role="alert" style={{background:'#fee2e2',color:'#991b1b',padding:12,borderRadius:9,marginBottom:14}}>{error}</div>}
    {message&&<div role="status" style={{background:'#dcfce7',color:'#166534',padding:12,borderRadius:9,marginBottom:14}}>{message}</div>}
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(125px,1fr))',gap:10,marginBottom:20}}>
      { [['Jumla',counts.total],['Active',counts.active],['Consent imethibitishwa',counts.verified],['Inasubiri ukaguzi',counts.unverified],['Waliofungua akaunti',counts.converted]].map(([k,v])=><div key={k} style={{background:'#fff',border:'1px solid '+LINE,borderRadius:12,padding:14}}><div style={{fontSize:22,fontWeight:800,color:INK}}>{v??'—'}</div><div style={{fontSize:12,color:MUTED}}>{k}</div></div>)}
    </div>
    <section style={{background:'#fff',border:'1px solid '+LINE,borderRadius:12,padding:16,marginBottom:18}}>
      <h2 style={{fontSize:16,margin:'0 0 6px',color:INK}}>Bishoo Tanzania historical permission</h2>
      <p style={{fontSize:13,color:MUTED,lineHeight:1.5}}>Ikiwa umethibitisha kwamba contacts wa zamani wa Bishoo Tanzania walikubali kupokea email, unaweza kurekodi uthibitisho huo kwa subscribers wote active wanaosubiri ukaguzi. Kentexa itaweka wazi kuwa huu ni uthibitisho wako kama admin, si nakala ya maandishi ya popup ya zamani.</p>
      <button type="button" disabled={busy||!counts.unverified} onClick={confirmAllBishoo} style={{...btn,background:'#14532d',opacity:busy||!counts.unverified?0.55:1}}>{busy?'Inahifadhi...':'Confirm Bishoo agreement for all pending subscribers ('+(counts.unverified||0)+')'}</button>
    </section>
    <section style={{background:'#fff',border:'1px solid '+LINE,borderRadius:12,padding:16,marginBottom:18}}>
      <h2 style={{fontSize:17,margin:'0 0 8px'}}>Import Bishoo Tanzania contacts</h2>
      <p style={{fontSize:13,color:MUTED,lineHeight:1.5}}>Chagua CSV yenye EMAIL, ADDED_TIME na MODIFIED_TIME. Email zitaingizwa kama subscribers, si users. Hazitakuwa tayari kwa marketing mpaka ruhusa ya awali ikaguliwe.</p>
      <input type="file" accept=".csv,text/csv" onChange={choose} aria-label="Chagua CSV ya subscribers"/>
      {fileName&&<p style={{fontSize:13,color:INK}}>Faili: {fileName} · {fileRows.length} email za kipekee</p>}
      <button type="button" style={{...btn,opacity:busy||!fileRows.length?0.65:1}} disabled={busy||!fileRows.length} onClick={importRows}>{busy?'Inaingiza...':'Import subscribers'}</button>
    </section>
    <AudienceEmailCampaigns />
    <div style={{display:'flex',gap:10,marginBottom:12}}><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Tafuta email..." style={{flex:1,minWidth:0,padding:11,border:'1px solid #cbd5e1',borderRadius:9}}/><button onClick={refresh} style={btn}>Refresh</button></div>
    <div style={{background:'#fff',border:'1px solid '+LINE,borderRadius:12,overflowX:'auto'}}><table style={{width:'100%',borderCollapse:'collapse',minWidth:720}}><thead><tr>{['Email','Chanzo','Status','Consent','Akaunti','Ukaguzi'].map(x=><th key={x} style={{textAlign:'left',padding:12,fontSize:12,color:MUTED,borderBottom:'1px solid '+LINE}}>{x}</th>)}</tr></thead><tbody>
      {loading?<tr><td colSpan="6" style={{padding:24,textAlign:'center'}}>Inapakia...</td></tr>:data.rows?.length?data.rows.map(row=><tr key={row.id}><td style={{padding:12,borderBottom:'1px solid '+LINE,fontSize:13}}>{row.email}</td><td style={{padding:12,borderBottom:'1px solid '+LINE,fontSize:12}}>{row.sourceLabel||row.source}</td><td style={{padding:12,borderBottom:'1px solid '+LINE,fontSize:12}}>{row.status}</td><td style={{padding:12,borderBottom:'1px solid '+LINE,fontSize:12}}>{row.consentStatus}</td><td style={{padding:12,borderBottom:'1px solid '+LINE,fontSize:12}}>{row.userId?'Registered':'Subscriber'}</td><td style={{padding:12,borderBottom:'1px solid '+LINE}}>{row.consentStatus==='unverified'?<div style={{display:'flex',gap:6}}><button onClick={()=>review(row,'verified')} style={{...btn,padding:'6px 9px',fontSize:11}}>Verify</button><button onClick={()=>review(row,'rejected')} style={{...btn,padding:'6px 9px',fontSize:11,background:'#991b1b'}}>Reject</button></div>:<span style={{fontSize:12,color:MUTED}}>—</span>}</td></tr>):<tr><td colSpan="6" style={{padding:24,textAlign:'center',color:MUTED}}>Hakuna subscribers bado.</td></tr>}
    </tbody></table></div>
  </main></div>;
}
