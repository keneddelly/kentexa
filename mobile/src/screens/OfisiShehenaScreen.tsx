import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api } from '../api/client';
import { ensureOfficeContext } from '../api/officeContext';
import { Button, Empty } from '../components/Ui';
import { colors, type } from '../theme';
import type { RootStackParams } from '../navigation/types';

type P = NativeStackScreenProps<RootStackParams, 'OfisiShehena'>;
type Incoming = {
  id: number;
  shipmentCode?: string;
  originCity?: string;
  totalParcels: number;
  transportCompany?: string | null;
  transportRef?: string | null;
  fromOffice?: string | null;
};
type Sent = {
  id: number;
  shipmentCode?: string;
  destinationCity?: string;
  totalParcels: number;
  handoverCode?: string | null;
  status: string;
  codeRecovered?: boolean;
  receiverNotified?: boolean;
};

export default function OfisiShehenaScreen(_: P) {
  const [incoming, setIncoming] = useState<Incoming[]>([]);
  const [sent, setSent] = useState<Sent[]>([]);
  const [codes, setCodes] = useState<Record<number, string>>({});
  const [reasons, setReasons] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const office = await ensureOfficeContext();
      if (office.status !== 'ok') {
        throw new Error(office.status === 'choose'
          ? 'Rudi Mwanzo uchague ofisi unayotumia kabla ya kufungua Shehena.'
          : 'Ofisi yako haijawashwa bado.');
      }
      const [arriving, dispatched] = await Promise.all([
        api.get<Incoming[]>('/super-agents/shehena/incoming'),
        api.get<Sent[]>('/super-agents/shehena/sent'),
      ]);
      setIncoming(Array.isArray(arriving) ? arriving : []);
      setSent(Array.isArray(dispatched) ? dispatched : []);
    } catch (e: any) {
      setError(e?.message || 'Imeshindikana kupakia shehena.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const receive = async (row: Incoming, withoutCode = false) => {
    const code = (codes[row.id] || '').trim();
    const reason = (reasons[row.id] || '').trim();
    if (!withoutCode && !code) {
      setError('Andika namba ya shehena kwanza.');
      return;
    }
    if (withoutCode && reason.length < 5) {
      setError('Eleza sababu ya kukosa namba kwa angalau herufi 5.');
      return;
    }
    setBusy('receive-' + row.id);
    setError('');
    setNotice('');
    try {
      const result: any = await api.post('/super-agents/shehena/' + row.id + '/receive',
        withoutCode ? { reason } : { code });
      if (result?.complete) {
        setIncoming((current) => current.filter((item) => item.id !== row.id));
        setNotice('Shehena ' + (row.shipmentCode || row.id) + ': vifurushi ' + result.received + ' vimepokelewa.');
      } else {
        setNotice('Vimepokelewa: ' + (result?.received || 0) + '. Vilivyobaki: ' + (result?.skipped || []).join(', ') + '. Shehena bado ipo kwenye orodha.');
      }
      setCodes((current) => ({ ...current, [row.id]: '' }));
      setReasons((current) => ({ ...current, [row.id]: '' }));
      await load();
    } catch (e: any) {
      setError(e?.message || 'Imeshindikana kupokea shehena. Hakiki namba au sababu.');
    } finally {
      setBusy('');
    }
  };

  const recover = async (row: Sent) => {
    setBusy('recover-' + row.id);
    setError('');
    setNotice('');
    try {
      const result: any = await api.post('/super-agents/shehena/' + row.id + '/recover-code');
      setSent((current) => current.map((item) => item.id === row.id ? {
        ...item,
        handoverCode: result?.handoverCode || null,
        codeRecovered: true,
        receiverNotified: !!result?.receiverNotified,
      } : item));
      if (result?.receiverNotified) {
        setNotice('Namba imerejeshwa na SMS imetumwa kwa mpokeaji.');
      } else {
        setNotice('Namba imerejeshwa. SMS haijathibitishwa kufika; wasiliana na ofisi inayopokea.');
      }
    } catch (e: any) {
      setError(e?.message || 'Imeshindikana kurejesha namba ya shehena.');
    } finally {
      setBusy('');
    }
  };

  return (
    <ScrollView contentContainerStyle={s.body}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor="#15803d" />}>
      <View style={s.head}>
        <Text style={type.title}>Shehena</Text>
        <Text style={type.meta}>Pokea shehena zinazoingia na fuatilia ulizotuma.</Text>
      </View>
      {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
      {!!notice && <Text accessibilityLiveRegion="polite" style={s.notice}>{notice}</Text>}

      <Text style={type.name}>Shehena zinazoingia ({incoming.length})</Text>
      {incoming.length === 0 && !loading && <Text style={type.meta}>Hakuna shehena inayosubiri kupokelewa.</Text>}
      {incoming.map((row) => (
        <View key={row.id} style={s.card}>
          <Text style={s.code}>{row.shipmentCode || 'Shehena #' + row.id}</Text>
          <Text style={type.meta}>{row.originCity || 'Mji haujawekwa'} · Vifurushi: {row.totalParcels}</Text>
          {!!row.fromOffice && <Text style={type.small}>Imetumwa na: {row.fromOffice}</Text>}
          {!!row.transportCompany && <Text style={type.small}>Usafiri: {row.transportCompany}</Text>}
          {!!row.transportRef && <Text style={type.small}>Rejea: {row.transportRef}</Text>}
          <TextInput value={codes[row.id] || ''} onChangeText={(value) => setCodes((current) => ({ ...current, [row.id]: value }))}
            placeholder="Namba ya shehena (tarakimu 6)" keyboardType="number-pad" maxLength={6}
            style={s.input} accessibilityLabel="Namba ya shehena" />
          <Button title={busy === 'receive-' + row.id ? 'Inapokea…' : 'Pokea kwa namba'}
            onPress={() => receive(row)} disabled={!!busy} />
          <TextInput value={reasons[row.id] || ''} onChangeText={(value) => setReasons((current) => ({ ...current, [row.id]: value }))}
            placeholder="Sababu ikiwa lebo/namba haipo" multiline style={[s.input, s.reason]}
            accessibilityLabel="Sababu ya kukosa namba ya shehena" />
          <Pressable onPress={() => receive(row, true)} disabled={!!busy}
            style={({ pressed }) => [s.secondary, pressed && { opacity: 0.7 }, !!busy && { opacity: 0.5 }]}>
            <Text style={s.secondaryText}>{busy === 'receive-' + row.id ? 'Inapokea…' : 'Pokea bila namba'}</Text>
          </Pressable>
        </View>
      ))}

      <Text style={[type.name, s.section]}>Shehena nilizotuma ({sent.length})</Text>
      {sent.length === 0 && !loading && <Text style={type.meta}>Bado hujatuma shehena.</Text>}
      {sent.map((row) => (
        <View key={row.id} style={s.card}>
          <Text style={s.code}>{row.shipmentCode || 'Shehena #' + row.id}</Text>
          <Text style={type.meta}>Kwenda: {row.destinationCity || '—'} · Vifurushi: {row.totalParcels}</Text>
          {!!row.handoverCode ? (
            <>
              <Text style={type.small}>Namba ya kuandika kwenye mzigo</Text>
              <Text selectable style={s.handover}>{row.handoverCode}</Text>
              {row.codeRecovered && !row.receiverNotified && <Text style={s.warning}>SMS haijathibitishwa kufika. Wasiliana na ofisi inayopokea na uwape namba hii.</Text>}
            </>
          ) : (
            <>
              <Text style={s.warning}>Namba haikupatikana wakati wa kutuma.</Text>
              <Button title={busy === 'recover-' + row.id ? 'Inarejesha…' : 'Rejesha namba'}
                onPress={() => recover(row)} disabled={!!busy} />
            </>
          )}
          <Text style={type.small}>Hali: {row.status === 'arrived' ? 'Imefika' : 'Imetumwa'}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  body: { padding: 16, gap: 12, backgroundColor: '#fff' },
  head: { gap: 3, marginBottom: 4 },
  card: { borderWidth: 1, borderColor: colors.line, borderRadius: 14, padding: 14, gap: 8 },
  code: { fontSize: 17, fontWeight: '800', color: colors.ink },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, fontSize: 16, color: colors.ink },
  reason: { minHeight: 68, textAlignVertical: 'top' },
  secondary: { borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 12, alignItems: 'center' },
  secondaryText: { color: colors.ink, fontWeight: '700' },
  handover: { fontSize: 28, fontWeight: '900', letterSpacing: 6, color: '#15803d' },
  error: { color: colors.danger, fontSize: 14 },
  notice: { color: '#15803d', fontSize: 14 },
  warning: { color: '#b45309', fontSize: 13 },
  section: { marginTop: 12 },
});
