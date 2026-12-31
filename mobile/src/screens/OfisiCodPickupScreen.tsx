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
    refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor="#15803d" />}>
    <View style={s.head}>
      <Text style={type.title}>COD — Makabidhiano</Text>
      <Text style={type.meta}>Thibitisha mpokeaji, fedha taslimu na kukabidhi kifurushi.</Text>
    </View>
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={s.notice}>{notice}</Text>}
    <View style={s.warningBox}>
      <Text style={s.warning}>Usikabidhi kifurushi kabla ya kupokea na kuhesabu fedha. Mfumo utakubali kiasi kinacholingana tu na salio la COD la oda.</Text>
    </View>
    <Text style={type.name}>Vifurushi vya COD vinavyosubiri ({rows.length})</Text>
    {rows.length === 0 && !loading && <Text style={type.meta}>Hakuna kifurushi cha COD kinachosubiri kuchukuliwa kwenye ofisi hii.</Text>}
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
  body: { padding: 16, gap: 12, backgroundColor: '#fff' },
  head: { gap: 3, marginBottom: 4 },
  card: { borderWidth: 1, borderColor: colors.line, borderRadius: 14, padding: 14, gap: 9 },
  tracking: { fontSize: 18, fontWeight: '800', color: colors.ink },
  amount: { fontSize: 17, fontWeight: '800', color: '#15803d' },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, fontSize: 16, color: colors.ink },
  warningBox: { borderWidth: 1, borderColor: '#f59e0b', borderRadius: 12, padding: 12 },
  warning: { color: '#92400e', fontSize: 14, lineHeight: 20 },
  error: { color: colors.danger, fontSize: 14 },
  notice: { color: '#15803d', fontSize: 14 },
});
