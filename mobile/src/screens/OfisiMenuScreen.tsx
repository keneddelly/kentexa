import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { F } from '../theme';
import type { RootStackParams } from '../navigation/types';

type P = NativeStackScreenProps<RootStackParams>;
type Item = { title: string; hint: string; glyph: string; tone: string; action: () => void };

export default function OfisiMenuScreen({ navigation }: P) {
  const items: Item[] = [
    { title: 'Historia', hint: 'Mizigo yote iliyopita ofisini', glyph: '↺', tone: '#1D4ED8', action: () => navigation.navigate('OfisiHistoria') },
    { title: 'Mapato', hint: 'Kiasi ulichopata, kwa siku na kwa mwezi', glyph: 'T', tone: '#D97706', action: () => navigation.navigate('OfisiMapato') },
    { title: 'Bei zangu', hint: 'Bei za safari, kuchukua na kupeleka', glyph: '价', tone: '#0F766E', action: () => navigation.navigate('OfisiBei') },
    { title: 'Van', hint: 'Dawati la Van kwa ofisi zinazohudumiwa Dar es Salaam', glyph: '▱', tone: '#7044C5', action: () => navigation.navigate('OfisiVan') },
  ];
  return (
    <ScrollView style={s.page} contentContainerStyle={s.body}>
      <View style={s.hero}>
        <Text style={s.eyebrow}>KENTEXA OFISI</Text>
        <Text style={s.title}>Menyu ya ofisi</Text>
        <Text style={s.subtitle}>Historia, mapato, bei na shughuli za usafirishaji za ofisi yako.</Text>
      </View>
      {items.map(item => (
        <Pressable key={item.title} onPress={item.action} accessibilityRole="button"
          style={({ pressed }) => [s.card, pressed && s.pressed]}>
          <View style={[s.glyph, { backgroundColor: item.tone }]}><Text style={s.glyphText}>{item.glyph}</Text></View>
          <View style={s.copy}>
            <Text style={s.cardTitle}>{item.title}</Text>
            <Text style={s.hint}>{item.hint}</Text>
          </View>
          <Text style={s.chevron}>›</Text>
        </Pressable>
      ))}
      <Text style={s.note}>Huduma za usimamizi wa ofisi, washirika na maombi ya bei zinapatikana kwenye Mipangilio.</Text>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F4F7FC' },
  body: { padding: 16, paddingBottom: 36, gap: 11 },
  hero: { backgroundColor: '#092B68', borderRadius: 20, padding: 20, gap: 6, marginBottom: 5 },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: '#9CC5FF' },
  title: { fontFamily: F.black, fontSize: 25, color: '#fff' },
  subtitle: { fontSize: 13, lineHeight: 19, color: '#D8E6FF' },
  card: { minHeight: 88, flexDirection: 'row', alignItems: 'center', gap: 13, padding: 15, borderRadius: 17, backgroundColor: '#fff', borderWidth: 1.5, borderColor: '#C8D7EC' },
  pressed: { opacity: 0.78 },
  glyph: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  glyphText: { fontSize: 22, fontWeight: '800', color: '#fff' },
  copy: { flex: 1, gap: 4 },
  cardTitle: { fontSize: 17, fontWeight: '900', color: '#1554C0' },
  hint: { fontSize: 11, lineHeight: 16, color: '#718096' },
  chevron: { fontSize: 25, color: '#A0ADBE' },
  note: { fontSize: 12, lineHeight: 18, color: '#718096', paddingHorizontal: 3, paddingTop: 5 },
});
