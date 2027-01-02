import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api/client';
import { ensureOfficeContext } from '../api/officeContext';
import { Button } from '../components/Ui';
import { colors, type } from '../theme';
import type { RootStackParams } from '../navigation/types';

type P = NativeStackScreenProps<RootStackParams, 'OfisiTuma'>;
type Parcel = { trackingNumber: string; customerNumber?: string; destinationCity: string; originCity?: string; status: string; itemDescription?: string; senderName?: string; recipientName?: string; senderPhone?: string; recipientPhone?: string; buyerPhone?: string; orderTrackingNumber?: string };
type Hub = { id: number; businessName: string; city: string; address?: string };
type Transport = { id: number; name: string; type?: string | null; phone?: string | null; relation: 'own' | 'partner' };
type Batch = { id: number; shipmentCode?: string; destinationCity: string; totalParcels: number; createdAt?: string; lastMileSuperAgent?: Hub | null };

export default function OfisiTumaScreen(_: P) {
  const [parcels, setParcels] = useState<Parcel[]>([]);
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [transporters, setTransporters] = useState<Transport[]>([]);
  const [transportProviderId, setTransportProviderId] = useState<number | null>(null);
  const [open, setOpen] = useState<Batch[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [destination, setDestination] = useState('');
  const [creatingBatch, setCreatingBatch] = useState(false);
  const [hubId, setHubId] = useState<number | null>(null);
  const [batch, setBatch] = useState<Batch | null>(null);
  const [dispatchParcel, setDispatchParcel] = useState<Parcel | null>(null);
  const [receiverMode, setReceiverMode] = useState<'office' | 'manual' | 'customer'>('office');
  const [manualReceiverName, setManualReceiverName] = useState('');
  const [manualReceiverPhone, setManualReceiverPhone] = useState('');
  const [manualReceiverAddress, setManualReceiverAddress] = useState('');
  const [transportCompany, setTransportCompany] = useState('');
  const [transportReference, setTransportReference] = useState('');
  const [addTarget, setAddTarget] = useState<Batch | null>(null);
  const [choosingExistingBatchFor, setChoosingExistingBatchFor] = useState<Parcel | null>(null);
  const [company, setCompany] = useState('');
  const [reference, setReference] = useState('');
  const [cost, setCost] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [recovery, setRecovery] = useState<{ id: number; label: string } | null>(null);
  const cities = useMemo(() => [...new Set(parcels.map(p => p.destinationCity).filter(Boolean))].sort(), [parcels]);
  const selectedParcels = useMemo(() => parcels.filter(p => selected.includes(p.trackingNumber)), [parcels, selected]);
  const selfCollectPhone = useMemo(() => {
    if (!selectedParcels.length) return '';
    const phones = selectedParcels.map(p => String(p.buyerPhone || '').replace(/[\s()-]/g, ''));
    return phones[0] && phones.every(phone => phone === phones[0]) ? phones[0] : '';
  }, [selectedParcels]);

  const recoverHandoverCode = async () => {
    if (!recovery) return;
    setBusy(true); setError('');
    try {
      const result: any = await api.post('/super-agents/shehena/' + recovery.id + '/recover-code', {});
      if (!result?.handoverCode) throw new Error('Mfumo haujarejesha namba ya makabidhiano. Jaribu tena au wasiliana na msaada.');
      setNotice('Namba ya makabidhiano ya ' + recovery.label + ': ' + result.handoverCode);
      setRecovery(null);
    } catch (e: any) {
      setError(String(e?.message || '').includes('Cannot POST') ? 'Huduma ya kurejesha namba bado haijawezeshwa kwenye seva. Kifurushi kimetumwa; usitume tena.' : (e?.message || 'Imeshindwa kurejesha namba ya makabidhiano.'));
    } finally { setBusy(false); }
  };

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const office = await ensureOfficeContext();
      if (office.status !== 'ok') throw new Error(office.status === 'choose' ? 'Rudi Mwanzo uchague ofisi unayotumia.' : 'Ofisi yako haijawashwa bado.');
      const [candidateRows, openRows, transportResult] = await Promise.all([
        api.get<Parcel[]>('/super-agents/bulk-shipments/candidates'),
        api.get<Batch[]>('/super-agents/bulk-shipments/open'),
        api.get<any>('/super-agents/shehena/transport').catch(() => ({ transport: [] })),
      ]);
      setParcels(Array.isArray(candidateRows) ? candidateRows : []);
      setTransporters(Array.isArray(transportResult?.transport) ? transportResult.transport : []);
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
    if (!destination || !selected.length) return setError('Chagua mji na angalau mzigo mmoja.');
    if (receiverMode === 'office' && !hubId) return setError('Chagua ofisi ya kupokea.');
    if (receiverMode === 'customer' && (!selfCollectPhone || manualReceiverPhone.replace(/[\s()-]/g, '') !== selfCollectPhone)) return setError('Kujichukulia kunahitaji namba ileile ya mnunuzi kwa kila kifurushi kilichochaguliwa.');
    if (receiverMode !== 'office' && (!manualReceiverName.trim() || !manualReceiverPhone.trim())) return setError('Weka jina na simu ya atakayepokea.');
    setBusy(true); setError(''); setNotice('');
    try {
      const result: any = await api.post('/super-agents/bulk-shipments', { destinationCity: destination, destinationSuperAgentId: receiverMode === 'office' ? hubId : undefined, manualContactName: receiverMode === 'office' ? undefined : manualReceiverName.trim(), manualContactPhone: receiverMode === 'office' ? undefined : manualReceiverPhone.trim(), manualContactCity: destination, manualContactAddress: receiverMode === 'manual' ? manualReceiverAddress.trim() : undefined, trackingNumbers: selected });
      const hub = hubs.find(h => h.id === hubId) || null;
      setBatch({ id: Number(result.shipmentId), destinationCity: destination, totalParcels: Number(result.linkedCount ?? selected.length), lastMileSuperAgent: hub });
      setSelected([]); setCreatingBatch(false);
      const rejected = Array.isArray(result?.notFound) ? result.notFound : [];
      setNotice(rejected.length
        ? 'Shehena imeundwa kwa vifurushi ' + (result?.linkedCount ?? selected.length) + '. ' + rejected.length + ' havikuunganishwa kwa sababu haviko tayari au havimilikiwi na ofisi hii: ' + rejected.join(', ') + '. Hakiki kabla ya kutuma.'
        : 'Safari imeandaliwa. Weka taarifa za usafiri ili kutuma kifurushi.');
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

  // Web parity: a single parcel is a Shehena of one. Resolve who receives it,
  // create the canonical bulk shipment, then dispatch through the same handover flow.
  const dispatchSingle = async () => {
    if (!dispatchParcel) return;
    if (receiverMode === 'office' && !hubId) return setError('Chagua ofisi ya kupokea.');
    if (receiverMode !== 'office' && (!manualReceiverName.trim() || !manualReceiverPhone.trim())) {
      return setError('Weka jina na simu ya atakayepokea.');
    }
    if (!transportCompany.trim() && !transportProviderId) return setError('Chagua msafirishaji au andika jina la basi/kampuni.');
    setBusy(true); setError(''); setNotice('');
    try {
      const created: any = await api.post('/super-agents/bulk-shipments', {
        destinationCity: dispatchParcel.destinationCity,
        destinationSuperAgentId: receiverMode === 'office' ? hubId : undefined,
        manualContactName: receiverMode === 'office' ? undefined : manualReceiverName.trim(),
        manualContactPhone: receiverMode === 'office' ? undefined : manualReceiverPhone.trim(),
        manualContactCity: dispatchParcel.destinationCity,
        trackingNumbers: [dispatchParcel.trackingNumber],
      });
      if (!created?.shipmentId || Number(created.linkedCount || 0) !== 1) {
        throw new Error('Shehena haikuundwa kikamilifu kwa kifurushi hiki. Hakiki orodha kabla ya kujaribu tena.');
      }
      const sent: any = await api.patch('/super-agents/bulk-shipments/' + created.shipmentId + '/dispatch', {
        transportCompany: transportCompany.trim() || transporters.find(t => t.id === transportProviderId)?.name,
        transportProviderId: transportProviderId || undefined,
        transportRef: transportReference.trim() || undefined,
      });
      const parcelLabel = dispatchParcel.customerNumber || dispatchParcel.trackingNumber;
      setNotice('Kifurushi ' + parcelLabel + ' kimetumwa kupitia Shehena. ' +
        (sent?.handoverCode ? 'Namba ya makabidhiano (kwa ofisi inayopokea): ' + sent.handoverCode : 'Usafirishaji umethibitishwa; namba ya makabidhiano haikupatikana.'));
      setRecovery(sent?.handoverCode ? null : { id: Number(created.shipmentId), label: parcelLabel });
      setDispatchParcel(null); setTransportCompany(''); setTransportReference(''); setTransportProviderId(null);
      setManualReceiverName(''); setManualReceiverPhone(''); setHubId(null); await load();
    } catch (e: any) { setError(e?.message || 'Imeshindwa kutuma kifurushi kupitia Shehena.'); }
    finally { setBusy(false); }
  };

  const dispatch = async (target: Batch) => {
    if (!company.trim() && !transportProviderId) return setError('Chagua msafirishaji au andika jina la basi/kampuni.');
    const parsedCost = cost.trim() ? Number(cost.trim()) : undefined;
    if (parsedCost !== undefined && (!Number.isFinite(parsedCost) || parsedCost < 0)) {
      return setError('Gharama ya usafiri lazima iwe namba halali isiyo chini ya sifuri.');
    }
    setBusy(true); setError(''); setNotice('');
    try {
      const result: any = await api.patch('/super-agents/bulk-shipments/' + target.id + '/dispatch', {
        transportCompany: company.trim() || transporters.find(t => t.id === transportProviderId)?.name, transportProviderId: transportProviderId || undefined, transportRef: reference.trim() || undefined,
        totalShippingCost: parsedCost,
      });
      setNotice('Safari imetumwa. Vifurushi: ' + (result?.parcelsDispatched ?? target.totalParcels) +
        (result?.handoverCode ? '. Namba ya makabidhiano: ' + result.handoverCode : '. Usafirishaji umethibitishwa; namba ya makabidhiano haikupatikana.'));
      setRecovery(result?.handoverCode ? null : { id: target.id, label: 'Shehena ' + (target.shipmentCode || target.id) });
      setBatch(null); setCompany(''); setReference(''); setCost(''); setTransportProviderId(null); await load();
    } catch (e: any) { setError(e?.message || 'Imeshindwa kutuma shehena.'); }
    finally { setBusy(false); }
  };

  return <ScrollView contentContainerStyle={s.body} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.brand} />}>
    <View style={s.hero}><Text style={s.eyebrow}>KENTEXA LOGISTICS</Text><Text style={s.heroTitle}>Tuma vifurushi</Text><Text style={s.heroLine}>Panga safari ya mzigo hadi ofisi inayopokea.</Text></View>
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={s.notice}>{notice}</Text>}
    {!!recovery && <View style={s.card}>
      <Text style={type.name}>Namba ya makabidhiano haijapatikana</Text>
      <Text style={type.meta}>Shehena tayari imetumwa. Unaweza kuomba mfumo utoe namba ya makabidhiano tena bila kutuma kifurushi mara ya pili.</Text>
      <Button title={busy ? 'Inatafuta…' : 'Rejesha namba ya makabidhiano'} onPress={recoverHandoverCode} disabled={busy}/>
    </View>}
    {!!choosingExistingBatchFor ? <View style={s.card}>
      <Text style={type.name}>Ongeza kifurushi kwenye safari</Text>
      <Text style={type.meta}>{choosingExistingBatchFor.customerNumber || choosingExistingBatchFor.trackingNumber} · {choosingExistingBatchFor.destinationCity}</Text>
      <Text style={type.meta}>Chagua safari ya pamoja iliyopo. Kifurushi kitaongezwa kwenye safari hiyo bila kutengeneza safari nyingine.</Text>
      {open.filter(item => item.destinationCity === choosingExistingBatchFor.destinationCity).map(item => <Pressable key={item.id} style={s.hub} onPress={() => { setAddTarget(item); setSelected([choosingExistingBatchFor.trackingNumber]); setChoosingExistingBatchFor(null); }}>
        <View style={{flex:1}}><Text style={type.name}>Safari ya {item.destinationCity}</Text><Text style={type.meta}>Vifurushi: {item.totalParcels} · {item.shipmentCode || 'Safari inasubiri usafiri'}</Text></View><Text style={s.code}>Chagua</Text>
      </Pressable>)}
      {!open.some(item => item.destinationCity === choosingExistingBatchFor.destinationCity) && <Text style={type.meta}>Hakuna safari ya pamoja iliyo wazi kwa mji huu. Chagua “Panga safari mpya” badala yake.</Text>}
      <Button title="Panga safari mpya" dark={false} onPress={() => { setChoosingExistingBatchFor(null); setCreatingBatch(true); setDestination(choosingExistingBatchFor.destinationCity); setSelected([choosingExistingBatchFor.trackingNumber]); selectCity(choosingExistingBatchFor.destinationCity); }}/>
      <Pressable onPress={() => setChoosingExistingBatchFor(null)} style={s.cancel}><Text>Rudi kwenye vifurushi</Text></Pressable>
    </View> : !!addTarget ? <View style={s.card}>
      <Text style={type.name}>Ongeza vifurushi · {addTarget.destinationCity}</Text>
      <Text style={type.meta}>Chagua mizigo mingine iliyo tayari kwenda kwenye shehena hii.</Text>
      {parcels.filter(p => p.destinationCity === addTarget.destinationCity).map(p => <Pressable key={p.trackingNumber} onPress={() => toggle(p.trackingNumber)} style={s.parcel}>
        <Text style={s.mark}>{selected.includes(p.trackingNumber) ? '☑' : '□'}</Text>
        <View style={{flex:1}}><Text style={s.code}>{p.customerNumber || p.trackingNumber}</Text><Text style={type.meta}>{p.itemDescription || p.destinationCity}</Text></View>
      </Pressable>)}
      <Button title={busy ? 'Inaongeza…' : 'Ongeza kwenye safari (' + selected.length + ')'} onPress={() => addToBatch(addTarget)} disabled={busy || !selected.length}/>
      <Pressable onPress={() => { setAddTarget(null); setSelected([]); }} style={s.cancel}><Text>Rudi</Text></Pressable>
    </View> : !!dispatchParcel ? <View style={s.card}>
      <Text style={type.name}>Tuma kifurushi</Text>
      <Text style={s.code}>{dispatchParcel.customerNumber || dispatchParcel.trackingNumber} → {dispatchParcel.destinationCity}</Text>
      <Text style={type.meta}>Chagua atakayepokea huko, kisha weka usafiri. Mfumo utaratumia utaratibu uleule wa makabidhiano wa Kentexa.</Text>
      <Text style={s.fieldLabel}>Atakayepokea</Text>
      <View style={s.chips}>
        <Pressable onPress={() => setReceiverMode('office')} style={[s.chip,receiverMode==='office'&&s.chipOn]}><Text style={{color:receiverMode==='office'?'#fff':colors.ink}}>Ofisi ya Kentexa</Text></Pressable>
        <Pressable onPress={() => setReceiverMode('manual')} style={[s.chip,receiverMode==='manual'&&s.chipOn]}><Text style={{color:receiverMode==='manual'?'#fff':colors.ink}}>Mtu / ofisi nyingine</Text></Pressable>
        <Pressable onPress={() => {setReceiverMode('customer');setManualReceiverName(dispatchParcel.recipientName || '');setManualReceiverPhone(dispatchParcel.buyerPhone || '');}} style={[s.chip,receiverMode==='customer'&&s.chipOn]}><Text style={{color:receiverMode==='customer'?'#fff':colors.ink}}>Mteja mwenyewe</Text></Pressable>
      </View>
      {receiverMode==='office' && hubs.map(h=><Pressable key={h.id} onPress={()=>setHubId(h.id)} style={[s.hub,hubId===h.id&&s.hubOn]}><Text style={type.name}>{h.businessName} · {h.city} {hubId===h.id?'✓':''}</Text><Text style={type.meta}>{h.address || ''}</Text></Pressable>)}
      {receiverMode!=='office' && <>
        <TextInput value={manualReceiverName} onChangeText={setManualReceiverName} placeholder="Jina la mpokeaji" style={s.input}/>
        <TextInput value={manualReceiverPhone} onChangeText={setManualReceiverPhone} placeholder="Namba ya simu ya mpokeaji" keyboardType="phone-pad" style={s.input}/>
      </>}
      <Text style={s.fieldLabel}>Usafiri</Text>
      <Text style={s.fieldLabel}>Msafirishaji wa Kentexa (hiari)</Text>
      {transporters.map(t=><Pressable key={t.id} onPress={()=>{setTransportProviderId(transportProviderId===t.id?null:t.id);if(transportProviderId!==t.id)setTransportCompany(t.name);}} style={[s.hub,transportProviderId===t.id&&s.hubOn]}>
        <View style={{flex:1}}><Text style={type.name}>{t.name}</Text><Text style={type.meta}>{t.relation==='own'?'Msafirishaji wa ofisi yako':'Mshirika wa ofisi'}{t.phone?' · '+t.phone:''}</Text></View>
        {transportProviderId===t.id&&<Text style={s.code}>✓</Text>}
      </Pressable>)}
      <TextInput value={transportCompany} onChangeText={value=>{setTransportCompany(value);setTransportProviderId(null);}} placeholder="Au andika jina la basi / kampuni" style={s.input}/>
      <TextInput value={transportReference} onChangeText={setTransportReference} placeholder="Namba ya tiketi / rejea (hiari)" style={s.input}/>
      <Button title={busy ? 'Inatuma…' : 'Thibitisha kutuma kifurushi'} onPress={dispatchSingle} disabled={busy || (!transportCompany.trim() && !transportProviderId) || (receiverMode==='office'&&!hubId) || (receiverMode!=='office'&&(!manualReceiverName.trim()||!manualReceiverPhone.trim()))}/>
      <Pressable onPress={() => {setDispatchParcel(null);setTransportCompany('');setTransportReference('');setHubId(null);}} style={s.cancel}><Text>Rudi</Text></Pressable>
    </View> : !!batch ? <View style={s.card}>
      <Text style={type.name}>Tuma safari ya pamoja · {batch.destinationCity}</Text>
      <Text style={type.meta}>Vifurushi: {batch.totalParcels} · {batch.lastMileSuperAgent?.businessName || ''}</Text>
      <Text style={s.fieldLabel}>Msafirishaji wa Kentexa (hiari)</Text>
      {transporters.map(t=><Pressable key={t.id} onPress={()=>{setTransportProviderId(transportProviderId===t.id?null:t.id);if(transportProviderId!==t.id)setCompany(t.name);}} style={[s.hub,transportProviderId===t.id&&s.hubOn]}>
        <View style={{flex:1}}><Text style={type.name}>{t.name}</Text><Text style={type.meta}>{t.relation==='own'?'Msafirishaji wa ofisi yako':'Mshirika wa ofisi'}{t.phone?' · '+t.phone:''}</Text></View>
        {transportProviderId===t.id&&<Text style={s.code}>✓</Text>}
      </Pressable>)}
      <TextInput value={company} onChangeText={value=>{setCompany(value);setTransportProviderId(null);}} placeholder="Au andika jina la basi / kampuni" style={s.input}/>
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
        <Pressable style={s.sendButton} onPress={() => {setDispatchParcel(p);setTransportCompany('');setTransportReference('');setTransportProviderId(null);setHubId(null);setReceiverMode('office');setManualReceiverName('');setManualReceiverPhone('');selectCity(p.destinationCity);}}>
          <Text style={s.sendButtonText}>Tuma</Text>
        </Pressable>
        <Pressable style={[s.sendButton,{backgroundColor:'#EEF4FF'}]} onPress={() => {setSelected([]);setChoosingExistingBatchFor(p);setError('');setNotice('');}}>
          <Text style={[s.sendButtonText,{color:'#1554C0'}]}>Ongeza kwenye safari</Text>
        </Pressable>
      </View>)}
      {open.length > 0 && <Text style={s.shehenaHint}>Una safari za pamoja {open.length}. Chagua kifurushi hapo juu kisha “Ongeza kwenye safari” ili kukiunganisha na safari inayofaa.</Text>}
      {creatingBatch && <View style={s.card}>
        <Text style={type.name}>Panga safari ya pamoja · Chagua mji</Text>
        <Text style={type.meta}>Chagua mji wa mwisho, ofisi ya kupokea na vifurushi vya safari hiyo.</Text>
        <View style={s.chips}>{cities.map(city=><Pressable key={city} onPress={()=>selectCity(city)} style={[s.chip,destination===city&&s.chipOn]}><Text style={{color:destination===city?'#fff':colors.ink}}>{city}</Text></Pressable>)}</View>
        {!!destination && <>
          <Text style={s.fieldLabel}>Atakayepokea shehena</Text>
          <View style={s.chips}>
            <Pressable onPress={()=>setReceiverMode('office')} style={[s.chip,receiverMode==='office'&&s.chipOn]}><Text style={{color:receiverMode==='office'?'#fff':colors.ink}}>Ofisi ya Kentexa</Text></Pressable>
            <Pressable onPress={()=>setReceiverMode('manual')} style={[s.chip,receiverMode==='manual'&&s.chipOn]}><Text style={{color:receiverMode==='manual'?'#fff':colors.ink}}>Mtu / ofisi nyingine</Text></Pressable>
            {!!selfCollectPhone && <Pressable onPress={()=>{setReceiverMode('customer');setManualReceiverName(selectedParcels[0]?.recipientName || '');setManualReceiverPhone(selfCollectPhone);}} style={[s.chip,receiverMode==='customer'&&s.chipOn]}><Text style={{color:receiverMode==='customer'?'#fff':colors.ink}}>Wateja wajichukulie</Text></Pressable>}
          </View>
          {receiverMode==='office' ? hubs.map(h=><Pressable key={h.id} onPress={()=>setHubId(h.id)} style={[s.hub,hubId===h.id&&s.hubOn]}><Text style={type.name}>{h.businessName} · {h.city} {hubId===h.id?'✓':''}</Text><Text style={type.meta}>{h.address || ''}</Text></Pressable>) : receiverMode==='manual' ? <>
            <TextInput value={manualReceiverName} onChangeText={setManualReceiverName} placeholder="Jina la mpokeaji" style={s.input}/>
            <TextInput value={manualReceiverPhone} onChangeText={setManualReceiverPhone} placeholder="Namba ya simu ya mpokeaji" keyboardType="phone-pad" style={s.input}/>
            <TextInput value={manualReceiverAddress} onChangeText={setManualReceiverAddress} placeholder="Mahali / anwani ya mpokeaji (hiari)" style={s.input}/>
          </> : <>
            <Text style={type.meta}>Mteja atapokea ujumbe wa usafiri na atajichukulia mzigo mwenyewe. Namba inalingana na mnunuzi wa vifurushi vyote vilivyochaguliwa.</Text>
            <TextInput value={manualReceiverName} onChangeText={setManualReceiverName} placeholder="Jina la mteja" style={s.input}/>
            <TextInput value={manualReceiverPhone} onChangeText={setManualReceiverPhone} placeholder="Simu ya mteja" keyboardType="phone-pad" style={s.input}/>
          </>}
        </>}
        {parcels.filter(p=>p.destinationCity===destination).map(p=><Pressable key={p.trackingNumber} onPress={()=>toggle(p.trackingNumber)} style={s.parcel}><Text style={s.mark}>{selected.includes(p.trackingNumber)?'☑':'□'}</Text><View style={{flex:1}}><Text style={s.code}>{p.customerNumber||p.trackingNumber}</Text><Text style={type.meta}>{p.itemDescription||p.destinationCity}</Text></View></Pressable>)}
        <Button title={busy?'Inaandaa…':'Tuma vifurushi ('+selected.length+')'} onPress={create} disabled={busy||!selected.length||!destination||(receiverMode==='office'&&!hubId)||(receiverMode!=='office'&&(!manualReceiverName.trim()||!manualReceiverPhone.trim()))}/>
      </View>}
    </>}
  </ScrollView>;
}

const s=StyleSheet.create({
 body:{padding:16,paddingBottom:30,gap:13,backgroundColor:'#F4F7FC'},
 head:{gap:4},hero:{backgroundColor:'#092B68',borderRadius:21,padding:20,gap:6,minHeight:130,justifyContent:'center'},
 eyebrow:{fontSize:10,fontWeight:'800',letterSpacing:1.2,color:'#9CC5FF'},heroTitle:{fontSize:28,fontWeight:'900',color:'#fff'},heroLine:{fontSize:13,color:'#D8E6FF',lineHeight:19},
 section:{marginTop:10},sectionHead:{marginTop:2},shehenaHeading:{marginTop:12,gap:3},shehenaHint:{fontSize:12,color:'#718096'},sectionTitle:{fontSize:20,fontWeight:'900',color:'#142744'},count:{fontSize:14,color:'#718096'},
 fieldLabel:{fontSize:13,fontWeight:'800',color:'#536780',marginTop:5},
 card:{borderWidth:1,borderColor:'#E5EBF4',borderRadius:17,padding:15,gap:10,backgroundColor:'#fff'},
 code:{fontSize:16,fontWeight:'900',color:'#142744'},parcelCard:{backgroundColor:'#fff',borderRadius:15,borderWidth:1,borderColor:'#E5EBF4',padding:14,gap:8},parcelTop:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},parcelCode:{fontSize:15,fontWeight:'900',color:'#1554C0'},parcelStatus:{fontSize:11,fontWeight:'800',color:'#1554C0',backgroundColor:'#EEF4FF',paddingHorizontal:9,paddingVertical:5,borderRadius:10},route:{fontSize:13,color:'#536780'},parcelMeta:{fontSize:12,color:'#718096'},sendButton:{alignSelf:'flex-start',backgroundColor:'#1554C0',borderRadius:11,paddingHorizontal:22,paddingVertical:12,minWidth:94,alignItems:'center'},sendButtonText:{fontSize:15,fontWeight:'900',color:'#fff'},
 input:{borderWidth:1.5,borderColor:'#C8D7EC',borderRadius:12,paddingHorizontal:14,paddingVertical:13,fontSize:16,color:'#142744',backgroundColor:'#FBFCFE'},
 error:{color:'#B91C1C',fontSize:14,backgroundColor:'#FFF1F1',padding:11,borderRadius:11},notice:{color:'#167447',fontSize:14,backgroundColor:'#EAF8F0',padding:11,borderRadius:11},
 chips:{flexDirection:'row',flexWrap:'wrap',gap:8},chip:{paddingHorizontal:15,paddingVertical:12,borderWidth:1.5,borderColor:'#C8D7EC',borderRadius:13,backgroundColor:'#fff'},chipOn:{backgroundColor:'#1554C0',borderColor:'#1554C0'},
 hub:{flexDirection:'row',alignItems:'center',borderWidth:1,borderColor:'#E0E7F0',borderRadius:13,padding:13,backgroundColor:'#fff'},hubOn:{borderColor:'#1554C0',backgroundColor:'#EEF4FF'},
 parcel:{flexDirection:'row',alignItems:'center',borderBottomWidth:1,borderBottomColor:'#EDF1F6',paddingVertical:12},mark:{fontSize:21,paddingHorizontal:9,color:'#1554C0'},
 cancel:{alignItems:'center',padding:11},
});
