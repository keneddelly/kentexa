import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { api } from '../api/client';
import { ensureOfficeContext } from '../api/officeContext';
import { Empty } from '../components/Ui';

type Parcel = { id:number; trackingNumber:string; destinationCity?:string; recipientName?:string; status?:string; [key:string]:any };
type Run = { runId:number; transportProviderId:number; loadRunStopId:number; providerName?:string; transportCompany?:string; departureAt?:string; [key:string]:any };
type Assignment = { assignmentId:number; parcelId:number; runId:number; trackingNumber?:string; unloadedAt?:string; waitingMinutes?:number; [key:string]:any };

export default function OfisiVanScreen() {
  const [incoming,setIncoming]=useState<Assignment[]>([]);
  const [ready,setReady]=useState<Parcel[]>([]);
  const [toSend,setToSend]=useState<Parcel[]>([]);
  const [runs,setRuns]=useState<Record<number,Run[]>>({});
  const [selected,setSelected]=useState<Record<number,number>>({});
  const [loading,setLoading]=useState(false);
  const [busy,setBusy]=useState<number|null>(null);
  const [error,setError]=useState('');

  const load=useCallback(async()=>{
    setLoading(true);setError('');
    try{
      const office=await ensureOfficeContext();
      if(office.status!=='ok') throw new Error(office.status==='choose'?'Rudi Mwanzo uchague ofisi unayotumia.':'Ofisi yako haijawashwa bado.');
      const [a,b,c]=await Promise.all([
        api.get<Assignment[]>('/van-pilot/desk/blocked-receipts'),
        api.get<Parcel[]>('/van-pilot/desk/awaiting-completion'),
        api.get<Parcel[]>('/van-pilot/desk/ready-for-movement'),
      ]);
      setIncoming(Array.isArray(a)?a:[]);setReady(Array.isArray(b)?b:[]);setToSend(Array.isArray(c)?c:[]);
    }catch(e:any){setError(e?.message||'Imeshindwa kupakia dawati la Van.');}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{load();},[load]);

  const loadRuns=async(parcel:Parcel)=>{
    setBusy(parcel.id);setError('');
    try{const result=await api.get<Run[]>(`/van-pilot/parcels/${parcel.id}/eligible-runs`);setRuns(p=>({...p,[parcel.id]:Array.isArray(result)?result:[]}));}
    catch(e:any){setError(e?.message||'Hakuna Van inayopatikana kwa mzigo huu.');}
    finally{setBusy(null);}
  };
  const release=async(parcel:Parcel)=>{
    const run=(runs[parcel.id]||[]).find(x=>Number(x.runId)===Number(selected[parcel.id]));
    if(!run){Alert.alert('Chagua safari','Chagua safari ya Van kabla ya kuachia mzigo.');return;}
    setBusy(parcel.id);setError('');
    try{
      await api.post('/van-pilot/movement-tenders',{parcelId:parcel.id,transportProviderId:Number(run.transportProviderId),runId:Number(run.runId),loadRunStopId:Number(run.loadRunStopId),idempotencyKey:`hub-release:${parcel.id}:run:${run.runId}:stop:${run.loadRunStopId}`});
      Alert.alert('Imefanikiwa','Ombi la kuachia mzigo limetumwa. Mzigo utaonekana kwenye manifest baada ya transporter kuukubali.');
      setRuns(p=>({...p,[parcel.id]:[]}));setSelected(p=>({...p,[parcel.id]:0}));await load();
    }catch(e:any){setError(e?.message||'Imeshindwa kuachia mzigo kwa Van.');}
    finally{setBusy(null);}
  };
  const confirm=async(item:Assignment)=>{
    const id=Number(item.assignmentId);if(!Number.isInteger(id)||id<=0)return;
    setBusy(id);setError('');
    try{await api.patch(`/van-pilot/assignments/${id}/confirm-receipt`);Alert.alert('Imepokelewa','Custody imehamia kwenye hub yako.');await load();}
    catch(e:any){setError(e?.message||'Imeshindwa kuthibitisha mapokezi.');}
    finally{setBusy(null);}
  };

  return <ScrollView style={s.page} contentContainerStyle={s.body} refreshControl={<RefreshControl refreshing={loading} onRefresh={load}/>}>
    <View style={s.hero}><Text style={s.eyebrow}>KENTEXA URBAN LOGISTICS</Text><Text style={s.title}>Dawati la Van</Text><Text style={s.sub}>Ufuatiliaji wa mizigo ya Van na uthibitisho wa makabidhiano ya hub.</Text></View>
    {!!error&&<View style={s.error}><Text style={s.errorText}>{error}</Text></View>}
    <Section title="Inasubiri kupokelewa" hint="Mizigo ya Van inayosubiri uthibitisho wa ofisi." count={incoming.length}/>
    {incoming.map((x,i)=><View key={x.assignmentId||i} style={s.card}><Text style={s.name}>{x.trackingNumber||x.parcel?.trackingNumber||`Assignment #${x.assignmentId}`}</Text><Text style={s.meta}>Thibitisha mzigo umefika na kupokelewa na hub.</Text><Action title={busy===x.assignmentId?'Inathibitisha…':'Thibitisha mapokezi'} disabled={busy!==null} onPress={()=>confirm(x)}/></View>)}
    {!incoming.length&&<Empty title="Hakuna mapokezi yanayosubiri" text="Mizigo itakayoletwa na Van itaonekana hapa."/>}
    <Section title="Inasubiri kukamilishwa" hint="Mizigo ambayo movement yake inahitaji hatua ya ofisi." count={ready.length}/>
    {ready.map((p)=><View key={p.id} style={s.card}><Text style={s.name}>{p.trackingNumber}</Text><Text style={s.meta}>{p.destinationCity||'Safari ya Van'}</Text></View>)}
    {!ready.length&&<Text style={s.empty}>Hakuna mzigo unaosubiri kukamilishwa.</Text>}
    <Section title="Tayari kupelekwa kwa Van" hint="Chagua safari inayokubalika kabla ya kuachia mzigo." count={toSend.length}/>
    {toSend.map(p=><View key={p.id} style={s.card}><Text style={s.name}>{p.trackingNumber}</Text><Text style={s.meta}>Unakoenda: {p.destinationCity||'—'}</Text><Action title={runs[p.id]?'Sasisha safari zinazopatikana':'Angalia safari za Van'} disabled={busy!==null} onPress={()=>loadRuns(p)}/>
      {(runs[p.id]||[]).map(r=><Pressable key={r.runId} onPress={()=>setSelected(v=>({...v,[p.id]:r.runId}))} style={[s.run,selected[p.id]===r.runId&&s.runSelected]}><Text style={s.runText}>{selected[p.id]===r.runId?'● ':'○ '}{r.providerName||r.transportCompany||'Transporter'} · Safari #{r.runId}</Text></Pressable>)}
      {!!runs[p.id]?.length&&<Action title={busy===p.id?'Inatuma…':'Achia mzigo kwa Van'} disabled={busy!==null} onPress={()=>release(p)}/>}
      {runs[p.id]?.length===0&&<Text style={s.meta}>Hakuna safari inayopatikana kwa sasa.</Text>}
    </View>)}
    {!toSend.length&&<Text style={s.empty}>Hakuna mzigo ulio tayari kupelekwa kwa Van.</Text>}
  </ScrollView>;
}
function Section({title,hint,count}:{title:string;hint:string;count:number}){return <View style={s.section}><View style={{flex:1}}><Text style={s.sectionTitle}>{title}</Text><Text style={s.meta}>{hint}</Text></View><Text style={s.count}>{count}</Text></View>}
function Action({title,onPress,disabled}:{title:string;onPress:()=>void;disabled:boolean}){return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[s.action,disabled&&{opacity:.5}]}><Text style={s.actionText}>{title}</Text></Pressable>}
const s=StyleSheet.create({page:{flex:1,backgroundColor:'#F4F7FC'},body:{padding:15,paddingBottom:35,gap:11},hero:{backgroundColor:'#092B68',borderRadius:20,padding:19,gap:6},eyebrow:{fontSize:10,fontWeight:'900',letterSpacing:1.2,color:'#9CC5FF'},title:{fontSize:24,fontWeight:'900',color:'#fff'},sub:{fontSize:13,lineHeight:19,color:'#D8E6FF'},section:{flexDirection:'row',alignItems:'center',gap:12,marginTop:9},sectionTitle:{fontSize:17,fontWeight:'900',color:'#142744'},count:{fontSize:15,fontWeight:'900',color:'#1554C0',backgroundColor:'#E5EEFF',paddingHorizontal:12,paddingVertical:6,borderRadius:20},card:{backgroundColor:'#fff',borderRadius:16,borderWidth:1,borderColor:'#E5EBF4',padding:14,gap:8},name:{fontSize:16,fontWeight:'900',color:'#142744'},meta:{fontSize:12,lineHeight:18,color:'#718096'},action:{minHeight:43,backgroundColor:'#1554C0',borderRadius:12,alignItems:'center',justifyContent:'center',paddingHorizontal:13,marginTop:3},actionText:{fontSize:13,fontWeight:'900',color:'#fff'},run:{padding:12,borderRadius:11,borderWidth:1,borderColor:'#D8E1ED'},runSelected:{backgroundColor:'#EAF2FF',borderColor:'#1554C0'},runText:{fontSize:13,fontWeight:'800',color:'#142744'},empty:{fontSize:12,color:'#718096',padding:8},error:{backgroundColor:'#FFF1F0',padding:12,borderRadius:12},errorText:{color:'#B42318',fontSize:13}});
