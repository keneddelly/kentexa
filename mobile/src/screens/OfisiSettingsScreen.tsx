import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api } from '../api/client';
import { ensureOfficeContext } from '../api/officeContext';
import { Button, Empty } from '../components/Ui';
import { F, colors, type } from '../theme';
import { WEB_URL } from '../config';
import { useAuth } from '../auth/AuthContext';
import type { RootStackParams } from '../navigation/types';

type P = NativeStackScreenProps<RootStackParams, 'OfisiSettings'>;


interface Profile {
  businessName?: string | null;
  city?: string | null;
  agentCode?: string | null;
  status?: string | null;
  hubLocationComplete?: boolean;
  hubLocationPrompt?: { message?: string } | null;
}

const STATUS_SW: Record<string, string> = {
  active: 'Imewashwa',
  pending: 'Inasubiri kukubaliwa',
  suspended: 'Imesimamishwa',
  rejected: 'Imekataliwa',
};

/**
 * Mipangilio ya ofisi, read-only in the Ofisi app (MVP). Shows the office's details from the server
 * (GET /super-agents/my-profile). Changing them stays on the web until the native forms are built.
 */
export default function OfisiSettingsScreen({ navigation }: P) {
  const { user, signOut } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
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
      setProfile(await api.get<Profile>('/super-agents/my-profile'));
    } catch (e: any) {
      setError(e?.message || 'Imeshindikana kupakia. Jaribu tena.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) load();
    else setProfile(null);
  }, [user, load]);

  const confirmSignOut = () => Alert.alert('Toka kwenye akaunti?', 'Utaondolewa kwenye akaunti hii ya Kentexa.', [
    { text: 'Ghairi', style: 'cancel' },
    { text: 'Toka', style: 'destructive', onPress: () => { signOut().catch(() => Alert.alert('Imeshindikana', 'Jaribu tena kutoka kwenye akaunti.')); } },
  ]);

  if (!user) return <Empty title="Mipangilio ya ofisi" text="Umetoka kwenye akaunti. Ingia tena ili kuona taarifa za ofisi." action={<Button title="Ingia tena" onPress={() => navigation.navigate('Login')} />} />;
  if (!profile && error) return <ScrollView contentContainerStyle={s.body}><Empty title="Mipangilio ya ofisi" text={error} action={<Pressable accessibilityRole="button" onPress={load} style={s.retry}><Text style={s.retryText}>Jaribu tena</Text></Pressable>} /><LogoutButton onPress={confirmSignOut} /></ScrollView>;
  if (!profile) return <View style={s.wrap}><Text style={type.meta}>Inapakia taarifa za ofisi…</Text><LogoutButton onPress={confirmSignOut} /></View>;

  return (
    <ScrollView contentContainerStyle={s.body} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor="#1554C0" />}>
      <View style={s.hero}><Text style={s.eyebrow}>OFISI YAKO YA KENTEXA</Text><Text style={s.heroTitle}>Taarifa za ofisi</Text><Text style={s.heroLine}>Muhtasari wa utambulisho na hali ya ofisi yako.</Text></View>
      <Field label="Jina la ofisi" value={profile.businessName || '—'} />
      <Field label="Mji" value={profile.city || '—'} />
      <Field label="Namba ya ofisi" value={profile.agentCode || '—'} />
      <Field label="Hali" value={(profile.status && STATUS_SW[profile.status]) || profile.status || '—'} />

      {profile.hubLocationComplete === false && (
        <View style={s.notice}>
          <Text style={type.name}>Eneo halisi halijawekwa</Text>
          <Text style={type.meta}>{profile.hubLocationPrompt?.message || 'Weka eneo halisi la ofisi kwenye KenteXa kwa kompyuta.'}</Text>
        </View>
      )}

      <Text style={s.sectionTitle}>HUDUMA NA USIMAMIZI</Text>
      <SettingAction title="Maombi ya bei" description="Pitia maombi ya bei ya mizigo mikubwa na makontena." onPress={() => navigation.navigate('Web', { url: `${WEB_URL}/p/SuperAgentDashboard`, title: 'Maombi ya bei' })} />
      <SettingAction title="Kodi gari zima" description="Omba au fuatilia bei ya kukodi gari zima kwa msafirishaji." onPress={() => navigation.navigate('Web', { url: 'https://kentexa.com/p/SuperAgentDashboard', title: 'Kodi gari zima' })} />
      <SettingAction title="Washirika" description="Simamia ofisi na wasafirishaji unaoshirikiana nao; alika washirika wapya." onPress={() => navigation.navigate('Web', { url: 'https://kentexa.com/p/SuperAgentDashboard', title: 'Washirika' })} />
      <Text style={[type.small, s.foot]}>Kubadilisha taarifa za ofisi na kusimamia huduma hizi, tumia dashibodi rasmi ya Kentexa pale ambapo fomu ya simu bado haijajengwa.</Text>
      <LogoutButton onPress={confirmSignOut} />
    </ScrollView>
  );
}

function SettingAction({title,description,onPress}:{title:string;description:string;onPress:()=>void}) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({pressed})=>[s.action,pressed&&{opacity:0.75}]}>
    <View style={{flex:1,gap:4}}><Text style={s.actionTitle}>{title}</Text><Text style={s.actionDescription}>{description}</Text></View>
    <Text style={s.actionArrow}>›</Text>
  </Pressable>;
}

function LogoutButton({ onPress }: { onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel="Toka kwenye akaunti" onPress={onPress} style={s.logout}><Text style={s.logoutText}>Toka kwenye akaunti</Text></Pressable>;
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.field}>
      <Text style={type.small}>{label}</Text>
      <Text style={s.value}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  wrap:{flex:1,backgroundColor:'#F4F7FC'},
  body:{padding:16,paddingBottom:30,gap:10,backgroundColor:'#F4F7FC'},
  hero:{backgroundColor:'#092B68',borderRadius:21,padding:20,gap:6,minHeight:130,justifyContent:'center',marginBottom:4},
  eyebrow:{fontSize:10,fontWeight:'800',letterSpacing:1.2,color:'#9CC5FF'},
  heroTitle:{fontSize:23,fontWeight:'900',color:'#fff'},heroLine:{fontSize:13,lineHeight:19,color:'#D8E6FF'},
  field:{padding:15,borderWidth:1,borderColor:'#E5EBF4',borderRadius:14,backgroundColor:'#fff',gap:5},
  value:{fontFamily:F.bold,fontSize:16,color:'#142744'},
  notice:{marginTop:6,borderRadius:14,backgroundColor:'#FFF7E8',borderWidth:1,borderColor:'#F1C46B',padding:14,gap:5},
  sectionTitle:{fontSize:11,fontWeight:'900',letterSpacing:1,color:'#60738D',marginTop:14,marginBottom:2},
  action:{minHeight:76,flexDirection:'row',alignItems:'center',gap:12,padding:15,borderWidth:1,borderColor:'#E5EBF4',borderRadius:15,backgroundColor:'#fff'},
  actionTitle:{fontSize:16,fontWeight:'900',color:'#142744'},actionDescription:{fontSize:13,lineHeight:18,color:'#718096'},actionArrow:{fontSize:26,color:'#1554C0'},
  foot:{marginTop:8,padding:12,backgroundColor:'#EAF2FF',borderRadius:12,lineHeight:19},
  logout:{marginTop:12,minHeight:52,borderRadius:15,borderWidth:1,borderColor:'#F0B8B8',backgroundColor:'#FFF4F4',alignItems:'center',justifyContent:'center',padding:14},
  logoutText:{fontSize:15,fontWeight:'900',color:'#B42318'},
  retry:{marginTop:8,backgroundColor:'#1554C0',borderRadius:12,paddingHorizontal:18,paddingVertical:12},retryText:{color:'#fff',fontWeight:'800'},
});
