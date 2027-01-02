import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api/client';
import { ensureOfficeContext } from '../api/officeContext';
import { Button, Empty } from '../components/Ui';
import { useAuth } from '../auth/AuthContext';
import { colors, type } from '../theme';
import type { RootStackParams } from '../navigation/types';

type P = NativeStackScreenProps<RootStackParams, 'OfisiPokea'>;
type Parcel = {
  trackingNumber: string;
  waybill?: string | null;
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

const labelFor = (p: Parcel) => p.waybill || p.customerNumber || p.trackingNumber;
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
  useFocusEffect(useCallback(() => { if (user) load(); return undefined; }, [user, load]));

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
  const normalizeRef = (value: string) => String(value || '').toUpperCase().replace(/[\s-]/g, '');
  const lookupParcel = async () => {
    const typed = parcelNumber.trim();
    if (!typed) return;
    setLookupBusy(true); setFound(null); setLookupMessage('');
    try {
      const row = parcels.find(p =>
        normalizeRef(p.waybill || '') === normalizeRef(typed) ||
        normalizeRef(p.trackingNumber) === normalizeRef(typed) ||
        normalizeRef(p.customerNumber || '') === normalizeRef(typed)
      );
      if (row) {
        if (row.nextAction === 'receive_order' && row.orderId) {
          // Queue rows are deliberately compact. Load the authoritative order
          // preview before confirmation so COD, recipient, payment and seller
          // details are never guessed from the parcel list.
          const order = await api.get<any>(`/orders/${encodeURIComponent(String(row.orderId))}/agent-lookup`);
          if (!order?.orderId) throw new Error('Taarifa kamili za oda hazijapatikana. Jaribu tena.');
          setFound({ kind: 'order', order });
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
            if (!parcel.orderId) throw new Error('Namba ya oda haipo kwenye taarifa za mzigo. Tafuta kwa namba ya oda.');
            await api.patch(`/orders/${parcel.orderId}/super-agent-receive`, { originCity: data?.agent?.city, destinationCity: parcel.destinationCity });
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
      <View style={s.header}>
        <View style={{ flex: 1 }}>
          <Text style={s.eyebrow}>USIMAMIZI WA OFISI</Text>
          <Text style={s.heroTitle}>Pokea mizigo</Text>
          <Text style={s.headerSub}>{data?.agent?.businessName || data?.agent?.city || 'Ofisi yako'}</Text>
        </View>
        <Pressable onPress={() => navigation.navigate('OfisiWalkIn')} style={s.walkin}>
          <Text style={s.walkinPlus}>＋</Text>
          <Text style={s.walkinText}>Walk-in</Text>
        </Pressable>
      </View>
      <View style={s.primaryActions}>
        <Pressable accessibilityRole="button" onPress={() => navigation.navigate('OfisiWalkIn')} style={s.walkinPrimary}>
          <Text style={s.primaryPlus}>＋</Text>
          <View style={{flex:1}}>
            <Text style={s.primaryTitle}>Walk-in</Text>
            <Text style={s.primaryHint}>Sajili mzigo mpya wa mteja</Text>
          </View>
          <Text style={s.primaryArrow}>›</Text>
        </Pressable>
        <View style={s.receivePrimary}>
          <View style={s.receiveIcon}><Text style={s.receiveIconText}>↓</Text></View>
          <View style={{flex:1}}>
            <Text style={s.receiveTitle}>Pokea mzigo</Text>
            <Text style={s.receiveHint}>Tafuta waybill, tracking au namba ya oda hapa chini.</Text>
          </View>
        </View>
      </View>
      <View style={s.lookupCard}>
        <View style={s.lookupHeading}>
          <View style={s.lookupGlyph}><Text style={s.lookupGlyphText}>⌕</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={s.lookupTitle}>Pokea mzigo wa KenteXa</Text>
            <Text style={s.lookupHint}>Tafuta kwa waybill, tracking au namba ya oda</Text>
          </View>
        </View>
        <View style={s.lookupRow}>
          <TextInput
            value={parcelNumber}
            onChangeText={(value) => { setParcelNumber(value); setFound(null); setLookupMessage(''); }}
            placeholder="Ingiza namba ya mzigo au oda"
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
            <Text style={s.foundEyebrow}>ODA IMEPATIKANA</Text>
            <Text style={s.foundTitle}>Oda #{found.order.orderId} · {found.order.source || 'Kentexa'}</Text>
            <Text style={s.foundMeta}>{found.order.productName || 'Mzigo'} · {found.order.destinationCity || found.order.deliveryAddress || 'Mahali pa mpokeaji'}</Text>
            <Text style={s.foundMeta}>Muuzaji: {found.order.sellerName || '—'} {found.order.sellerPhone || ''}</Text>
            <Text style={s.foundMeta}>Mpokeaji: {found.order.recipientName || found.order.buyerName || '—'} · {found.order.buyerPhone || '—'}</Text>
            {!!found.order.isCod && <Text style={s.foundCod}>COD — salio TZS {Number(found.order.codRemainingBalance || 0).toLocaleString()} litakusanywa kwa mpokeaji. {found.order.codBalanceCollected ? 'Tayari imelipwa.' : ''}</Text>}
            {!!found.order.isOnlinePaid && <Text style={s.foundMeta}>Malipo ya oda: Yamelipwa kupitia KenteXa.</Text>}
            {!!found.order.directPayment && <Text style={s.foundMeta}>Malipo ya moja kwa moja kwa muuzaji — si fedha zinazoshikiliwa na KenteXa.</Text>}
            <Pressable disabled={!!busy} onPress={confirmFound} style={s.confirmFound}>
              <Text style={s.confirmFoundText}>{busy ? 'Inapokea…' : 'Thibitisha kupokea oda'}</Text>
            </Pressable>
          </View>
        )}
        {found?.kind === 'parcel' && (
          <View style={s.foundCard}>
            <Text style={s.foundEyebrow}>MZIGO UMEPATIKANA</Text>
            <Text style={s.foundTitle}>{labelFor(found.parcel)}</Text>
            <Text style={s.foundMeta}>Hali: {found.parcel.status || 'Inasubiri kupokelewa'}</Text>
            {!!found.parcel.itemDescription && <Text style={s.foundMeta}>Mzigo: {found.parcel.itemDescription}</Text>}
            {!!found.parcel.sender?.name && <Text style={s.foundMeta}>Mtumaji: {found.parcel.sender.name}</Text>}
            {!!found.parcel.destinationCity && <Text style={s.foundMeta}>Mkoa wa mpokeaji: {found.parcel.destinationCity}</Text>}
            <Pressable disabled={!!busy} onPress={confirmFound} style={s.confirmFound}>
              <Text style={s.confirmFoundText}>{busy ? 'Inapokea…' : 'Thibitisha kupokea mzigo'}</Text>
            </Pressable>
          </View>
        )}
      </View>
      <View style={s.filterHeader}>
        <Text style={s.section}>Foleni ya mapokezi</Text>
        <Text style={s.filterTotal}>{shown.length} mizigo</Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filters}>
        {FILTERS.map(item => (
          <Pressable key={item.key} onPress={() => setFilter(item.key)} style={[s.filter, filter === item.key && s.filterOn]}>
            <Text style={[s.filterText, filter === item.key && s.filterTextOn]}>{item.label}</Text>
            <Text style={[s.filterCount, filter === item.key && s.filterTextOn]}>{counts[item.key]}</Text>
          </Pressable>
        ))}
      </ScrollView>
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
          {parcel.nextAction !== 'agent_on_the_way' && (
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
  body: { padding: 16, paddingBottom: 36, gap: 14, backgroundColor: '#F3F6FB' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 3, paddingBottom: 2 },
  eyebrow: { fontSize: 10, fontWeight: '900', letterSpacing: 1.25, color: '#64748B' },
  heroTitle: { fontSize: 27, fontWeight: '900', color: '#102544', marginTop: 2 },
  headerSub: { fontSize: 12, color: '#718096', marginTop: 2 },
  walkin: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 13, borderRadius: 13, backgroundColor: '#E8F0FF', borderWidth: 1, borderColor: '#C7D8FA' },
  walkinPlus: { fontSize: 20, fontWeight: '700', color: '#1554C0' },
  walkinText: { fontSize: 13, fontWeight: '900', color: '#1554C0' },
  primaryActions: { gap: 10 },
  walkinPrimary: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 15, borderRadius: 17, backgroundColor: '#1554C0', borderWidth: 1, borderColor: '#1554C0' },
  primaryPlus: { fontSize: 30, lineHeight: 34, fontWeight: '700', color: '#FFFFFF' },
  primaryTitle: { fontSize: 18, fontWeight: '900', color: '#FFFFFF' },
  primaryHint: { fontSize: 12, color: '#DCE9FF', marginTop: 2 },
  primaryArrow: { fontSize: 28, color: '#FFFFFF' },
  receivePrimary: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 13, padding: 15, borderRadius: 17, backgroundColor: '#E8F0FF', borderWidth: 1.5, borderColor: '#9DBBF0' },
  receiveIcon: { width: 46, height: 46, borderRadius: 14, backgroundColor: '#1554C0', alignItems: 'center', justifyContent: 'center' },
  receiveIconText: { fontSize: 28, fontWeight: '900', color: '#FFFFFF' },
  receiveTitle: { fontSize: 16, fontWeight: '900', color: '#1554C0' },
  receiveHint: { fontSize: 11, lineHeight: 16, color: '#526985', marginTop: 3 },
  lookupCard: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 15, borderWidth: 1.5, borderColor: '#B9CDED', gap: 11, shadowColor: '#16345B', shadowOpacity: 0.05, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  lookupHeading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  lookupGlyph: { width: 42, height: 42, borderRadius: 13, backgroundColor: '#1554C0', alignItems: 'center', justifyContent: 'center' },
  lookupGlyphText: { fontSize: 27, color: '#FFFFFF', lineHeight: 30 },
  lookupTitle: { fontSize: 18, fontWeight: '900', color: '#1554C0' },
  lookupHint: { fontSize: 12, lineHeight: 17, color: '#718096', marginTop: 3 },
  lookupRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  lookupInput: { flex: 1, minWidth: 0, minHeight: 56, borderWidth: 1.5, borderColor: '#C8D5E6', borderRadius: 13, paddingHorizontal: 14, fontSize: 16, color: '#142744', backgroundColor: '#FAFCFF' },
  lookupButton: { minHeight: 56, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 13, backgroundColor: '#1554C0' },
  lookupButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '900' },
  foundCard: { backgroundColor: '#F1F6FF', borderRadius: 13, borderWidth: 1, borderColor: '#C9D9F8', padding: 13, gap: 6 },
  foundEyebrow: { fontSize: 9, letterSpacing: 1, color: '#3566B2', fontWeight: '900' },
  foundTitle: { fontSize: 16, fontWeight: '900', color: '#12366E' },
  foundMeta: { fontSize: 12, lineHeight: 18, color: '#334155' },
  foundCod: { fontSize: 12, fontWeight: '800', color: '#1D4ED8' },
  confirmFound: { marginTop: 6, backgroundColor: '#16834A', borderRadius: 11, minHeight: 46, padding: 12, alignItems: 'center', justifyContent: 'center' },
  confirmFoundText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  filterHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 },
  section: { fontSize: 18, fontWeight: '900', color: '#142744' },
  filterTotal: { fontSize: 11, fontWeight: '700', color: '#718096' },
  filters: { gap: 8, paddingRight: 4 },
  filter: { minHeight: 39, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E1E8F1', borderRadius: 22, paddingHorizontal: 12 },
  filterOn: { borderColor: '#1554C0', backgroundColor: '#EAF1FF' },
  filterText: { fontSize: 12, fontWeight: '800', color: '#40536D' },
  filterTextOn: { color: '#1554C0' },
  filterCount: { fontSize: 11, fontWeight: '900', color: '#8290A3' },
  warning: { color: '#94520B', backgroundColor: '#FFF7E8', borderRadius: 11, padding: 11, fontSize: 12, lineHeight: 18 },
  empty: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: '#E5EBF4', padding: 20, gap: 5, alignItems: 'center' },
  emptyTitle: { fontSize: 14, fontWeight: '900', color: '#142744' },
  parcel: { flexDirection: 'row', alignItems: 'center', gap: 11, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E5EBF4', borderRadius: 15, padding: 13, shadowColor: '#16345B', shadowOpacity: 0.035, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
  parcelMark: { width: 40, height: 40, borderRadius: 13, backgroundColor: '#EAF2FF', alignItems: 'center', justifyContent: 'center' },
  parcelMarkText: { color: '#1554C0', fontSize: 23, fontWeight: '900' },
  receive: { backgroundColor: '#1554C0', borderRadius: 10, minHeight: 40, justifyContent: 'center', paddingVertical: 9, paddingHorizontal: 12 },
  receiveText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  code: { fontSize: 14, fontWeight: '900', color: '#142744' },
  meta: { fontSize: 12, lineHeight: 17, color: '#718096' },
});
