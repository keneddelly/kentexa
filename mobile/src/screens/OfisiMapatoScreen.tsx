import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { api } from '../api/client';
import { ensureOfficeContext } from '../api/officeContext';
import { Empty } from '../components/Ui';
import { type } from '../theme';

type Balance = {
  currency: string;
  collectionCount: number;
  totalCollected: number;
  totalRemitted: number;
  cashHeld: number;
  outstandingLiability: number;
};
type Remittance = {
  id: number;
  currency: string;
  amount: number;
  evidenceRef?: string | null;
  createdAt: string;
  collectionCount: number;
};
type Reconciliation = {
  office: { businessName?: string; city?: string; codCashHeld?: number | string };
  balances: Balance[];
  remittanceHistory: Remittance[];
  historyLimit: number;
};

const money = (amount: number, currency: string) =>
  Number(amount || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ' + currency;

export default function OfisiMapatoScreen() {
  const [data, setData] = useState<Reconciliation | null>(null);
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
      const result = await api.get<Reconciliation>('/super-agents/cash-reconciliation');
      setData(result);
    } catch (e: any) {
      setError(e?.message || 'Imeshindikana kupakia taarifa za mapato.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (!data && error) return <Empty title="Mapato ya ofisi" text={error} />;
  if (!data) return <View style={s.wrap} />;

  return (
    <ScrollView contentContainerStyle={s.body}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor="#1554C0" />}>
      <View style={s.hero}>
        <Text style={s.eyebrow}>FEDHA ZA OFISI</Text>
        <Text style={s.heroTitle}>Mapato na COD</Text>
        <Text style={s.heroLine}>{data.office?.businessName || 'Ofisi yako'}{data.office?.city ? ' · ' + data.office.city : ''}</Text>
      </View>
      <View style={s.notice}>
        <Text style={s.noticeTitle}>Muhtasari wa fedha</Text>
        <Text style={s.noticeLine}>Taarifa hizi zinahusu makusanyo yaliyoingia kwenye daftari jipya la fedha na makabidhiano yake. Salio la COD la mfumo wa zamani (codCashHeld) halijajumuishwa hapa. Hakuna fedha inayohamishwa hapa.</Text>
      </View>
      <View style={s.legacyCashCard}>
        <Text style={s.legacyCashLabel}>COD iliyopo mikononi mwa ofisi · mfumo wa awali</Text>
        <Text style={s.legacyCashAmount}>TZS {Number(data.office?.codCashHeld || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}</Text>
        <Text style={s.legacyCashNote}>Hii ni salio la COD linalotunzwa kwenye codCashHeld, likiwemo makabidhiano ya COD ya ofisini. Linaonyeshwa tofauti na daftari jipya hapa chini; usilijumlishe mara ya pili.</Text>
      </View>
      <Text style={s.sectionTitle}>Salio kwa sarafu · daftari jipya</Text>
      {data.balances.length === 0 && <Text style={type.meta}>Hakuna makusanyo yaliyorekodiwa bado.</Text>}
      {data.balances.map(row => (
        <View key={row.currency} style={s.card}>
          <Text style={s.currency}>{row.currency} · {row.collectionCount} makusanyo</Text>
          <Metric label="Jumla iliyokusanywa" value={money(row.totalCollected, row.currency)} />
          <Metric label="Iliyokabidhiwa" value={money(row.totalRemitted, row.currency)} />
          <View style={s.balance}>
            <Text style={s.balanceLabel}>Bado haijakabidhiwa (kumbukumbu hizi)</Text>
            <Text style={s.balanceValue}>{money(row.cashHeld, row.currency)}</Text>
          </View>
        </View>
      ))}
      <Text style={s.sectionTitle}>Historia ya makabidhiano</Text>
      {data.remittanceHistory.length === 0 && <Text style={type.meta}>Hakuna makabidhiano yaliyorekodiwa.</Text>}
      {data.remittanceHistory.map(item => (
        <View key={item.id} style={s.history}>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={s.historyTitle}>Makabidhiano #{item.id}</Text>
            <Text style={s.historyMeta}>{new Date(item.createdAt).toLocaleString()}</Text>
            <Text style={s.historyMeta}>Makusanyo {item.collectionCount}{item.evidenceRef ? ' · Ushahidi: ' + item.evidenceRef : ''}</Text>
          </View>
          <Text style={s.historyAmount}>{money(item.amount, item.currency)}</Text>
        </View>
      ))}
      <Text style={s.footer}>Mwonekano huu ni wa kusoma tu na unaonyesha daftari jipya la makusanyo pekee; usiutafsiri kama salio lote la COD la ofisi. Kurekodi makabidhiano mapya kutafunguliwa baada ya mtiririko wa uthibitisho wa fedha kukamilika.</Text>
    </ScrollView>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <View style={s.metric}><Text style={s.metricLabel}>{label}</Text><Text style={s.metricValue}>{value}</Text></View>;
}

const s = StyleSheet.create({
  wrap:{flex:1,backgroundColor:'#F4F7FC'},
  body:{padding:16,paddingBottom:32,gap:12,backgroundColor:'#F4F7FC'},
  hero:{backgroundColor:'#092B68',borderRadius:21,padding:20,gap:6,minHeight:132,justifyContent:'center'},
  eyebrow:{fontSize:10,fontWeight:'800',letterSpacing:1.2,color:'#9CC5FF'},
  heroTitle:{fontSize:28,fontWeight:'900',color:'#fff'},
  heroLine:{fontSize:13,color:'#D8E6FF'},
  notice:{backgroundColor:'#EAF2FF',borderRadius:14,padding:13,gap:5},
  noticeTitle:{fontSize:14,fontWeight:'900',color:'#17458C'},
  noticeLine:{fontSize:12,lineHeight:18,color:'#365477'},
  legacyCashCard:{backgroundColor:'#FFF7E8',borderWidth:1,borderColor:'#F1C46B',borderRadius:15,padding:14,gap:5},
  legacyCashLabel:{fontSize:12,fontWeight:'800',color:'#92400E'},
  legacyCashAmount:{fontSize:25,fontWeight:'900',color:'#78350F'},
  legacyCashNote:{fontSize:11,lineHeight:17,color:'#92400E'},
  sectionTitle:{fontSize:20,fontWeight:'900',color:'#142744',marginTop:5},
  card:{backgroundColor:'#fff',borderWidth:1,borderColor:'#E5EBF4',borderRadius:16,padding:15,gap:11},
  currency:{fontSize:15,fontWeight:'900',color:'#142744'},
  metric:{gap:3},
  metricLabel:{fontSize:12,color:'#718096'},
  metricValue:{fontSize:16,fontWeight:'800',color:'#142744'},
  balance:{backgroundColor:'#FFF7E8',borderRadius:12,padding:12,gap:3},
  balanceLabel:{fontSize:12,color:'#92400E'},
  balanceValue:{fontSize:21,fontWeight:'900',color:'#92400E'},
  history:{backgroundColor:'#fff',borderWidth:1,borderColor:'#E5EBF4',borderRadius:14,padding:13,flexDirection:'row',alignItems:'center',gap:8},
  historyTitle:{fontSize:14,fontWeight:'900',color:'#142744'},
  historyMeta:{fontSize:11,color:'#718096'},
  historyAmount:{fontSize:15,fontWeight:'900',color:'#1554C0'},
  footer:{fontSize:12,lineHeight:18,color:'#718096',padding:12},
});
