import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { type } from '../theme';
import { WEB_URL } from '../config';
import type { RootStackParams } from '../navigation/types';

const TOOLS: Array<[string,string,string,string | null,'OfisiShehena' | 'OfisiTuma' | 'OfisiCodPickup' | 'OfisiMapato' | null]> = [
  ['TUMA','Tuma vifurushi kwa ofisi nyingine','↑','#1D4ED8', 'OfisiTuma'],
  ['Shehena','Pokea na simamia shehena','▱','#7044C5','OfisiShehena'],
  ['COD — Makabidhiano','Thibitisha mpokeaji na fedha','✓','#C2415B','OfisiCodPickup'],
  ['Mapato','Makusanyo na fedha zilizokabidhiwa','T','#D97706','OfisiMapato'],
  ['Mipangilio ya ofisi','Taarifa na hali ya ofisi','⚙','#536B8B',null],
  ['Dashibodi ya ofisi','Shughuli na huduma nyingine','▦','#0F766E',null],
];

export default function OfisiKaziScreen({ navigation }: NativeStackScreenProps<RootStackParams>) {
  return (
    <ScrollView style={{ backgroundColor: '#fff' }}>
      <View style={s.head}>
        <Text style={type.title}>Kazi</Text>
        <Text style={type.meta}>Zana za ofisi yako</Text>
      </View>
      <View style={s.grid}>
        {TOOLS.map(([title,line,glyph,tone,screen]) => (
          <Pressable key={title}
            onPress={() => {
              if (screen) navigation.navigate(screen);
              else if (title === 'Mipangilio ya ofisi') navigation.navigate('OfisiSettings');
              else navigation.navigate('Web', { url: WEB_URL + '/p/SuperAgentDashboard', title });
            }}
            style={({pressed})=>[s.card,pressed&&{opacity:0.82}]} accessibilityRole="button">
            <View style={[s.glyph,{backgroundColor:tone ?? '#536B8B'}]}><Text style={s.glyphText}>{glyph}</Text></View>
            <View style={{flex:1,gap:4}}>
              <Text style={s.cardTitle}>{title}</Text>
              <Text style={s.cardLine}>{line}</Text>
            </View>
            <Text style={s.chevron}>›</Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  head:{paddingHorizontal:18,paddingTop:20,paddingBottom:16,gap:5},
  grid:{paddingHorizontal:16,paddingBottom:24,gap:11},
  card:{minHeight:82,flexDirection:'row',alignItems:'center',gap:12,padding:14,borderRadius:17,backgroundColor:'#fff',borderWidth:1,borderColor:'#E7EDF5'},
  glyph:{width:44,height:44,borderRadius:14,alignItems:'center',justifyContent:'center'},
  glyphText:{fontSize:22,fontWeight:'800',color:'#fff'},
  cardTitle:{fontSize:15,fontWeight:'800',color:'#142744'},
  cardLine:{fontSize:12,color:'#718096'},
  chevron:{fontSize:25,color:'#A0ADBE'},
});
