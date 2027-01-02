import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Button } from '../components/Ui';
import { F, colors } from '../theme';
import type { RootStackParams } from '../navigation/types';

type P = NativeStackScreenProps<RootStackParams, 'Register'>;

/** Native account creation. Uses the same Kentexa register + OTP endpoints as the website. */
export default function RegisterScreen({ navigation }: P) {
  const { acceptVerifiedSession } = useAuth();
  const [name, setName] = useState('');
  const [method, setMethod] = useState<'phone' | 'email'>('phone');
  const [contact, setContact] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [step, setStep] = useState<'details' | 'verify'>('details');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const identifier = method === 'phone' ? contact.replace(/[\s-]/g, '') : contact.trim().toLowerCase();

  const submit = async () => {
    if (name.trim().length < 2) return setError('Andika jina lako kamili.');
    if (method === 'phone' && identifier.replace(/\D/g, '').length < 9) return setError('Andika namba sahihi ya simu.');
    if (method === 'email' && !/^\S+@\S+\\.\S+$/.test(identifier)) return setError('Andika barua pepe sahihi.');
    if (password.length < 6) return setError('Nenosiri liwe na angalau herufi 6.');
    setBusy(true); setError('');
    try {
      await api.post(method === 'phone' ? '/auth/register/phone' : '/auth/register/email',
        method === 'phone' ? { phone: identifier, password, name: name.trim() } : { email: identifier, password, name: name.trim() });
      setStep('verify');
    } catch (e: any) { setError(e?.message || 'Imeshindikana kuunda akaunti.'); }
    finally { setBusy(false); }
  };

  const verify = async () => {
    if (!/^\d{6}$/.test(otp)) return setError('Weka namba 6 za uthibitisho.');
    setBusy(true); setError('');
    try {
      const verified: any = await api.post('/auth/verify-otp', { identifier, otp });
      // OTP verification already creates the authenticated server session; use its token directly.
      await acceptVerifiedSession(verified?.accessToken || verified?.access_token);
      navigation.reset({ index: 0, routes: [{ name: 'Tabs' }] });
    } catch (e: any) { setError(e?.message || 'Namba ya uthibitisho si sahihi.'); }
    finally { setBusy(false); }
  };

  const resend = async () => {
    setBusy(true); setError('');
    try { await api.post('/auth/resend-otp', { identifier }); setError('Namba mpya imetumwa ikiwa huduma inapatikana.'); }
    catch (e: any) { setError(e?.message || 'Imeshindikana kutuma tena.'); }
    finally { setBusy(false); }
  };

  return (
    <KeyboardAvoidingView style={s.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={s.wrap} keyboardShouldPersistTaps="handled">
        <Text style={s.brand}>Kente<Text style={{color:colors.brand}}>Xa</Text></Text>
        <Text style={s.title}>{step === 'details' ? 'Fungua akaunti ya Kentexa' : 'Thibitisha akaunti yako'}</Text>
        <Text style={s.subtitle}>{step === 'details' ? 'Tumia akaunti hii kuendelea na ombi lako la kuwa ofisi.' : 'Tumeomba namba ya uthibitisho kwa ' + identifier}</Text>
        {step === 'details' ? <>
          <TextInput style={s.input} placeholder="Jina lako" placeholderTextColor={colors.muted} value={name} onChangeText={setName} autoComplete="name"/>
          <View style={s.switch}>
            <Pressable onPress={()=>{setMethod('phone');setContact('');setError('');}} style={[s.choice,method==='phone'&&s.selected]}><Text style={[s.choiceText,method==='phone'&&s.selectedText]}>Simu</Text></Pressable>
            <Pressable onPress={()=>{setMethod('email');setContact('');setError('');}} style={[s.choice,method==='email'&&s.selected]}><Text style={[s.choiceText,method==='email'&&s.selectedText]}>Barua pepe</Text></Pressable>
          </View>
          <TextInput style={s.input} placeholder={method==='phone'?'Namba ya simu':'Barua pepe'} placeholderTextColor={colors.muted}
            keyboardType={method==='phone'?'phone-pad':'email-address'} autoCapitalize="none" autoCorrect={false} value={contact} onChangeText={setContact}/>
          <TextInput style={s.input} placeholder="Nenosiri (angalau herufi 6)" placeholderTextColor={colors.muted} secureTextEntry value={password} onChangeText={setPassword}/>
          <Button title="Endelea" onPress={submit} busy={busy}/>
        </> : <>
          <TextInput style={s.input} placeholder="Namba 6 za uthibitisho" placeholderTextColor={colors.muted} keyboardType="number-pad" maxLength={6} value={otp} onChangeText={setOtp}/>
          <Button title="Thibitisha na fungua akaunti" onPress={verify} busy={busy}/>
          <Pressable onPress={resend} disabled={busy}><Text style={s.link}>Tuma namba tena</Text></Pressable>
          <Pressable onPress={()=>{setStep('details');setError('');}}><Text style={s.link}>Badili taarifa</Text></Pressable>
        </>}
        {!!error && <Text style={s.error} accessibilityRole="alert">{error}</Text>}
        <Pressable onPress={()=>navigation.navigate('Login')}><Text style={s.link}>Tayari una akaunti? Ingia</Text></Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s=StyleSheet.create({
 root:{flex:1,backgroundColor:'#fff'},wrap:{padding:24,paddingTop:38,gap:14},
 brand:{fontSize:30,fontFamily:F.black,color:colors.ink},title:{fontSize:24,fontFamily:F.black,color:colors.ink},subtitle:{fontSize:15,lineHeight:21,color:colors.muted,fontFamily:F.regular,marginBottom:4},
 input:{height:54,borderWidth:1,borderColor:colors.border,borderRadius:12,paddingHorizontal:14,fontSize:16,fontFamily:F.regular,color:colors.ink},
 switch:{flexDirection:'row',gap:8},choice:{flex:1,padding:13,borderRadius:10,borderWidth:1,borderColor:colors.border,alignItems:'center'},selected:{backgroundColor:colors.brandSoft,borderColor:colors.brand},choiceText:{fontSize:15,color:colors.muted,fontFamily:F.bold},selectedText:{color:colors.brand},
 link:{color:colors.brand,fontFamily:F.bold,fontSize:15,paddingVertical:8},error:{color:colors.danger,fontFamily:F.regular,fontSize:14}
});
