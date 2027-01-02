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
      setError(String(e?.message || '').includes('Cannot POST') ? 'Huduma ya kurejesha namba bado haijawezeshwa kwenye seva. Usitume kifurushi tena; wasiliana na msaada wa Kentexa.' : (e?.message || 'Imeshindikana kurejesha namba ya makabidhiano.'));
    } finally {
      setBusy('');
    }
  };

  return (
    <ScrollView contentContainerStyle={s.body}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor="#1554C0" />}>
      <View style={s.hero}>
        <Text style={s.eyebrow}>KENTEXA LOGISTICS</Text>
        <Text style={s.heroTitle}>Usimamizi wa shehena</Text>
        <Text style={s.heroLine}>Pokea mizigo inayoingia na fuatilia makabidhiano uliyotuma.</Text>
      </View>
      {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
      {!!notice && <Text accessibilityLiveRegion="polite" style={s.notice}>{notice}</Text>}

      <Text style={s.sectionTitle}>Zinazoingia <Text style={s.count}>({incoming.length})</Text></Text>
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

      <Text style={[s.sectionTitle, s.section]}>Nilizotuma <Text style={s.count}>({sent.length})</Text></Text>
      {sent.length === 0 && !loading && <Text style={type.meta}>Bado hujatuma shehena.</Text>}
      {sent.map((row) => (
        <View key={row.id} style={s.card}>
          <Text style={s.code}>{row.shipmentCode || 'Shehena #' + row.id}</Text>
          <Text style={type.meta}>Kwenda: {row.destinationCity || '—'} · Vifurushi: {row.totalParcels}</Text>
          {!!row.handoverCode ? (
            <>
              <Text style={type.small}>Namba ya makabidhiano · itumie kuthibitisha kupokea</Text>
              <Text selectable style={s.handover}>{row.handoverCode}</Text>
              {row.codeRecovered && !row.receiverNotified && <Text style={s.warning}>SMS haijathibitishwa kufika. Wasiliana na ofisi inayopokea na uwape namba hii.</Text>}
            </>
          ) : (
            <>
              <Text style={s.warning}>Namba ya makabidhiano haikupatikana.</Text>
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
  body:{padding:16,paddingBottom:30,gap:13,backgroundColor:'#F4F7FC'},
  head:{gap:4,marginBottom:4},
  hero:{backgroundColor:'#092B68',borderRadius:21,padding:20,gap:6,minHeight:130,justifyContent:'center'},
  eyebrow:{fontSize:10,fontWeight:'800',letterSpacing:1.2,color:'#9CC5FF'},
  heroTitle:{fontSize:28,fontWeight:'900',color:'#fff'},heroLine:{fontSize:13,lineHeight:19,color:'#D8E6FF'},
  section:{marginTop:12},sectionTitle:{fontSize:20,fontWeight:'900',color:'#142744'},count:{fontSize:14,color:'#718096'},
  card:{borderWidth:1,borderColor:'#E5EBF4',borderRadius:17,padding:15,gap:10,backgroundColor:'#fff'},
  code:{fontSize:17,fontWeight:'900',color:'#142744'},
  input:{borderWidth:1.5,borderColor:'#C8D7EC',borderRadius:12,paddingHorizontal:14,paddingVertical:13,fontSize:16,color:'#142744',backgroundColor:'#FBFCFE'},
  reason:{minHeight:68,textAlignVertical:'top'},
  secondary:{borderWidth:1.5,borderColor:'#B9CDED',borderRadius:11,padding:13,alignItems:'center',backgroundColor:'#EAF1FF'},
  secondaryText:{color:'#1554C0',fontWeight:'900',fontSize:14},
  handover:{fontSize:29,fontWeight:'900',letterSpacing:6,color:'#1554C0',backgroundColor:'#EAF1FF',padding:12,borderRadius:12,textAlign:'center'},
  error:{color:'#B91C1C',fontSize:14,backgroundColor:'#FFF1F1',padding:11,borderRadius:11},
  notice:{color:'#167447',fontSize:14,backgroundColor:'#EAF8F0',padding:11,borderRadius:11},
  warning:{color:'#A45A0A',fontSize:13,lineHeight:19,backgroundColor:'#FFF7E8',padding:10,borderRadius:10},
});
