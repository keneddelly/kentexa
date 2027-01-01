import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api } from '../api/client';
import { ensureOfficeContext } from '../api/officeContext';
import { Button, Empty } from '../components/Ui';
import { useAuth } from '../auth/AuthContext';
import { colors, type } from '../theme';
import type { RootStackParams } from '../navigation/types';

type P = NativeStackScreenProps<RootStackParams, 'OfisiPokea'>;
type Parcel = {
  trackingNumber: string;
  orderId?: number | null;
  customerNumber?: string;
  status: string;
  myRole?: 'origin' | 'destination' | 'both';
  nextAction?: 'confirm_agent_handover' | 'agent_on_the_way' | 'receive_order' | 'receive_from_sender';
  pickupTask?: { id: number; agentName?: string | null } | null;
  sender?: { name?: string | null };
  destinationCity?: string | null;
  itemDescription?: string | null;
  sourceType?: string | null;
};
type Dashboard = {
  status?: string;
  activeRoleRequired?: boolean;
  agent?: { businessName?: string; city?: string };
  parcels?: Parcel[];
};
type Filter = 'all' | 'sender' | 'kentexa' | 'transit' | 'agent';

const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: 'all', label: 'Zote' },
  { key: 'sender', label: 'Walk-in / Mtumaji' },
  { key: 'kentexa', label: 'Oda za Kentexa' },
  { key: 'transit', label: 'Kutoka mikoa' },
  { key: 'agent', label: 'Kutoka kwa wakala' },
];

const labelFor = (p: Parcel) => p.customerNumber || p.trackingNumber;
const isTransit = (p: Parcel) => p.status === 'dispatched' || p.status === 'in_transit';
const matches = (p: Parcel, filter: Filter) => {
  if (filter === 'all') return true;
  if (filter === 'sender') return p.nextAction === 'receive_from_sender';
  if (filter === 'kentexa') return p.nextAction === 'receive_order' || p.sourceType === 'marketplace_order';
  if (filter === 'agent') return p.nextAction === 'confirm_agent_handover' || p.nextAction === 'agent_on_the_way';
  return isTransit(p) && p.myRole === 'destination';
};

export default function OfisiPokeaScreen({ navigation }: P) {
  const { user } = useAuth();
  const [data, setData] = useState<Dashboard | null>(null);
  const [expected, setExpected] = useState<Parcel[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [queueWarning, setQueueWarning] = useState('');
  const [busy, setBusy] = useState('');
  const [parcelNumber, setParcelNumber] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [found, setFound] = useState<any>(null);
  const [lookupMessage, setLookupMessage] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const office = await ensureOfficeContext();
      if (office.status !== 'ok') throw new Error(office.status === 'choose' ? 'Chagua ofisi yako kwenye Mwanzo kwanza.' : 'Ofisi yako haijawashwa bado.');
      const dashboard = await api.get<Dashboard>('/super-agents/dashboard');
      setData(dashboard);
      try {
        const rows = await api.get<Parcel[]>('/pickup-tasks/hub/expected');
        setExpected(Array.isArray(rows) ? rows : []);
        setQueueWarning('');
      } catch (e: any) {
        setExpected([]);
        setQueueWarning(e?.message || 'Orodha ya makabidhiano haipatikani kwa sasa.');
      }
    } catch (e: any) {
      setError(e?.message || 'Imeshindikana kupakia mizigo inayoingia.');
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { if (user) load(); }, [user, load]);

  const parcels = useMemo(() => {
    const map = new Map<string, Parcel>();
    (data?.parcels || []).filter(p => isTransit(p) && p.myRole === 'destination').forEach(p => map.set(p.trackingNumber, p));
    expected.forEach(p => {
      const existing = map.get(p.trackingNumber);
      // The expected-intake endpoint calls this field "kind"; normalize it
      // once here so source filters and detail views use a consistent value.
      const sourceType = p.sourceType || (
        (p as any).kind === 'marketplace' ? 'marketplace_order'
          : (p as any).kind === 'seller' ? 'seller_order'
          : 'shipment'
      );
      map.set(p.trackingNumber, {
        ...existing,
        ...p,
        sourceType,
        status: p.nextAction === 'confirm_agent_handover' ? 'awaiting_hub'
          : p.nextAction === 'agent_on_the_way' ? 'collected_by_agent'
          : p.nextAction === 'receive_order' ? 'marketplace_order' : (existing?.status || 'pending'),
        myRole: 'destination',
      });
    });
    return Array.from(map.values());
  }, [data, expected]);

  const shown = parcels.filter(p => matches(p, filter));

  // Match the web HubExpectedShipments workflow: one waybill/order/tracking input,
  // resolve against the office queue first, then load order or parcel details before
  // allowing the receiving clerk to confirm custody.
  const normalizeRef = (value: string) => String(value || '').toUpperCase().replace(/[\\s-]/g, '');
  const lookupParcel = async () => {
    const typed = parcelNumber.trim();
    if (!typed) return;
    setLookupBusy(true); setFound(null); setLookupMessage('');
    try {
      const row = parcels.find(p =>
        normalizeRef(p.trackingNumber) === normalizeRef(typed) ||
        normalizeRef(p.customerNumber || '') === normalizeRef(typed)
      );
      if (row) {
        if (row.nextAction === 'receive_order' && row.orderId) {
          setFound({ kind: 'order', order: { orderId: row.orderId, productName: row.itemDescription, destinationCity: row.destinationCity, sellerName: row.sender?.name, isCod: false } });
        } else setFound({ kind: 'parcel', parcel: row });
        return;
      }
      // Orders may be brought to the office before they appear in the expected queue.
      try {
        const order = await api.get<any>(`/orders/${encodeURIComponent(typed)}/agent-lookup`);
        if (order?.orderId) {
          setFound({ kind: 'order', order });
          return;
        }
      } catch { /* try the parcel tracking lookup below */ }
      const tracking = await api.get<any>(`/super-agents/track/${encodeURIComponent(typed)}`);
      const parcel = tracking?.data || tracking?.parcel || tracking;
      if (parcel?.trackingNumber || parcel?.customerNumber) {
        setFound({ kind: 'parcel', parcel: {
          ...parcel,
          trackingNumber: parcel.trackingNumber || typed,
          nextAction: 'receive_from_sender',
        } });
      } else {
        setLookupMessage('Namba haijapatikana. Hakikisha umeandika waybill au namba sahihi ya mzigo/oda.');
      }
    } catch (e: any) {
      setLookupMessage(e?.message || 'Imeshindikana kutafuta mzigo. Jaribu tena.');
    } finally { setLookupBusy(false); }
  };

  const confirmFound = async () => {
    if (!found) return;
    setBusy(found.kind === 'order' ? `order-${found.order.orderId}` : found.parcel.trackingNumber);
    setLookupMessage('');
    try {
      if (found.kind === 'order') {
        await api.patch(`/orders/${found.order.orderId}/super-agent-receive`, {
          originCity: data?.agent?.city,
          destinationCity: found.order.destinationCity,
        });
      } else {
        const p: Parcel = found.parcel;
        if (p.nextAction === 'confirm_agent_handover') {
          if (!p.pickupTask?.id) throw new Error('Taarifa za makabidhiano hazipo. Onyesha upya.');
          await api.post(`/pickup-tasks/${p.pickupTask.id}/hub-receive`);
        } else if (isTransit(p)) {
          await api.patch(`/super-agents/shipments/${encodeURIComponent(p.trackingNumber)}/arrived`, { city: data?.agent?.city });
        } else {
          await api.patch(`/super-agents/parcels/${encodeURIComponent(p.trackingNumber)}/status`, { status: 'received_at_hub', city: data?.agent?.city });
        }
      }
      setFound(null); setParcelNumber('');
      await load();
      Alert.alert('Imepokelewa', 'Taarifa za mzigo zimehifadhiwa kwenye ofisi.');
    } catch (e: any) {
      Alert.alert('Imeshindikana kupokea', e?.message || 'Jaribu tena.');
    } finally { setBusy(''); }
  };

  const receive = (parcel: Parcel) => {
    const title = parcel.nextAction === 'confirm_agent_handover' ? 'Thibitisha makabidhiano ya wakala?'
      : parcel.nextAction === 'receive_order' ? 'Pokea oda ya Kentexa?' : isTransit(parcel) ? 'Thibitisha mzigo umefika?' : 'Pokea kifurushi?';
    Alert.alert(title, labelFor(parcel) + ' — thibitisha tu baada ya mzigo kufika na kukaguliwa.', [
      { text: 'Ghairi', style: 'cancel' },
      { text: 'Thibitisha', onPress: async () => {
        setBusy(parcel.trackingNumber);
        try {
          const tracking = encodeURIComponent(parcel.trackingNumber);
          if (parcel.nextAction === 'confirm_agent_handover') {
            if (!parcel.pickupTask?.id) throw new Error('Taarifa za makabidhiano hazipo. Onyesha upya.');
            await api.post('/pickup-tasks/' + parcel.pickupTask.id + '/hub-receive');
          } else if (isTransit(parcel)) {
            await api.patch('/super-agents/shipments/' + tracking + '/arrived', { city: data?.agent?.city });
          } else if (parcel.nextAction === 'receive_order') {
            throw new Error('Mapokezi ya oda za Kentexa yataendelea kupitia utaratibu wa oda wa ofisi.');
          } else {
            await api.patch('/super-agents/parcels/' + tracking + '/status', { status: 'received_at_hub', city: data?.agent?.city });
          }
          await load();
        } catch (e: any) {
          Alert.alert('Imeshindikana kupokea', e?.message || 'Jaribu tena.');
        } finally { setBusy(''); }
      }},
    ]);
  };
  const counts = useMemo(() => ({
    all: parcels.length,
    sender: parcels.filter(p => matches(p, 'sender')).length,
    kentexa: parcels.filter(p => matches(p, 'kentexa')).length,
    transit: parcels.filter(p => matches(p, 'transit')).length,
    agent: parcels.filter(p => matches(p, 'agent')).length,
  }), [parcels]);

  if (!user) return <Empty title="Pokea mizigo" text="Ingia kuona shughuli za ofisi." action={<Button title="Ingia" onPress={() => navigation.navigate('Login')} />} />;
  if (error && !data) return <Empty title="Pokea mizigo" text={error} action={<Button title="Jaribu tena" onPress={load} />} />;

  return (
    <ScrollView contentContainerStyle={s.body} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.brand} />}>
      <View style={s.hero}>
        <Text style={s.eyebrow}>INCOMING OFFICE WORKSPACE</Text>
        <Text style={s.heroTitle}>Pokea mizigo</Text>
        <Text style={s.heroLine}>Kila kifurushi kinachoingia kwenye ofisi yako, kutoka kwa mtumaji, Kentexa, mkoa mwingine au wakala.</Text>
        <View style={s.heroActions}>
          <Pressable onPress={() => navigation.navigate('OfisiWalkIn')} style={s.walkin}>
            <Text style={s.walkinText}>＋ Sajili Walk-in mpya</Text>
          </Pressable>
          <Pressable onPress={() => navigation.navigate('OfisiCodPickup')} style={s.cod}>
            <Text style={s.codText}>COD pickup</Text>
          </Pressable>
        </View>
      </View>
      <View style={s.lookupCard}>
        <Text style={s.lookupTitle}>Pokea mzigo uliosajiliwa KenteXa</Text>
        <Text style={s.lookupHint}>Andika waybill, namba ya kufuatilia au namba ya oda. Taarifa za mzigo zitaonekana kabla ya kuthibitisha mapokezi.</Text>
        <View style={s.lookupRow}>
          <TextInput
            value={parcelNumber}
            onChangeText={(value) => { setParcelNumber(value); setFound(null); setLookupMessage(''); }}
            placeholder="Mfano: KTX 4829 1037 52 au namba ya oda"
            autoCapitalize="characters"
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={lookupParcel}
            style={s.lookupInput}
          />
          <Pressable disabled={!parcelNumber.trim() || lookupBusy} onPress={lookupParcel} style={[s.lookupButton, (!parcelNumber.trim() || lookupBusy) && { opacity: 0.5 }]}>
            <Text style={s.lookupButtonText}>{lookupBusy ? '...' : 'Tafuta'}</Text>
          </Pressable>
        </View>
        {!!lookupMessage && <Text style={s.warning}>{lookupMessage}</Text>}
        {found?.kind === 'order' && (
          <View style={s.foundCard}>
            <Text style={s.foundTitle}>Oda #{found.order.orderId}</Text>
            <Text style={s.foundMeta}>{found.order.productName || 'Mzigo'} · {found.order.destinationCity || found.order.deliveryAddress || 'Mahali pa mpokeaji'}</Text>
            <Text style={s.foundMeta}>Muuzaji: {found.order.sellerName || '—'} {found.order.sellerPhone || ''}</Text>
            <Text style={s.foundMeta}>Mpokeaji: {found.order.recipientName || found.order.buyerName || '—'}</Text>
            {!!found.order.isCod && <Text style={s.foundCod}>COD — malipo yanahitajika kwa mpokeaji.</Text>}
            <Pressable disabled={!!busy} onPress={confirmFound} style={s.confirmFound}>
              <Text style={s.confirmFoundText}>{busy ? 'Inapokea…' : 'Thibitisha kupokea oda'}</Text>
            </Pressable>
          </View>
        )}
        {found?.kind === 'parcel' && (
          <View style={s.foundCard}>
            <Text style={s.foundTitle}>{found.parcel.customerNumber || found.parcel.trackingNumber}</Text>
            <Text style={s.foundMeta}>Hali: {STATUS_SW[found.parcel.status] || 'Inasubiri kupokelewa'}</Text>
            {!!found.parcel.itemDescription && <Text style={s.foundMeta}>Mzigo: {found.parcel.itemDescription}</Text>}
            {!!found.parcel.sender?.name && <Text style={s.foundMeta}>Mtumaji: {found.parcel.sender.name}</Text>}
            {!!found.parcel.destinationCity && <Text style={s.foundMeta}>Mkoa wa mpokeaji: {found.parcel.destinationCity}</Text>}
            <Pressable disabled={!!busy} onPress={confirmFound} style={s.confirmFound}>
              <Text style={s.confirmFoundText}>{busy ? 'Inapokea…' : 'Thibitisha kupokea mzigo'}</Text>
            </Pressable>
          </View>
        )}
      </View>
      <View style={s.summary}>
        <Text style={s.summaryValue}>{parcels.length}</Text>
        <View style={{ flex: 1 }}>
          <Text style={s.summaryTitle}>Vifurushi vinavyoingia</Text>
          <Text style={s.summaryMeta}>Ofisi: {data?.agent?.businessName || data?.agent?.city || 'Ofisi yako'}</Text>
        </View>
      </View>
      <Text style={s.section}>Chagua aina ya mapokezi</Text>
      <View style={s.filters}>
        {FILTERS.map(item => (
          <Pressable key={item.key} onPress={() => setFilter(item.key)} style={[s.filter, filter === item.key && s.filterOn]}>
            <Text style={[s.filterText, filter === item.key && s.filterTextOn]}>{item.label}</Text>
            <Text style={[s.filterCount, filter === item.key && s.filterTextOn]}>{counts[item.key]}</Text>
          </Pressable>
        ))}
      </View>
      {!!queueWarning && <Text style={s.warning}>{queueWarning}</Text>}
      {!!error && <Text style={s.warning}>{error}</Text>}
      <Text style={s.section}>Vifurushi ({shown.length})</Text>
      {shown.length === 0 && <View style={s.empty}><Text style={s.emptyTitle}>Hakuna kifurushi kwenye kundi hili</Text><Text style={type.meta}>Vifurushi vipya vitaonekana hapa vikisajiliwa au vikielekezwa ofisini.</Text></View>}
      {shown.map(parcel => (
        <View key={parcel.trackingNumber} style={s.parcel}>
          <View style={s.parcelMark}><Text style={s.parcelMarkText}>↓</Text></View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={s.code}>{labelFor(parcel)}</Text>
            <Text style={s.meta}>{parcel.nextAction === 'receive_from_sender' ? 'Imewasilishwa na mtumaji'
              : parcel.nextAction === 'receive_order' ? 'Oda ya Kentexa'
              : parcel.nextAction === 'confirm_agent_handover' ? 'Inasubiri makabidhiano ya wakala'
              : parcel.nextAction === 'agent_on_the_way' ? 'Wakala yuko njiani'
              : isTransit(parcel) ? 'Inasafirishwa kutoka ofisi nyingine' : 'Inasubiri kupokelewa'}</Text>
            {!!parcel.itemDescription && <Text style={s.meta}>{parcel.itemDescription}</Text>}
            {!!parcel.sender?.name && <Text style={s.meta}>Mtumaji: {parcel.sender.name}</Text>}
          </View>
          {parcel.nextAction !== 'agent_on_the_way' && parcel.nextAction !== 'receive_order' && (
            <Pressable disabled={!!busy} onPress={() => receive(parcel)} style={[s.receive, !!busy && { opacity: 0.5 }]}>
              <Text style={s.receiveText}>{busy === parcel.trackingNumber ? '…' : 'Pokea'}</Text>
            </Pressable>
          )}
        </View>
      ))}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  body: { padding: 16, paddingBottom: 30, gap: 13, backgroundColor: '#F4F7FC' },
  hero: { backgroundColor: '#092B68', borderRadius: 21, padding: 20, gap: 7 },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: '#9CC5FF' },
  heroTitle: { fontSize: 25, fontWeight: '900', color: '#fff' },
  heroLine: { fontSize: 13, lineHeight: 19, color: '#D8E6FF' },
  heroActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 5 },
  walkin: { backgroundColor: '#fff', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11 },
  walkinText: { color: '#12366E', fontSize: 13, fontWeight: '900' },
  cod: { borderWidth: 1, borderColor: '#8FB5F2', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11 },
  codText: { color: '#fff', fontSize: 13, fontWeight: '900' },
  lookupCard: { backgroundColor: '#fff', borderRadius: 16, padding: 14, borderWidth: 1, borderColor: '#E5EBF4', gap: 9 },
  lookupTitle: { fontSize: 15, fontWeight: '900', color: '#142744' },
  lookupHint: { fontSize: 12, lineHeight: 18, color: '#718096' },
  lookupRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  lookupInput: { flex: 1, minWidth: 0, minHeight: 48, borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 11, paddingHorizontal: 12, fontSize: 13, color: '#142744' },
  lookupButton: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 15, borderRadius: 11, backgroundColor: '#1554C0' },
  lookupButtonText: { color: '#fff', fontSize: 13, fontWeight: '900' },
  foundCard: { backgroundColor: '#EFF6FF', borderRadius: 12, borderWidth: 1, borderColor: '#93C5FD', padding: 12, gap: 5 },
  foundTitle: { fontSize: 15, fontWeight: '900', color: '#12366E' },
  foundMeta: { fontSize: 12, lineHeight: 17, color: '#334155' },
  foundCod: { fontSize: 12, fontWeight: '800', color: '#1D4ED8' },
  confirmFound: { marginTop: 6, backgroundColor: '#16834A', borderRadius: 10, padding: 12, alignItems: 'center' },
  confirmFoundText: { color: '#fff', fontSize: 13, fontWeight: '900' },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#E5EBF4', padding: 14 },
  summaryValue: { fontSize: 29, fontWeight: '900', color: '#1554C0' },
  summaryTitle: { fontSize: 14, fontWeight: '900', color: '#142744' },
  summaryMeta: { fontSize: 12, color: '#718096', marginTop: 2 },
  section: { fontSize: 17, fontWeight: '900', color: '#142744', marginTop: 4 },
  filters: { gap: 8 },
  filter: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: '#E5EBF4', borderRadius: 13, paddingHorizontal: 13 },
  filterOn: { borderColor: '#1554C0', backgroundColor: '#EAF1FF' },
  filterText: { fontSize: 13, fontWeight: '700', color: '#304761' },
  filterTextOn: { color: '#1554C0' },
  filterCount: { fontSize: 13, fontWeight: '900', color: '#718096' },
  warning: { color: '#9A5A0A', backgroundColor: '#FFF7E8', borderRadius: 11, padding: 11, fontSize: 12, lineHeight: 18 },
  empty: { backgroundColor: '#fff', borderRadius: 15, padding: 18, gap: 5 },
  emptyTitle: { fontSize: 14, fontWeight: '900', color: '#142744' },
  parcel: { flexDirection: 'row', alignItems: 'center', gap: 11, backgroundColor: '#fff', borderWidth: 1, borderColor: '#E5EBF4', borderRadius: 14, padding: 12 },
  parcelMark: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#EAF2FF', alignItems: 'center', justifyContent: 'center' },
  parcelMarkText: { color: '#1554C0', fontSize: 23, fontWeight: '900' },
  receive: { backgroundColor: '#1554C0', borderRadius: 10, paddingVertical: 9, paddingHorizontal: 11 },
  receiveText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  code: { fontSize: 14, fontWeight: '900', color: '#142744' },
  meta: { fontSize: 12, color: '#718096' },
});
