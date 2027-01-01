import React, { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api } from '../api/client';
import { ensureOfficeContext } from '../api/officeContext';
import { Button, Empty } from '../components/Ui';
import { useAuth } from '../auth/AuthContext';
import { WEB_URL } from '../config';
import { F, colors, type } from '../theme';
import type { RootStackParams } from '../navigation/types';

type P = NativeStackScreenProps<RootStackParams>;

/** Ofisi green (the KenteXa Ofisi app, owner 2026-11-03). */

interface Parcel {
  trackingNumber: string;
  customerNumber?: string;
  status: string;
  myRole?: 'origin' | 'destination' | 'both';
  nextAction?: 'confirm_agent_handover' | 'agent_on_the_way' | 'receive_order' | 'receive_from_sender';
  pickupTask?: { id: number; status: string; agentName?: string | null } | null;
  orderId?: number | null;
  sender?: { name?: string | null; phone?: string | null };
  destinationCity?: string | null;
  itemDescription?: string | null;
}

interface Dashboard {
  status?: string;
  activeRoleRequired?: boolean;
  agent?: { businessName?: string; businessLogoUrl?: string | null; city?: string; billing?: { billingBlocked?: boolean } };
  stats?: { pending: number; receivedAtHub: number; inTransit: number; arrivedAtHub: number; delivered: number };
  parcels?: Parcel[];
}

/**
 * Puts the phone on this account's office role, the same switch the website makes, so the office
 * data is read in the office's own context. 'none': no office on this account. 'pending': an office
 * exists but is not switchable yet (application not accepted).
 */


/** Plain Swahili for a parcel's state. Unknown states show as "Inaendelea". */
const STATUS_SW: Record<string, string> = {
  pending: 'Inasubiri',
  received_at_hub: 'Imepokelewa ofisini',
  verified: 'Imethibitishwa',
  ready_for_dispatch: 'Tayari kutumwa',
  dispatched: 'Njiani',
  in_transit: 'Njiani',
  arrived_at_hub: 'Imefika ofisini',
  delivered: 'Imewasilishwa',
  awaiting_hub: 'Inasubiri kukabidhiwa na wakala',
  collected_by_agent: 'Wakala yuko njiani',
  marketplace_order: 'Oda ya KenteXa',
};

/**
 * KenteXa Ofisi home. POKEA uses the backend's source-aware expected queue.
 * TUMA dispatch and marketplace order receipt with fee/payment details still use the web dashboard
 * until their full native workflows are implemented.
 */
/** POKEA: parcels on their way into this office. TUMA: parcels held here to send out. */
const isPokea = (p: Parcel) => (p.status === 'dispatched' || p.status === 'in_transit') && p.myRole === 'destination';
const isTuma = (p: Parcel) => ['pending', 'received_at_hub', 'verified', 'ready_for_dispatch'].includes(p.status) && p.myRole !== 'destination';

export default function OfisiScreen({ navigation }: P) {
  const { user } = useAuth();
  const { width: windowWidth } = useWindowDimensions();
  const compact = windowWidth < 360;
  const narrow = windowWidth < 340;
  const [data, setData] = useState<Dashboard | null>(null);
  const [expected, setExpected] = useState<Parcel[]>([]);
  const [expectedError, setExpectedError] = useState('');
  const [officeChoices, setOfficeChoices] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [summaryExpanded, setSummaryExpanded] = useState(false);

  const load = useCallback(async (selectedOfficeId?: number) => {
    setLoading(true);
    setError('');
    try {
      const office = await ensureOfficeContext(selectedOfficeId);
      if (office.status === 'none') { setData({ status: 'not_applied' }); setExpected([]); setOfficeChoices([]); return; }
      if (office.status === 'pending') { setData({ status: 'active_role_required', activeRoleRequired: true }); setExpected([]); setOfficeChoices([]); return; }
      if (office.status === 'choose') { setData(null); setExpected([]); setOfficeChoices(office.offices); return; }
      setOfficeChoices([]);
      // Load the office dashboard independently. A temporary failure in the source-aware
      // pickup queue must not blank the whole office workspace or hide origin-office parcels.
      const dashboard = await api.get<Dashboard>('/super-agents/dashboard');
      setData(dashboard);
      try {
        const hubExpected = await api.get<Parcel[]>('/pickup-tasks/hub/expected');
        setExpected(Array.isArray(hubExpected) ? hubExpected.map((item) => ({
          ...item,
          status: item.nextAction === 'confirm_agent_handover' ? 'awaiting_hub'
            : item.nextAction === 'agent_on_the_way' ? 'collected_by_agent'
            : item.nextAction === 'receive_order' ? 'marketplace_order'
            : 'pending',
          myRole: 'destination',
        })) : []);
        setExpectedError('');
      } catch (queueError: any) {
        setExpected([]);
        setExpectedError(queueError?.message || 'Orodha ya makabidhiano ya Pokea haijapatikana.');
      }
    } catch (e: any) {
      setError(e?.message || 'Imeshindikana kupakia. Jaribu tena.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (user) load(); }, [user, load]);

  const openWeb = (path: string, title: string) => navigation.navigate('Web', { url: `${WEB_URL}${path}`, title });

  if (!user) {
    return <Empty title="KenteXa Ofisi" text="Ingia kuona ofisi yako." action={<Button title="Ingia" onPress={() => navigation.navigate('Login')} />} />;
  }

  const header = (
    <View style={s.topbar}>
      {data?.agent?.businessLogoUrl ? <Image source={{uri:data.agent.businessLogoUrl}} style={s.officeLogo} resizeMode="contain"/> : <View style={s.brandMark}><Text style={s.brandMarkText}>{(data?.agent?.businessName || 'O').trim().charAt(0).toUpperCase()}</Text></View>}
      <View style={s.brandCopy}>
        <Text style={s.officeBrand} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.72}>{data?.agent?.businessName?.trim() || 'Ofisi yako'}</Text>
        <Text style={s.platformLabel}>Kentexa Ofisi{data?.agent?.city ? ' · '+data.agent.city : ''}</Text>
      </View>
    </View>
  );

  if (officeChoices.length > 1) {
    return (
      <ScrollView contentContainerStyle={s.body}>
        {header}
        <Text style={type.name}>Chagua ofisi unayotumia</Text>
        <Text style={type.meta}>Akaunti yako ina ofisi zaidi ya moja. Chagua ofisi sahihi kabla ya kuona mizigo au kuthibitisha makabidhiano.</Text>
        {officeChoices.map((office) => (
          <Pressable key={office.accountRoleId} onPress={() => load(Number(office.accountRoleId))}
            style={s.officeChoice} accessibilityRole="button">
            <Text style={type.name}>{office.profileName || office.businessName || office.label || 'Ofisi ya KenteXa'}</Text>
            {!!office.city && <Text style={type.meta}>{office.city}</Text>}
          </Pressable>
        ))}
      </ScrollView>
    );
  }

  if (!data && error) {
    return (
      <ScrollView contentContainerStyle={s.body} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
        {header}
        <Text style={[type.meta, s.err]}>{error}</Text>
        <Button title="Jaribu tena" onPress={load} />
      </ScrollView>
    );
  }
  if (!data) return <View style={s.wrap}>{header}</View>;

  if (data.status === 'not_applied') {
    return (
      <View style={s.wrap}>
        {header}
        <Empty title="Huna ofisi bado" text="Omba kuwa ofisi kwenye KenteXa, kisha utaona mizigo yako hapa." action={<Button title="Omba ofisi" dark={false} onPress={() => openWeb('/p/BecomeSuperAgentInfo', 'Omba ofisi')} />} />
      </View>
    );
  }
  if (data.activeRoleRequired) {
    return (
      <View style={s.wrap}>
        {header}
        <Empty title="Ofisi haijawashwa" text="Ombi lako bado halijakubaliwa, au wasifu wa ofisi haujawashwa. Angalia kwenye KenteXa." action={<Button title="Fungua ofisi" dark={false} onPress={() => openWeb('/p/SuperAgentDashboard', 'Ofisi')} />} />
      </View>
    );
  }

  const parcels = data.parcels || [];
  const dashboardPokea = parcels.filter(isPokea);
  const pokeaByTracking = new Map<string, Parcel>();
  [...dashboardPokea, ...expected].forEach((parcel) => pokeaByTracking.set(parcel.trackingNumber, parcel));
  const pokea = Array.from(pokeaByTracking.values());
  const tuma = parcels.filter(isTuma);

  return (
    <ScrollView contentContainerStyle={s.body} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.brand} />}>
      <View style={[s.topbar, compact && s.topbarCompact]}>
        {data.agent?.businessLogoUrl
          ? <Image source={{ uri: data.agent.businessLogoUrl }} style={s.officeLogo} resizeMode="contain" />
          : <View style={s.brandMark}><Text style={s.brandMarkText}>{(data.agent?.businessName || 'O').trim().charAt(0).toUpperCase()}</Text></View>}
        <View style={s.brandCopy}>
          <Text style={[s.officeBrand, compact && s.officeBrandCompact]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.72}>{data.agent?.businessName?.trim() || 'Ofisi yako'}</Text>
          <Text style={s.platformLabel}>Kentexa Ofisi{data.agent?.city ? ' · '+data.agent.city : ''}</Text>
        </View>
        <View style={s.liveDot}><View style={s.dot}/><Text style={s.liveText}>Hai</Text></View>
      </View>

      {data.agent?.billing?.billingBlocked && (
        <Pressable onPress={() => openWeb('/p/SuperAgentDashboard', 'Ofisi')} style={s.banner} accessibilityRole="button">
          <Text style={[type.name,{color:colors.danger}]}>Malipo yanahitajika</Text>
          <Text style={type.meta}>Lipa ada ili kuendelea kupokea mizigo. Gusa kufungua.</Text>
        </Pressable>
      )}

      <View style={s.hero}>
        <View style={{flex:1,gap:6}}>
          <Text style={s.heroEyebrow}>SUPER AGENT WORKSPACE</Text>
          <Text style={s.heroTitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.68}>{data.agent?.businessName?.trim() || 'Ofisi yako'} 👋</Text>
          <Text style={s.heroLine}>Simamia shehena na shughuli zako zote sehemu moja.</Text>
        </View>
        <View style={s.heroGlyph}><Text style={s.heroGlyphText}>↗</Text></View>
      </View>

      <Pressable
        onPress={() => setSummaryExpanded(value => !value)}
        accessibilityRole="button"
        accessibilityState={{ expanded: summaryExpanded }}
        accessibilityLabel={summaryExpanded ? 'Funga muhtasari wa leo' : 'Fungua muhtasari wa leo'}
        style={s.summaryToggle}>
        <View style={{flex:1,gap:2}}>
          <Text style={s.sectionTitle}>Muhtasari wa leo</Text>
          <Text style={s.sectionHint}>{summaryExpanded ? 'Gusa kuficha takwimu' : 'Gusa kuona takwimu za shughuli za ofisi'}</Text>
        </View>
        <Text style={s.summaryChevron}>{summaryExpanded ? '⌃' : '⌄'}</Text>
      </Pressable>
      {summaryExpanded && <View style={[s.metrics, narrow && s.singleColumn]}>
        <Metric label="Zinazosubiri" value={String(pokea.length)} glyph="↓" tone="#EAF2FF" ink="#1D4ED8"/>
        <Metric label="Tayari kutuma" value={String(tuma.length)} glyph="↑" tone="#FFF3E8" ink="#C46B18"/>
        <Metric label="Shehena" value={String(data.stats?.inTransit ?? 0)} glyph="▱" tone="#F0EBFF" ink="#7044C5"/>
        <Metric label="Zimewasilishwa" value={String(data.stats?.delivered ?? 0)} glyph="✓" tone="#E8F7EF" ink="#16834A"/>
      </View>}

      <View style={s.sectionHead}>
        <Text style={s.sectionTitle}>Kazi za ofisi</Text>
        <Text style={s.sectionHint}>Chagua hatua</Text>
      </View>
      <View style={[s.actionGrid, narrow && s.singleColumn]}>
        <ActionTile title="Pokea" subtitle="Mizigo yote inayoingia" glyph="↓" tone="#16834A" onPress={() => navigation.navigate('OfisiPokea')}/>
        <ActionTile title="Tuma" subtitle="Mizigo yote inayotoka" glyph="↑" tone="#1D4ED8" onPress={() => navigation.navigate('OfisiTuma')}/>
        <ActionTile title="Shehena" subtitle="Safari za mizigo ya pamoja" glyph="▱" tone="#7044C5" onPress={() => navigation.navigate('OfisiShehena')}/>
      </View>
      <View style={s.actionGrid}>
        <ActionTile title="Mapato" subtitle="COD na fedha" glyph="T" tone="#D97706" onPress={() => navigation.navigate('OfisiMapato')}/>
      </View>
      <View style={s.actionGrid}>
        <ActionTile title="Menyu ya Ofisi" subtitle="Historia, bei, Van na washirika" glyph="☷" tone="#536B8B" onPress={() => navigation.navigate('OfisiMenu')}/>
      </View>

      <View style={s.sectionHead}>
        <Text style={s.sectionTitle}>Shughuli za hivi karibuni</Text>
        <Text style={s.sectionHint}>Muhtasari wa mizigo</Text>
      </View>
      {!!expectedError && <Text style={[type.meta,s.err]}>Orodha ya ziada ya makabidhiano: {expectedError}</Text>}
      {(data.parcels || []).slice(0,5).map((parcel) => (
        <View key={parcel.trackingNumber} style={s.parcelCard}>
          <View style={s.parcelGlyph}><Text style={s.parcelGlyphText}>▣</Text></View>
          <View style={{flex:1,gap:3}}>
            <Text style={s.parcelCode}>{parcel.customerNumber || parcel.trackingNumber}</Text>
            <Text style={s.parcelMeta}>{STATUS_SW[parcel.status] || 'Inaendelea'}{parcel.destinationCity ? ' · '+parcel.destinationCity : ''}</Text>
            {!!parcel.itemDescription && <Text style={type.small} numberOfLines={1}>{parcel.itemDescription}</Text>}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

function Metric({label,value,glyph,tone,ink}:{label:string;value:string;glyph:string;tone:string;ink:string}) {
  return <View style={s.metric}><View style={[s.metricIcon,{backgroundColor:tone}]}><Text style={{fontSize:19,fontWeight:'800',color:ink}}>{glyph}</Text></View><Text style={s.metricValue}>{value}</Text><Text style={s.metricLabel}>{label}</Text></View>;
}
function ActionTile({title,subtitle,glyph,tone,onPress}:{title:string;subtitle:string;glyph:string;tone:string;onPress:()=>void}) {
  return <Pressable onPress={onPress} accessibilityRole="button" style={({pressed})=>[s.actionTile,pressed&&{opacity:0.8}]}><View style={[s.actionGlyph,{backgroundColor:tone}]}><Text style={s.actionGlyphText}>{glyph}</Text></View><View style={{flex:1,gap:2}}><Text style={s.actionTitle}>{title}</Text><Text style={s.actionSubtitle}>{subtitle}</Text></View><Text style={s.actionChevron}>›</Text></Pressable>;
}

const s = StyleSheet.create({
  body:{paddingHorizontal:16,paddingTop:16,paddingBottom:104,gap:16,backgroundColor:'#F4F7FC'},
  singleColumn:{flexDirection:'column'},
  topbar:{flexDirection:'row',alignItems:'center',gap:10,paddingVertical:3,minWidth:0},
  topbarCompact:{gap:7},
  officeLogo:{width:48,height:48,borderRadius:14,backgroundColor:'#fff',borderWidth:1,borderColor:'#E7EDF5'},
  brandCopy:{flex:1,minWidth:0,gap:2},
  officeBrand:{fontFamily:F.black,fontSize:21,color:'#102344',letterSpacing:-0.4},
  officeBrandCompact:{fontSize:18},
  platformLabel:{fontSize:12,color:'#66758C',fontFamily:F.regular},
  brandMark:{width:42,height:42,borderRadius:14,backgroundColor:'#0D347B',alignItems:'center',justifyContent:'center'},
  brandMarkText:{fontSize:25,fontWeight:'900',color:'#fff'},

  topMeta:{fontSize:12,color:'#66758C',fontFamily:F.regular,marginTop:1},
  liveDot:{flexDirection:'row',alignItems:'center',gap:5,backgroundColor:'#E8F7EF',paddingHorizontal:10,paddingVertical:6,borderRadius:20},
  dot:{width:7,height:7,borderRadius:4,backgroundColor:'#16834A'},liveText:{fontSize:11,fontWeight:'700',color:'#16834A'},
  hero:{backgroundColor:'#092B68',borderRadius:22,padding:20,minHeight:150,flexDirection:'row',alignItems:'center',overflow:'hidden'},
  heroEyebrow:{fontSize:10,fontWeight:'800',letterSpacing:1.2,color:'#9CC5FF'},
  heroTitle:{fontFamily:F.black,fontSize:25,color:'#fff',letterSpacing:-0.5},
  heroLine:{fontSize:13,lineHeight:19,color:'#D8E6FF',maxWidth:230},
  heroGlyph:{width:62,height:62,borderRadius:20,backgroundColor:'#174B9D',alignItems:'center',justifyContent:'center'},
  heroGlyphText:{fontSize:34,color:'#fff',fontWeight:'700'},
  sectionHead:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginTop:2},
  summaryToggle:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',backgroundColor:'#EAF0F8',borderRadius:14,paddingHorizontal:14,paddingVertical:11,marginTop:1},
  summaryChevron:{fontSize:25,fontWeight:'800',color:'#1554C0',paddingHorizontal:5},
  sectionTitle:{fontFamily:F.black,fontSize:17,color:'#142744'},sectionHint:{fontSize:11,color:'#8492A6'},
  metrics:{flexDirection:'row',flexWrap:'wrap',gap:10},
  metric:{width:'48%',flexGrow:1,backgroundColor:'#fff',borderRadius:17,padding:13,borderWidth:1,borderColor:'#E7EDF5',gap:5},
  metricIcon:{width:34,height:34,borderRadius:11,alignItems:'center',justifyContent:'center'},
  metricValue:{fontSize:25,fontFamily:F.black,color:'#13294B'},metricLabel:{fontSize:12,color:'#718096'},
  actionGrid:{flexDirection:'row',flexWrap:'wrap',gap:10},
  actionTile:{width:'48%',flexGrow:1,backgroundColor:'#fff',borderRadius:16,padding:12,minHeight:78,flexDirection:'row',alignItems:'center',gap:9,borderWidth:1,borderColor:'#E7EDF5'},
  actionGlyph:{width:38,height:38,borderRadius:12,alignItems:'center',justifyContent:'center'},
  actionGlyphText:{fontSize:21,fontWeight:'800',color:'#fff'},
  actionTitle:{fontSize:14,fontFamily:F.bold,color:'#152944'},actionSubtitle:{fontSize:11,color:'#77869A'},
  actionChevron:{fontSize:23,color:'#A0ADBE'},
  parcelCard:{flexDirection:'row',alignItems:'center',gap:10,backgroundColor:'#fff',borderRadius:15,padding:12,borderWidth:1,borderColor:'#E7EDF5'},
  parcelGlyph:{width:40,height:40,borderRadius:12,backgroundColor:'#EAF2FF',alignItems:'center',justifyContent:'center'},
  parcelGlyphText:{fontSize:20,color:'#1D4ED8'},parcelCode:{fontSize:14,fontFamily:F.bold,color:'#142744'},parcelMeta:{fontSize:12,color:'#718096'},
  actionBtn:{backgroundColor:'#1554C0',borderRadius:10,paddingVertical:9,paddingHorizontal:12},actionText:{fontSize:12,fontWeight:'800',color:'#fff'},
  switchText:{fontSize:12,fontWeight:'700',color:'#1554C0'},
  empty:{alignItems:'center',padding:22,backgroundColor:'#fff',borderRadius:16,gap:5},emptyGlyph:{fontSize:26,color:'#9BAAC0'},emptyTitle:{fontSize:14,fontWeight:'800',color:'#233A59'},
  settingsLink:{backgroundColor:'#E8EEF8',borderRadius:14,padding:15,flexDirection:'row',justifyContent:'space-between'},settingsText:{fontSize:14,fontWeight:'700',color:'#24436D'},settingsArrow:{fontSize:18,color:'#24436D'},
  banner:{borderRadius:12,borderWidth:1,borderColor:colors.danger,padding:12,gap:2,backgroundColor:'#FFF4F4'},
  notice:{color:'#16834A'},officeChoice:{borderWidth:1,borderColor:colors.line,borderRadius:12,padding:16,gap:4},
  wrap:{flex:1,backgroundColor:'#F4F7FC',padding:16,gap:12},
  err:{color:colors.danger},
});
