import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api/client';
import { ensureOfficeContext } from '../api/officeContext';
import { Button } from '../components/Ui';
import { colors, type } from '../theme';
import type { RootStackParams } from '../navigation/types';

type P = NativeStackScreenProps<RootStackParams, 'OfisiTuma'>;
type Parcel = { trackingNumber: string; customerNumber?: string; destinationCity: string; originCity?: string; status: string; itemDescription?: string; senderName?: string; recipientName?: string; senderPhone?: string; recipientPhone?: string; orderTrackingNumber?: string };
type Hub = { id: number; businessName: string; city: string; address?: string };
type Batch = { id: number; shipmentCode?: string; destinationCity: string; totalParcels: number; createdAt?: string; lastMileSuperAgent?: Hub | null };

export default function OfisiTumaScreen(_: P) {
  const [parcels, setParcels] = useState<Parcel[]>([]);
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [open, setOpen] = useState<Batch[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [destination, setDestination] = useState('');
  const [creatingBatch, setCreatingBatch] = useState(false);
  const [hubId, setHubId] = useState<number | null>(null);
  const [batch, setBatch] = useState<Batch | null>(null);
  const [dispatchParcel, setDispatchParcel] = useState<Parcel | null>(null);
  const [transportCompany, setTransportCompany] = useState('');
  const [transportReference, setTransportReference] = useState('');
  const [addTarget, setAddTarget] = useState<Batch | null>(null);
  const [company, setCompany] = useState('');
  const [reference, setReference] = useState('');
  const [cost, setCost] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const cities = useMemo(() => [...new Set(parcels.map(p => p.destinationCity).filter(Boolean))].sort(), [parcels]);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const office = await ensureOfficeContext();
      if (office.status !== 'ok') throw new Error(office.status === 'choose' ? 'Rudi Mwanzo uchague ofisi unayotumia.' : 'Ofisi yako haijawashwa bado.');
      const [candidateRows, openRows] = await Promise.all([
        api.get<Parcel[]>('/super-agents/bulk-shipments/candidates'),
        api.get<Batch[]>('/super-agents/bulk-shipments/open'),
      ]);
      setParcels(Array.isArray(candidateRows) ? candidateRows : []);
      setOpen(Array.isArray(openRows) ? [...openRows].sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()) : []);
    } catch (e: any) { setError(e?.message || 'Imeshindwa kupakia TUMA.'); }
    finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { load(); return undefined; }, [load]));

  const selectCity = async (city: string) => {
    setDestination(city); setSelected([]); setHubId(null); setError('');
    try {
      const rows = await api.get<Hub[]>('/super-agents/hubs/' + encodeURIComponent(city));
      setHubs(Array.isArray(rows) ? rows : []);
      if (!rows?.length) setError('Hakuna ofisi nyingine hai ya kupokea katika mji huu.');
    } catch (e: any) { setHubs([]); setError(e?.message || 'Imeshindwa kupata ofisi za kupokea.'); }
  };
  const toggle = (tn: string) => setSelected(current => current.includes(tn) ? current.filter(x => x !== tn) : [...current, tn]);

  const create = async () => {
    if (!destination || !hubId || !selected.length) return setError('Chagua mji, ofisi ya kupokea na angalau mzigo mmoja.');
    setBusy(true); setError(''); setNotice('');
    try {
      const result: any = await api.post('/super-agents/bulk-shipments', { destinationCity: destination, destinationSuperAgentId: hubId, trackingNumbers: selected });
      const hub = hubs.find(h => h.id === hubId) || null;
      setBatch({ id: Number(result.shipmentId), destinationCity: destination, totalParcels: Number(result.linkedCount ?? selected.length), lastMileSuperAgent: hub });
      setSelected([]); setCreatingBatch(false);
      const rejected = Array.isArray(result?.notFound) ? result.notFound : [];
      setNotice(rejected.length
        ? 'Shehena imeundwa kwa vifurushi ' + (result?.linkedCount ?? selected.length) + '. ' + rejected.length + ' havikuunganishwa kwa sababu haviko tayari au havimilikiwi na ofisi hii: ' + rejected.join(', ') + '. Hakiki kabla ya kutuma.'
        : 'Shehena imeundwa. Weka taarifa za usafiri ili kuituma.');
      await load();
    } catch (e: any) { setError(e?.message || 'Imeshindwa kuunda shehena.'); }
    finally { setBusy(false); }
  };

  const addToBatch = async (target: Batch) => {
    if (!selected.length) return setError('Chagua angalau kifurushi kimoja.');
    setBusy(true); setError(''); setNotice('');
    try {
      const result: any = await api.post('/super-agents/bulk-shipments/' + target.id + '/add-parcels', {
        trackingNumbers: selected,
      });
      setNotice('Vifurushi ' + (result?.linkedCount ?? selected.length) + ' vimeongezwa kwenye shehena ' + (target.shipmentCode || target.id) + '.');
      setSelected([]); setAddTarget(null); await load();
    } catch (e: any) { setError(e?.message || 'Imeshindwa kuongeza vifurushi kwenye shehena.'); }
    finally { setBusy(false); }
  };

  const dispatchSingle = async () => {
    if (!dispatchParcel) return;
    if (!transportCompany.trim()) return setError('Weka jina la basi au kampuni ya usafiri.');
    setBusy(true); setError(''); setNotice('');
    try {
      await api.patch('/super-agents/parcels/' + encodeURIComponent(dispatchParcel.trackingNumber) + '/dispatch', {
        transportType: 'bus', busCompany: transportCompany.trim(),
        busTicketNumber: transportReference.trim() || undefined,
      });
      setNotice((dispatchParcel.customerNumber || dispatchParcel.trackingNumber) + ' imetumwa kwa usafiri.');
      setDispatchParcel(null); setTransportCompany(''); setTransportReference('');
      await load();
    } catch (e: any) { setError(e?.message || 'Imeshindwa kutuma kifurushi.'); }
    finally { setBusy(false); }
  };

  const dispatch = async (target: Batch) => {
    if (!company.trim()) return setError('Weka jina la basi au kampuni ya usafiri.');
    const parsedCost = cost.trim() ? Number(cost.trim()) : undefined;
    if (parsedCost !== undefined && (!Number.isFinite(parsedCost) || parsedCost < 0)) {
      return setError('Gharama ya usafiri lazima iwe namba halali isiyo chini ya sifuri.');
    }
    setBusy(true); setError(''); setNotice('');
    try {
      const result: any = await api.patch('/super-agents/bulk-shipments/' + target.id + '/dispatch', {
        transportCompany: company.trim(), transportRef: reference.trim() || undefined,
        totalShippingCost: parsedCost,
      });
      setNotice('Shehena imetumwa. Vifurushi: ' + (result?.parcelsDispatched ?? target.totalParcels) +
        (result?.handoverCode ? '. Namba ya makabidhiano: ' + result.handoverCode : '. Angalia sehemu ya Shehena kwa namba ya makabidhiano.'));
      setBatch(null); setCompany(''); setReference(''); setCost(''); await load();
    } catch (e: any) { setError(e?.message || 'Imeshindwa kutuma shehena.'); }
    finally { setBusy(false); }
  };

  return <ScrollView contentContainerStyle={s.body} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.brand} />}>
    <View style={s.hero}><Text style={s.eyebrow}>KENTEXA LOGISTICS</Text><Text style={s.heroTitle}>Tuma vifurushi</Text><Text style={s.heroLine}>Panga safari ya mzigo hadi ofisi inayopokea.</Text></View>
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={s.notice}>{notice}</Text>}
    {!!addTarget ? <View style={s.card}>
      <Text style={type.name}>Ongeza vifurushi · {addTarget.destinationCity}</Text>
      <Text style={type.meta}>Chagua mizigo mingine iliyo tayari kwenda kwenye shehena hii.</Text>
      {parcels.filter(p => p.destinationCity === addTarget.destinationCity).map(p => <Pressable key={p.trackingNumber} onPress={() => toggle(p.trackingNumber)} style={s.parcel}>
        <Text style={s.mark}>{selected.includes(p.trackingNumber) ? '☑' : '□'}</Text>
        <View style={{flex:1}}><Text style={s.code}>{p.customerNumber || p.trackingNumber}</Text><Text style={type.meta}>{p.itemDescription || p.destinationCity}</Text></View>
      </Pressable>)}
      <Button title={busy ? 'Inaongeza…' : 'Ongeza kwenye shehena (' + selected.length + ')'} onPress={() => addToBatch(addTarget)} disabled={busy || !selected.length}/>
      <Pressable onPress={() => { setAddTarget(null); setSelected([]); }} style={s.cancel}><Text>Rudi</Text></Pressable>
    </View> : !!dispatchParcel ? <View style={s.card}>
      <Text style={type.name}>Tuma kifurushi kimoja</Text>
      <Text style={s.code}>{dispatchParcel.customerNumber || dispatchParcel.trackingNumber} → {dispatchParcel.destinationCity}</Text>
      <Text style={type.meta}>Kifurushi hiki kitatumwa peke yake; hakitaunda shehena ya pamoja.</Text>
      <TextInput value={transportCompany} onChangeText={setTransportCompany} placeholder="Jina la basi / kampuni ya usafiri" style={s.input}/>
      <TextInput value={transportReference} onChangeText={setTransportReference} placeholder="Namba ya tiketi (si lazima)" style={s.input}/>
      <Button title={busy ? 'Inatuma…' : 'Thibitisha na tuma kifurushi'} onPress={dispatchSingle} disabled={busy || !transportCompany.trim()}/>
      <Pressable onPress={() => {setDispatchParcel(null);setTransportCompany('');setTransportReference('');}} style={s.cancel}><Text>Rudi</Text></Pressable>
    </View> : !!batch ? <View style={s.card}>
      <Text style={type.name}>Tuma shehena · {batch.destinationCity}</Text>
      <Text style={type.meta}>Vifurushi: {batch.totalParcels} · {batch.lastMileSuperAgent?.businessName || ''}</Text>
      <TextInput value={company} onChangeText={setCompany} placeholder="Jina la basi au kampuni ya usafiri" style={s.input}/>
      <TextInput value={reference} onChangeText={setReference} placeholder="Namba ya tiketi / waybill (si lazima)" style={s.input}/>
      <TextInput value={cost} onChangeText={setCost} placeholder="Gharama ya usafiri TZS (si lazima)" keyboardType="decimal-pad" style={s.input}/>
      <Button title={busy ? 'Inatuma…' : 'Thibitisha na tuma shehena'} onPress={() => dispatch(batch)} disabled={busy}/>
      <Pressable onPress={() => {setCreatingBatch(false);setDestination('');setSelected([]);setHubId(null);}} style={s.cancel}><Text>Rudi</Text></Pressable>
    </View> : <>
      <View style={s.sectionHead}><Text style={s.sectionTitle}>Vifurushi vya kutuma <Text style={s.count}>({parcels.length})</Text></Text></View>
      {parcels.length === 0 ? <Text style={type.meta}>Hakuna kifurushi kilicho tayari kutumwa kwa sasa.</Text> : parcels.map(p => <View key={p.trackingNumber} style={s.parcelCard}>
        <View style={s.parcelTop}><Text style={s.parcelCode}>{p.customerNumber || p.trackingNumber}</Text><Text style={s.parcelStatus}>Iko ofisini</Text></View>
        <Text style={s.route}>{'Ofisi yako'}  →  {p.destinationCity}</Text>
        {!!p.itemDescription && <Text style={s.parcelMeta}>{p.itemDescription}</Text>}
        <Pressable style={s.sendButton} onPress={() => {setDispatchParcel(p);setTransportCompany('');setTransportReference('');}}>
          <Text style={s.sendButtonText}>Tuma</Text>
        </Pressable>
      </View>)}
      <View style={s.shehenaHeading}>
        <Text style={s.sectionTitle}>Shehena <Text style={s.count}>({open.length})</Text></Text>
        <Text style={s.shehenaHint}>Kusanya vifurushi vingi vinavyosafiri njia moja.</Text>
      </View>
      <Button title="＋ Unda shehena ya vifurushi vingi" dark={false} onPress={() => {setDestination('');setSelected([]);setHubId(null);setBatch(null);setAddTarget(null);setCreatingBatch(true);setError('');}}/>
      {open.map(item => <View key={item.id} style={s.card}>
        <Text style={s.code}>{'Shehena ya ' + item.destinationCity}</Text>
        <Text style={type.meta}>{item.destinationCity} · Vifurushi ndani: {item.totalParcels}</Text>
        <Button title="Ongeza vifurushi" dark={false} onPress={() => {setSelected([]);setAddTarget(item);}}/>
        <Button title="Weka usafiri na tuma shehena" onPress={() => setBatch(item)}/>
      </View>)}
      {creatingBatch && <View style={s.card}>
        <Text style={type.name}>Anzisha shehena · Chagua mji</Text>
        <Text style={type.meta}>Chagua mji wa mwisho, ofisi ya kupokea na vifurushi vya safari hiyo.</Text>
        <View style={s.chips}>{cities.map(city=><Pressable key={city} onPress={()=>selectCity(city)} style={[s.chip,destination===city&&s.chipOn]}><Text style={{color:destination===city?'#fff':colors.ink}}>{city}</Text></Pressable>)}</View>
        {!!destination && hubs.map(h=><Pressable key={h.id} onPress={()=>setHubId(h.id)} style={[s.hub,hubId===h.id&&s.hubOn]}><Text style={type.name}>{h.businessName} {hubId===h.id?'✓':''}</Text></Pressable>)}
        {parcels.filter(p=>p.destinationCity===destination).map(p=><Pressable key={p.trackingNumber} onPress={()=>toggle(p.trackingNumber)} style={s.parcel}><Text style={s.mark}>{selected.includes(p.trackingNumber)?'☑':'□'}</Text><View style={{flex:1}}><Text style={s.code}>{p.customerNumber||p.trackingNumber}</Text><Text style={type.meta}>{p.itemDescription||p.destinationCity}</Text></View></Pressable>)}
        <Button title={busy?'Inaandaa…':'Unda shehena ('+selected.length+')'} onPress={create} disabled={busy||!selected.length||!hubId}/>
      </View>}
    </>}
  </ScrollView>;
}

const s=StyleSheet.create({
 body:{padding:16,paddingBottom:30,gap:13,backgroundColor:'#F4F7FC'},
 head:{gap:4},hero:{backgroundColor:'#092B68',borderRadius:21,padding:20,gap:6,minHeight:130,justifyContent:'center'},
 eyebrow:{fontSize:10,fontWeight:'800',letterSpacing:1.2,color:'#9CC5FF'},heroTitle:{fontSize:24,fontWeight:'900',color:'#fff'},heroLine:{fontSize:13,color:'#D8E6FF',lineHeight:19},
 section:{marginTop:10},sectionHead:{marginTop:2},shehenaHeading:{marginTop:12,gap:3},shehenaHint:{fontSize:12,color:'#718096'},sectionTitle:{fontSize:17,fontWeight:'900',color:'#142744'},count:{fontSize:14,color:'#718096'},
 fieldLabel:{fontSize:13,fontWeight:'800',color:'#536780',marginTop:5},
 card:{borderWidth:1,borderColor:'#E5EBF4',borderRadius:17,padding:15,gap:10,backgroundColor:'#fff'},
 code:{fontSize:16,fontWeight:'900',color:'#142744'},parcelCard:{backgroundColor:'#fff',borderRadius:15,borderWidth:1,borderColor:'#E5EBF4',padding:14,gap:8},parcelTop:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},parcelCode:{fontSize:15,fontWeight:'900',color:'#1554C0'},parcelStatus:{fontSize:11,fontWeight:'800',color:'#1554C0',backgroundColor:'#EEF4FF',paddingHorizontal:9,paddingVertical:5,borderRadius:10},route:{fontSize:13,color:'#536780'},parcelMeta:{fontSize:12,color:'#718096'},sendButton:{alignSelf:'flex-start',backgroundColor:'#16A34A',borderRadius:9,paddingHorizontal:18,paddingVertical:9},sendButtonText:{fontSize:13,fontWeight:'900',color:'#fff'},
 input:{borderWidth:1,borderColor:'#DCE4EF',borderRadius:12,paddingHorizontal:13,paddingVertical:12,fontSize:15,color:'#142744',backgroundColor:'#FBFCFE'},
 error:{color:'#B91C1C',fontSize:14,backgroundColor:'#FFF1F1',padding:11,borderRadius:11},notice:{color:'#167447',fontSize:14,backgroundColor:'#EAF8F0',padding:11,borderRadius:11},
 chips:{flexDirection:'row',flexWrap:'wrap',gap:8},chip:{paddingHorizontal:14,paddingVertical:10,borderWidth:1,borderColor:'#DCE4EF',borderRadius:13,backgroundColor:'#fff'},chipOn:{backgroundColor:'#1554C0',borderColor:'#1554C0'},
 hub:{flexDirection:'row',alignItems:'center',borderWidth:1,borderColor:'#E0E7F0',borderRadius:13,padding:13,backgroundColor:'#fff'},hubOn:{borderColor:'#1554C0',backgroundColor:'#EEF4FF'},
 parcel:{flexDirection:'row',alignItems:'center',borderBottomWidth:1,borderBottomColor:'#EDF1F6',paddingVertical:12},mark:{fontSize:21,paddingHorizontal:9,color:'#1554C0'},
 cancel:{alignItems:'center',padding:11},
});
