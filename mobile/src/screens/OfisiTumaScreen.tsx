import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api } from '../api/client';
import { ensureOfficeContext } from '../api/officeContext';
import { Button } from '../components/Ui';
import { colors, type } from '../theme';
import type { RootStackParams } from '../navigation/types';

type P = NativeStackScreenProps<RootStackParams, 'OfisiTuma'>;
type Parcel = { trackingNumber: string; customerNumber?: string; destinationCity: string; status: string; itemDescription?: string };
type Hub = { id: number; businessName: string; city: string; address?: string };
type Batch = { id: number; shipmentCode?: string; destinationCity: string; totalParcels: number; lastMileSuperAgent?: Hub | null };

export default function OfisiTumaScreen(_: P) {
  const [parcels, setParcels] = useState<Parcel[]>([]);
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [open, setOpen] = useState<Batch[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [destination, setDestination] = useState('');
  const [hubId, setHubId] = useState<number | null>(null);
  const [batch, setBatch] = useState<Batch | null>(null);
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
      setOpen(Array.isArray(openRows) ? openRows : []);
    } catch (e: any) { setError(e?.message || 'Imeshindwa kupakia TUMA.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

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
      setBatch({ id: Number(result.shipmentId), destinationCity: destination, totalParcels: Number(result.linkedCount || selected.length), lastMileSuperAgent: hub });
      setSelected([]); setNotice('Shehena imeundwa. Weka taarifa za usafiri ili kuituma.');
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

  const dispatch = async (target: Batch) => {
    if (!company.trim()) return setError('Weka jina la basi au kampuni ya usafiri.');
    setBusy(true); setError(''); setNotice('');
    try {
      const result: any = await api.patch('/super-agents/bulk-shipments/' + target.id + '/dispatch', {
        transportCompany: company.trim(), transportRef: reference.trim() || undefined,
        totalShippingCost: cost.trim() ? Number(cost) : undefined,
      });
      setNotice('Shehena imetumwa. Vifurushi: ' + (result?.parcelsDispatched ?? target.totalParcels) +
        (result?.handoverCode ? '. Namba ya makabidhiano: ' + result.handoverCode : '. Angalia sehemu ya Shehena kwa namba ya makabidhiano.'));
      setBatch(null); setCompany(''); setReference(''); setCost(''); await load();
    } catch (e: any) { setError(e?.message || 'Imeshindwa kutuma shehena.'); }
    finally { setBusy(false); }
  };

  return <ScrollView contentContainerStyle={s.body} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
    <View style={s.head}><Text style={type.title}>TUMA</Text><Text style={type.meta}>Chagua vifurushi, ofisi ya kupokea na usafiri.</Text></View>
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
    </View> : !!batch ? <View style={s.card}>
      <Text style={type.name}>Tuma shehena · {batch.destinationCity}</Text>
      <Text style={type.meta}>Vifurushi: {batch.totalParcels} · {batch.lastMileSuperAgent?.businessName || ''}</Text>
      <TextInput value={company} onChangeText={setCompany} placeholder="Jina la basi / kampuni ya usafiri" style={s.input}/>
      <TextInput value={reference} onChangeText={setReference} placeholder="Namba ya tiketi / waybill (si lazima)" style={s.input}/>
      <TextInput value={cost} onChangeText={setCost} placeholder="Gharama ya usafiri TZS (si lazima)" keyboardType="decimal-pad" style={s.input}/>
      <Button title={busy ? 'Inatuma…' : 'Thibitisha na tuma'} onPress={() => dispatch(batch)} disabled={busy}/>
      <Pressable onPress={() => setBatch(null)} style={s.cancel}><Text>Rudi</Text></Pressable>
    </View> : <>
      <Text style={type.name}>Shehena zilizo wazi ({open.length})</Text>
      {open.map(item => <View key={item.id} style={s.card}>
        <Text style={s.code}>{item.shipmentCode || 'Shehena #' + item.id}</Text>
        <Text style={type.meta}>{item.destinationCity} · Vifurushi: {item.totalParcels}</Text>
        <Button title="Ongeza vifurushi" dark={false} onPress={() => { setSelected([]); setAddTarget(item); }}/>
        <Button title="Weka usafiri na tuma" onPress={() => setBatch(item)}/>
      </View>)}
      <Text style={[type.name, s.section]}>Unda shehena mpya</Text>
      <Text style={type.small}>Mji wa mwisho</Text>
      <View style={s.chips}>{cities.map(city => <Pressable key={city} onPress={() => selectCity(city)} style={[s.chip, destination === city && s.chipOn]}><Text style={{color:destination===city?'#fff':colors.ink}}>{city}</Text></Pressable>)}</View>
      {!!destination && <>
        <Text style={type.small}>Ofisi ya kupokea · {destination}</Text>
        {hubs.map(hub => <Pressable key={hub.id} onPress={() => setHubId(hub.id)} style={[s.hub,hubId===hub.id&&s.hubOn]}>
          <View style={{flex:1}}><Text style={type.name}>{hub.businessName}</Text>{!!hub.address&&<Text style={type.meta}>{hub.address}</Text>}</View>
          <Text>{hubId===hub.id?'●':'○'}</Text>
        </Pressable>)}
        <Text style={type.small}>Chagua vifurushi ({selected.length})</Text>
        {parcels.filter(p=>p.destinationCity===destination).map(p=><Pressable key={p.trackingNumber} onPress={()=>toggle(p.trackingNumber)} style={s.parcel}>
          <Text style={s.mark}>{selected.includes(p.trackingNumber)?'☑':'□'}</Text>
          <View style={{flex:1}}><Text style={s.code}>{p.customerNumber||p.trackingNumber}</Text><Text style={type.meta}>{p.itemDescription||p.destinationCity}</Text></View>
        </Pressable>)}
        <Button title={busy?'Inaandaa…':'Unda shehena ('+selected.length+')'} onPress={create} disabled={busy||!selected.length||!hubId}/>
      </>}
    </>}
  </ScrollView>;
}

const s=StyleSheet.create({
 body:{padding:16,gap:12,backgroundColor:'#fff'},head:{gap:3},card:{borderWidth:1,borderColor:colors.line,borderRadius:14,padding:14,gap:9},
 section:{marginTop:12},code:{fontSize:16,fontWeight:'800',color:colors.ink},input:{borderWidth:1,borderColor:colors.line,borderRadius:10,padding:12,fontSize:16,color:colors.ink},
 error:{color:colors.danger,fontSize:14},notice:{color:'#15803d',fontSize:14},chips:{flexDirection:'row',flexWrap:'wrap',gap:8},
 chip:{paddingHorizontal:13,paddingVertical:9,borderWidth:1,borderColor:colors.line,borderRadius:20},chipOn:{backgroundColor:colors.ink,borderColor:colors.ink},
 hub:{flexDirection:'row',alignItems:'center',borderWidth:1,borderColor:colors.line,borderRadius:12,padding:12},hubOn:{borderColor:colors.ink,backgroundColor:colors.soft},
 parcel:{flexDirection:'row',alignItems:'center',borderBottomWidth:1,borderBottomColor:colors.line,paddingVertical:10},mark:{fontSize:19,paddingHorizontal:8,color:colors.ink},
 cancel:{alignItems:'center',padding:8},
});
