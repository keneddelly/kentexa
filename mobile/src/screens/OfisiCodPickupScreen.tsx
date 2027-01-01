import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api } from '../api/client';
import { ensureOfficeContext } from '../api/officeContext';
import { Button } from '../components/Ui';
import { colors, type } from '../theme';
import type { RootStackParams } from '../navigation/types';

type P = NativeStackScreenProps<RootStackParams, 'OfisiCodPickup'>;
type Parcel = {
  id: number;
  trackingNumber: string;
  status: string;
  description?: string | null;
  buyerName?: string | null;
  order?: { paymentMethod?: string; codRemainingBalance?: number | string; codBalanceCollected?: boolean } | null;
};
const money = (value: unknown) => Number(value || 0).toLocaleString('en-US');

export default function OfisiCodPickupScreen(_: P) {
  const [rows, setRows] = useState<Parcel[]>([]);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);

  const load = useCallback(async (offset = 0, append = false) => {
    setLoading(true); setError('');
    try {
      const office = await ensureOfficeContext();
      if (office.status !== 'ok') throw new Error(office.status === 'choose'
        ? 'Rudi Mwanzo uchague ofisi unayotumia.'
        : 'Ofisi yako haijawashwa bado.');
      const queue: any = await api.get('/super-agents/cod-pickups?limit=50&offset=' + offset);
      if (!Array.isArray(queue?.items)) throw new Error('Orodha ya vifurushi vya COD haipatikani.');
      setRows(current => append ? [...current, ...queue.items] : queue.items);
      setHasMore(!!queue.hasMore);
      setNextOffset(offset + queue.items.length);
    } catch (e: any) { setError(e?.message || 'Imeshindikana kupakia vifurushi vya COD.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(0, false); }, [load]);

  const loadMore = async () => {
    if (!hasMore || loading || busy) return;
    await load(nextOffset, true);
  };

  const issueCode = async (row: Parcel) => {
    setBusy('issue:' + row.trackingNumber); setError(''); setNotice('');
    try {
      await api.post('/super-agents/parcels/' + encodeURIComponent(row.trackingNumber) + '/pickup-code');
      setNotice('Namba ya tarakimu 6 imetumwa kwa simu ya mpokeaji. Mwombe mpokeaji akupe namba hiyo.');
    } catch (e: any) { setError(e?.message || 'Imeshindikana kutuma namba kwa mpokeaji.'); }
    finally { setBusy(''); }
  };

  const confirm = async (row: Parcel) => {
    const code = (codes[row.trackingNumber] || '').trim();
    const rawAmount = (amounts[row.trackingNumber] || '').replace(/,/g, '').trim();
    const amount = Number(rawAmount);
    const expected = Number(row.order?.codRemainingBalance || 0);
    if (!/^\d{6}$/.test(code)) { setError('Weka namba sahihi ya tarakimu 6 kutoka kwa mpokeaji.'); return; }
    if (!rawAmount || !Number.isFinite(amount) || amount < 0) { setError('Weka kiasi halisi cha fedha ulichopokea.'); return; }
    if (Math.round(amount * 100) !== Math.round(expected * 100)) {
      setError('Kiasi lazima kilingane na salio la COD: TZS ' + money(expected) + '.'); return;
    }
    setBusy('confirm:' + row.trackingNumber); setError(''); setNotice('');
    try {
      await api.post('/super-agents/parcels/' + encodeURIComponent(row.trackingNumber) + '/confirm-pickup',
        { code, codBalanceCollected: amount });
      setNotice('Makabidhiano na ukusanyaji wa COD vimethibitishwa. Kifurushi: ' + row.trackingNumber);
      setCodes(v => ({ ...v, [row.trackingNumber]: '' }));
      setAmounts(v => ({ ...v, [row.trackingNumber]: '' }));
      await load();
    } catch (e: any) { setError(e?.message || 'Imeshindikana kuthibitisha makabidhiano ya COD.'); }
    finally { setBusy(''); }
  };

  return <ScrollView contentContainerStyle={s.body}
    refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor="#1554C0" />}>
    <View style={s.hero}>
      <Text style={s.eyebrow}>MALIPO NA MAKABIDHIANO</Text>
      <Text style={s.heroTitle}>COD pickup</Text>
      <Text style={s.heroLine}>Thibitisha mpokeaji, hesabu fedha na kabidhi kifurushi.</Text>
    </View>
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={s.notice}>{notice}</Text>}
    <View style={s.warningBox}>
      <Text style={s.warning}>Usikabidhi kifurushi kabla ya kupokea na kuhesabu fedha. Mfumo utakubali kiasi kinacholingana tu na salio la COD la oda.</Text>
    </View>
    <Text style={s.sectionTitle}>Vinavyosubiri <Text style={s.count}>({rows.length})</Text></Text>
    {rows.length === 0 && !loading && !error && <Text style={type.meta}>Hakuna kifurushi cha COD kinachosubiri kuchukuliwa kwenye ofisi hii.</Text>}
    {rows.map(row => {
      const expected = Number(row.order?.codRemainingBalance || 0);
      return <View key={row.id} style={s.card}>
        <Text style={s.tracking}>{row.trackingNumber}</Text>
        {!!row.description && <Text style={type.meta}>{row.description}</Text>}
        <Text style={s.amount}>Salio la kupokea: TZS {money(expected)}</Text>
        <Text style={type.small}>Hali: {String(row.status).replace(/_/g, ' ')}</Text>
        <Button title={busy === 'issue:' + row.trackingNumber ? 'Inatuma…' : 'Tuma namba kwa mpokeaji'}
          onPress={() => issueCode(row)} disabled={!!busy} />
        <TextInput value={codes[row.trackingNumber] || ''}
          onChangeText={v => setCodes(old => ({ ...old, [row.trackingNumber]: v.replace(/\D/g, '').slice(0, 6) }))}
          placeholder="Namba ya mpokeaji (tarakimu 6)" keyboardType="number-pad" maxLength={6}
          style={s.input} accessibilityLabel="Namba ya uthibitisho ya mpokeaji" />
        <TextInput value={amounts[row.trackingNumber] || ''}
          onChangeText={v => setAmounts(old => ({ ...old, [row.trackingNumber]: v.replace(/[^0-9.]/g, '') }))}
          placeholder={'Fedha iliyopokelewa (TZS ' + money(expected) + ')'} keyboardType="decimal-pad"
          style={s.input} accessibilityLabel="Kiasi cha fedha cha COD kilichopokelewa" />
        <Button title={busy === 'confirm:' + row.trackingNumber ? 'Inathibitisha…' : 'Thibitisha fedha na kabidhi'}
          onPress={() => confirm(row)} disabled={!!busy} />
      </View>;
    })}
    {hasMore && <Button title={loading ? 'Inapakia…' : 'Pakia vingine'} onPress={loadMore} disabled={loading || !!busy} />}
  </ScrollView>;
}

const s = StyleSheet.create({
  body:{padding:16,paddingBottom:30,gap:13,backgroundColor:'#F4F7FC'},
  head:{gap:4,marginBottom:4},
  hero:{backgroundColor:'#092B68',borderRadius:21,padding:20,gap:6,minHeight:130,justifyContent:'center'},
  eyebrow:{fontSize:10,fontWeight:'800',letterSpacing:1.2,color:'#9CC5FF'},
  heroTitle:{fontSize:24,fontWeight:'900',color:'#fff'},heroLine:{fontSize:13,lineHeight:19,color:'#D8E6FF'},
  sectionTitle:{fontSize:17,fontWeight:'900',color:'#142744'},count:{fontSize:14,color:'#718096'},
  card:{borderWidth:1,borderColor:'#E5EBF4',borderRadius:17,padding:15,gap:10,backgroundColor:'#fff'},
  tracking:{fontSize:18,fontWeight:'900',color:'#142744'},
  amount:{fontSize:17,fontWeight:'900',color:'#167447',backgroundColor:'#EAF8F0',padding:11,borderRadius:11},
  input:{borderWidth:1,borderColor:'#DCE4EF',borderRadius:12,paddingHorizontal:13,paddingVertical:12,fontSize:15,color:'#142744',backgroundColor:'#FBFCFE'},
  warningBox:{borderWidth:1,borderColor:'#F1C46B',borderRadius:13,padding:12,backgroundColor:'#FFF7E8'},
  warning:{color:'#92400E',fontSize:13,lineHeight:19},
  error:{color:'#B91C1C',fontSize:14,backgroundColor:'#FFF1F1',padding:11,borderRadius:11},
  notice:{color:'#167447',fontSize:14,backgroundColor:'#EAF8F0',padding:11,borderRadius:11},
});
