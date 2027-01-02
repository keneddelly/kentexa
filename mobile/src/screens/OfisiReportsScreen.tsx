import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { api } from '../api/client';
import { ensureOfficeContext } from '../api/officeContext';
import { Button, Empty } from '../components/Ui';
import { type } from '../theme';

type Revenue = {
  today: number;
  thisWeek: number;
  thisMonth: number;
  total: number;
  paidOrdersCount: number;
  shippedCount: number;
  completedCount: number;
  monthly: Array<{ month: string; orders: number; revenue: number }>;
};

const money = (value: number) => 'TZS ' + Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });

export default function OfisiReportsScreen() {
  const [data, setData] = useState<Revenue | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const office = await ensureOfficeContext();
      if (office.status !== 'ok') {
        throw new Error(office.status === 'choose'
          ? 'Rudi Mwanzo uchague ofisi unayotumia.'
          : 'Ofisi yako haijawashwa bado.');
      }
      const result = await api.get<Revenue>('/super-agents/revenue');
      setData(result);
    } catch (e: any) {
      setError(e?.message || 'Imeshindikana kupakia ripoti za ofisi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (!data && error) return <Empty title="Ripoti za ofisi" text={error} action={<Button title="Jaribu tena" onPress={load} />} />;
  if (!data) return <View style={s.wrap} />;

  const metrics: Array<[string, number]> = [
    ['Leo', data.today],
    ['Siku 7 zilizopita', data.thisWeek],
    ['Mwezi huu', data.thisMonth],
    ['Jumla ya mapato', data.total],
  ];

  return (
    <ScrollView contentContainerStyle={s.body}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor="#1554C0" />}>
      <View style={s.hero}>
        <Text style={s.eyebrow}>TAKWIMU ZA BIASHARA</Text>
        <Text style={s.heroTitle}>Ripoti za ofisi</Text>
        <Text style={s.heroLine}>Muhtasari wa mapato na mwenendo wa shehena.</Text>
      </View>
      <Text style={s.section}>Mapato</Text>
      <View style={s.grid}>
        {metrics.map(([label, value]) => (
          <View key={label} style={s.card}>
            <Text style={s.label}>{label}</Text>
            <Text style={s.value}>{money(value)}</Text>
          </View>
        ))}
      </View>
      <Text style={s.section}>Utekelezaji wa shehena</Text>
      <View style={s.card}>
        <Metric label="Vifurushi vyenye mapato" value={data.paidOrdersCount} />
        <Metric label="Zilizosafirishwa" value={data.shippedCount} />
        <Metric label="Zilizokamilika" value={data.completedCount} />
      </View>
      <Text style={s.section}>Mwenendo wa miezi 12</Text>
      {data.monthly.length === 0 && <Text style={type.meta}>Bado hakuna historia ya mapato.</Text>}
      {data.monthly.map(item => (
        <View key={item.month} style={s.history}>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={s.historyTitle}>{item.month}</Text>
            <Text style={s.label}>{item.orders} vifurushi</Text>
          </View>
          <Text style={s.historyAmount}>{money(item.revenue)}</Text>
        </View>
      ))}
      <Text style={s.footer}>Takwimu zinatokana na kumbukumbu za vifurushi vya ofisi. Zisichukuliwe kama salio la fedha taslimu; angalia Mapato kwa ulinganisho wa COD.</Text>
    </ScrollView>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return <View style={s.metric}><Text style={s.label}>{label}</Text><Text style={s.value}>{value.toLocaleString('en-US')}</Text></View>;
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: '#F4F7FC' },
  body: { padding: 16, paddingBottom: 32, gap: 12, backgroundColor: '#F4F7FC' },
  hero: { backgroundColor: '#092B68', borderRadius: 21, padding: 20, gap: 6, minHeight: 132, justifyContent: 'center' },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: '#9CC5FF' },
  heroTitle: { fontSize: 28, fontWeight: '900', color: '#fff' },
  heroLine: { fontSize: 13, lineHeight: 19, color: '#D8E6FF' },
  section: { fontSize: 20, fontWeight: '900', color: '#142744', marginTop: 5 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: { flex: 1, minWidth: '46%', backgroundColor: '#fff', borderWidth: 1, borderColor: '#E5EBF4', borderRadius: 16, padding: 14, gap: 8 },
  label: { fontSize: 12, color: '#718096' },
  value: { fontSize: 20, fontWeight: '900', color: '#1554C0' },
  metric: { paddingVertical: 7, gap: 2 },
  history: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#E5EBF4', borderRadius: 14, padding: 13, flexDirection: 'row', alignItems: 'center', gap: 8 },
  historyTitle: { fontSize: 14, fontWeight: '900', color: '#142744' },
  historyAmount: { fontSize: 15, fontWeight: '900', color: '#1554C0' },
  footer: { fontSize: 12, lineHeight: 18, color: '#718096', padding: 12 },
});
