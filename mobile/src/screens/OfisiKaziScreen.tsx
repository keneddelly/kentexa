import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import Icon from '../components/Icon';
import { colors, type } from '../theme';
import { WEB_URL } from '../config';
import type { RootStackParams } from '../navigation/types';

const TOOLS: Array<[string, string, string | null, 'OfisiShehena' | 'OfisiTuma' | 'OfisiCodPickup' | null]> = [
  ['TUMA', 'Chagua vifurushi, ofisi ya kupokea na usafiri', null, 'OfisiTuma'],
  ['Shehena', 'Pokea shehena zinazoingia na rejesha namba za shehena ulizotuma', null, 'OfisiShehena'],
  ['COD — Makabidhiano', 'Thibitisha namba ya mpokeaji na fedha za oda za kulipa wakati wa kuchukua', null, 'OfisiCodPickup'],
  ['Mipangilio ya ofisi', 'Jina, mji na hali ya ofisi', null, null],
  ['Dashibodi ya ofisi', 'Bei na shughuli nyingine kwenye dashibodi ya wavuti', '/p/SuperAgentDashboard', null],
];

export default function OfisiKaziScreen({ navigation }: NativeStackScreenProps<RootStackParams>) {
  return (
    <ScrollView style={{ backgroundColor: '#fff' }}>
      <View style={s.head}>
        <Text style={type.title}>Kazi</Text>
        <Text style={type.meta}>Zana za ofisi yako</Text>
      </View>
      {TOOLS.map(([title, line, path, screen]) => (
        <Pressable key={title}
          onPress={() => {
            if (screen) navigation.navigate(screen);
            else if (path) navigation.navigate('Web', { url: WEB_URL + path, title });
            else navigation.navigate('OfisiSettings');
          }}
          style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.soft }]} accessibilityRole="button">
          <View style={{ flex: 1 }}>
            <Text style={type.name}>{title}</Text>
            <Text style={type.meta}>{line}</Text>
          </View>
          <Icon name="chevron" size={20} color={colors.muted} />
        </Pressable>
      ))}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  head: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line },
});
