import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParams } from '../navigation/types';

type P = NativeStackScreenProps<RootStackParams, 'OfisiCodPickup'>;

export default function OfisiCodPickupScreen(_: P) {
  return <ScrollView contentContainerStyle={s.body}>
    <View style={s.hero}>
      <Text style={s.eyebrow}>MALIPO NA MAKABIDHIANO</Text>
      <Text style={s.title}>COD</Text>
      <Text style={s.subtitle}>Malipo wakati wa kupokea kifurushi</Text>
    </View>
    <View style={s.card}>
      <View style={s.icon}><Text style={s.iconText}>◷</Text></View>
      <Text style={s.coming}>Inakuja hivi karibuni</Text>
      <Text style={s.description}>Kentexa inaandaa huduma ya COD ili ofisi iweze kuona kiasi kinachopaswa kulipwa na mnunuzi, kuthibitisha malipo na kukabidhi kifurushi kwa usalama.</Text>
      <View style={s.rule}/>
      <Text style={s.noteTitle}>Itakavyofanya kazi</Text>
      <Text style={s.note}>• Mtumaji ataonyesha kuwa mnunuzi atalipa wakati wa kupokea.</Text>
      <Text style={s.note}>• Ofisi itaona kiasi cha COD kinachodaiwa wakati wa kupokea kifurushi.</Text>
      <Text style={s.note}>• Ofisi itathibitisha malipo kabla ya kukabidhi kifurushi.</Text>
    </View>
    <Text style={s.footer}>Kwa sasa, endelea kutumia Pokea na Walk-in kwa mizigo ya kawaida. Usikusanye au kurekodi malipo ya COD kupitia ukurasa huu bado.</Text>
  </ScrollView>;
}

const s=StyleSheet.create({
  body:{flexGrow:1,padding:16,paddingBottom:32,gap:14,backgroundColor:'#F4F7FC'},
  hero:{backgroundColor:'#0D2D66',borderRadius:20,padding:20,gap:7,minHeight:155,justifyContent:'center'},
  eyebrow:{fontSize:11,fontWeight:'900',letterSpacing:1.2,color:'#B7D0FF'},
  title:{fontSize:32,fontWeight:'900',color:'#fff'},
  subtitle:{fontSize:15,lineHeight:22,color:'#DCE8FA'},
  card:{backgroundColor:'#fff',borderRadius:18,borderWidth:1,borderColor:'#E3EAF3',padding:18,gap:11},
  icon:{width:48,height:48,borderRadius:15,backgroundColor:'#EAF1FF',alignItems:'center',justifyContent:'center'},
  iconText:{fontSize:29,color:'#1554C0',fontWeight:'900'},
  coming:{fontSize:21,fontWeight:'900',color:'#1554C0'},
  description:{fontSize:14,lineHeight:22,color:'#52647D'},
  rule:{height:1,backgroundColor:'#E8EDF4',marginVertical:3},
  noteTitle:{fontSize:15,fontWeight:'900',color:'#142744'},
  note:{fontSize:13,lineHeight:20,color:'#52647D'},
  footer:{fontSize:12,lineHeight:19,color:'#7A5A1C',backgroundColor:'#FFF7E8',borderColor:'#F1D08A',borderWidth:1,borderRadius:12,padding:13},
});