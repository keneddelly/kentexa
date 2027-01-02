import React, { useEffect, useRef, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api } from '../api/client';
import { ensureOfficeContext } from '../api/officeContext';
import { useAuth } from '../auth/AuthContext';
import { colors, F, type } from '../theme';
import type { RootStackParams } from '../navigation/types';

type P = NativeStackScreenProps<RootStackParams, 'OfisiWalkIn'>;
type Place = { placeRef: { providerKey: string; providerPlaceId: string }; displayLabel: string; regionName?: string; districtName?: string; wardName?: string };
type Hub = { id: number; businessName: string; city: string };
type Quote = { total: number; pickup?: any; transport?: any; delivery?: any; noSuggestion?: boolean; ruleSource?: string };
type Form = { senderName:string; senderPhone:string; recipientName:string; recipientPhone:string; destinationCity:string; deliveryAddress:string; description:string; weightKg:string; parcelSize:string; declaredValue:string; shippingFeeCollected:string; paymentMethod:string; notes:string; priceChangeReason:string };
const emptyForm = (): Form => ({ senderName:'',senderPhone:'',recipientName:'',recipientPhone:'',destinationCity:'',deliveryAddress:'',description:'',weightKg:'',parcelSize:'small',declaredValue:'',shippingFeeCollected:'',paymentMethod:'cash',notes:'',priceChangeReason:'' });
const money = (n:any) => 'TZS ' + Number(n || 0).toLocaleString('en-US');
const makeUuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r=Math.floor(Math.random()*16); return (c==='x'?r:(r&3|8)).toString(16); });
const norm = (v:string) => String(v||'').toLowerCase().replace(/[-_.,]/g,' ').replace(/mkoa wa|region|mkoa/g,' ').replace(/ +/g,' ').trim();
const regionRelation = (a:string,b:string):'same'|'other'|null => { const x=norm(a),y=norm(b); return !x||!y?null:x===y?'same':'other'; };
const quoteLine = (v:any) => !v || v.status==='not_included' ? 'Haihusiki' : v.status==='free' ? 'Bure' : money(v.amount);
const Field = ({label,children,hint}:{label:string;children:any;hint?:string}) => <View style={s.field}><Text style={s.label}>{label}</Text>{children}{!!hint&&<Text style={s.hint}>{hint}</Text>}</View>;
const Input = (p:any) => <TextInput placeholderTextColor="#91A0B4" {...p} style={[s.input,p.multiline&&s.multiline,p.style]}/>;

export default function OfisiWalkInScreen({navigation}:P) {
  const {user}=useAuth();
  const [form,setForm]=useState<Form>(emptyForm);
  useEffect(()=>{if(!user)return;setForm(p=>({...p,senderName:p.senderName||user.name||'',senderPhone:p.senderPhone||user.phone||''}));},[user]);
  const [placeText,setPlaceText]=useState('');
  const [places,setPlaces]=useState<Place[]>([]);
  const [placesLoading,setPlacesLoading]=useState(false);
  const [selectedPlace,setSelectedPlace]=useState<Place|null>(null);
  const [officeCity,setOfficeCity]=useState('');
  const [officeId,setOfficeId]=useState<number|null>(null);
  const [hubs,setHubs]=useState<Hub[]>([]);
  const [hubsLoading,setHubsLoading]=useState(false);
  const [destinationHubId,setDestinationHubId]=useState('');
  const [servicePath,setServicePath]=useState<'local_agent'|'van'|'intercity'>('local_agent');
  const [pathOverride,setPathOverride]=useState(false);
  const [regionMatch,setRegionMatch]=useState<'same'|'other'|null>(null);
  const [quote,setQuote]=useState<Quote|null>(null);
  const [quoteLoading,setQuoteLoading]=useState(false);
  const [quoteError,setQuoteError]=useState('');
  const [route,setRoute]=useState<any>(null);
  const [routeLoading,setRouteLoading]=useState(false);
  const [priceEstimate,setPriceEstimate]=useState<any>(null);
  const [marketRange,setMarketRange]=useState<any>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [result,setResult]=useState<any>(null);
  const [officeReady,setOfficeReady]=useState(false);
  const [officeError,setOfficeError]=useState('');
  const requestRef=useRef<{fingerprint:string;key:string}|null>(null);
  const quoteSequence=useRef(0);
  const quoteTotalRef=useRef<number|null>(null);
  const manualFeeRef=useRef(false);

  useEffect(()=>{(async()=>{
    try {
      const ctx=await ensureOfficeContext();
      if(ctx.status!=='ok'){setOfficeError(ctx.status==='choose'?'Chagua ofisi kwanza kwenye ukurasa wa Ofisi.':'Ofisi haiwezi kutumika kwa sasa.');return;}
      const profile:any=await api.get('/super-agents/my-profile');
      setOfficeCity(profile?.agent?.city||profile?.city||'');
      setOfficeId(Number(profile?.id||profile?.agent?.id)||null);
      setOfficeReady(true);
    } catch(e:any){setOfficeError(e?.message||'Imeshindikana kufungua ofisi.');}
  })();},[]);

  useEffect(()=>{
    const q=placeText.trim();
    if(q.length<2||selectedPlace){setPlaces([]);setPlacesLoading(false);return;}
    let live=true;
    const timer=setTimeout(async()=>{
      setPlacesLoading(true);
      try{const r:any=await api.get('/location-intelligence/places',{q,limit:8});if(live)setPlaces(Array.isArray(r?.candidates)?r.candidates:[]);}
      catch{if(live)setPlaces([]);}
      finally{if(live)setPlacesLoading(false);}
    },250);
    return()=>{live=false;clearTimeout(timer);};
  },[placeText,selectedPlace]);

  useEffect(()=>{
    if(!selectedPlace||!form.destinationCity){setHubsLoading(false);setRouteLoading(false);setRoute(null);setPriceEstimate(null);return;}
    let live=true;
    setHubsLoading(true);setHubs([]);setDestinationHubId('');
    api.get<Hub[]>('/super-agents/hubs/'+encodeURIComponent(form.destinationCity))
      .then(r=>{if(!live)return;const list=Array.isArray(r)?r:[];setHubs(list);if(list.length===1)setDestinationHubId(String(list[0].id));})
      .catch(()=>{if(live)setHubs([]);})
      .finally(()=>{if(live)setHubsLoading(false);});
    setRouteLoading(true);
    api.get('/super-agents/route/'+encodeURIComponent(officeCity)+'/'+encodeURIComponent(form.destinationCity))
      .then(r=>{if(live)setRoute(r);}).catch(()=>{if(live)setRoute(null);}).finally(()=>{if(live)setRouteLoading(false);});
    const params:any={from:officeCity,to:selectedPlace.regionName||form.destinationCity,weight:form.weightKg||1};
    if(selectedPlace.districtName)params.destDistrict=selectedPlace.districtName;
    api.get('/pricing/estimate',params).then(r=>{if(live)setPriceEstimate(r);}).catch(()=>{if(live)setPriceEstimate(null);});
    return()=>{live=false;};
  },[selectedPlace,form.destinationCity,officeCity,form.weightKg]);

  useEffect(()=>{
    if(servicePath==='local_agent'||!selectedPlace||!form.destinationCity){setMarketRange(null);return;}
    let live=true;
    const timer=setTimeout(()=>{
      api.get('/super-agents/me/route-range',{destinationCity:form.destinationCity,weightKg:form.weightKg?Number(form.weightKg):undefined})
        .then(r=>{if(live)setMarketRange(r);}).catch(()=>{if(live)setMarketRange(null);});
    },400);
    return()=>{live=false;clearTimeout(timer);};
  },[servicePath,selectedPlace,form.destinationCity,form.weightKg]);

  useEffect(()=>{
    const seq=++quoteSequence.current;
    const value=Number(form.declaredValue);
    if(!officeReady||!selectedPlace||!value||value<=0){setQuote(null);setQuoteError('');setQuoteLoading(false);return;}
    // Invalidate the previous quote immediately when any quote input changes.
    // Otherwise a quick submit during the debounce window could use a stale price.
    setQuote(null);setQuoteError('');setQuoteLoading(true);
    const timer=setTimeout(async()=>{
      try{
        const r:any=await api.post('/super-agents/me/price-quote',{declaredValue:value,weightKg:form.weightKg?Number(form.weightKg):undefined,destinationCity:form.destinationCity,servicePath,deliveryAddress:form.deliveryAddress});
        if(seq!==quoteSequence.current)return;
        setQuote(r);
        if(r&&!r.noSuggestion&&!manualFeeRef.current){
          const previous=quoteTotalRef.current;
          setForm(p=>({...p,shippingFeeCollected:(p.shippingFeeCollected===''||Number(p.shippingFeeCollected)===previous)?String(r.total):p.shippingFeeCollected}));
        }
        quoteTotalRef.current=r?.total==null?null:Number(r.total);
      }catch(e:any){if(seq===quoteSequence.current){setQuote(null);setQuoteError(e?.message||'Imeshindwa kupata bei ya ofisi.');}}
      finally{if(seq===quoteSequence.current)setQuoteLoading(false);}
    },400);
    return()=>clearTimeout(timer);
  },[officeReady,selectedPlace,form.declaredValue,form.weightKg,form.destinationCity,form.deliveryAddress,servicePath]);

  const set=(key:keyof Form,value:string)=>setForm(p=>({...p,[key]:value}));
  const choosePlace=(p:Place)=>{
    setSelectedPlace(p);setPlaceText(p.displayLabel);setPlaces([]);
    const city=p.regionName||p.districtName||'';
    setForm(f=>({...f,destinationCity:city,deliveryAddress:p.displayLabel}));
    const relation=regionRelation(officeCity,p.regionName||'');
    setRegionMatch(relation);
    setServicePath(relation==='other'?'intercity':'local_agent');setPathOverride(false);setDestinationHubId('');
  };
  const feeDiffers=!!quote&&!quote.noSuggestion&&form.shippingFeeCollected!==''&&Number(form.shippingFeeCollected)!==Number(quote.total);
  const submit=async()=>{
    setError('');
    if(!form.senderName.trim()||!form.senderPhone.trim()||!form.recipientName.trim()||!form.recipientPhone.trim()){setError('Jaza jina na simu za mtumaji na mpokeaji.');return;}
    if(!selectedPlace||!form.destinationCity){setError('Chagua eneo la mpokeaji kutoka kwenye matokeo ya Location Intelligence.');return;}
    if(!form.deliveryAddress.trim()||!form.description.trim()){setError('Weka anwani ya mpokeaji na maelezo ya mzigo.');return;}
    if(!Number(form.declaredValue)||Number(form.declaredValue)<=0){setError('Thamani ya mzigo lazima iwe zaidi ya sifuri.');return;}
    if(form.weightKg&&(!Number.isFinite(Number(form.weightKg))||Number(form.weightKg)<=0)){setError('Uzito lazima uwe zaidi ya sifuri.');return;}
    if(quoteLoading){setError('Subiri mfumo uthibitishe bei ya sasa ya ofisi.');return;}
    if(quoteError||!quote){setError(quoteError?'Bei ya ofisi haikupatikana. Angalia mtandao kisha subiri bei ithibitishwe tena.':'Subiri bei ya sasa ya ofisi ithibitishwe kabla ya kusajili.');return;}
    if(servicePath!=='local_agent'&&hubsLoading){setError('Subiri uthibitisho wa ofisi za eneo la mpokeaji.');return;}
    if(servicePath!=='local_agent'&&hubs.length>1&&!destinationHubId){setError('Chagua ofisi ya kupokea mzigo.');return;}
    if(quote&&!quote.noSuggestion&&!form.shippingFeeCollected.trim()){setError('Weka ada iliyokusanywa au tumia bei iliyopendekezwa na ofisi.');return;}
    if(feeDiffers&&form.priceChangeReason.trim().length<3){setError('Ada ni tofauti na bei ya ofisi. Andika sababu (angalau herufi 3).');return;}
    const payload:any={...form,destinationSuperAgentId:servicePath!=='local_agent'&&destinationHubId?Number(destinationHubId):undefined,servicePath,originCity:officeCity,weightKg:form.weightKg?Number(form.weightKg):undefined,declaredValue:Number(form.declaredValue),shippingFeeCollected:Number(form.shippingFeeCollected||0),priceChangeReason:feeDiffers?form.priceChangeReason.trim():undefined};
    const fingerprint=JSON.stringify(payload);
    const storageKey='kentexa_walkin_request_'+String(officeId||'active').replace(/[^A-Za-z0-9._-]/g, '_');
    if(!requestRef.current||requestRef.current.fingerprint!==fingerprint){
      let pending:any=null;
      try{pending=JSON.parse((await SecureStore.getItemAsync(storageKey))||'null');}catch{}
      requestRef.current=pending?.fingerprint===fingerprint?pending:{fingerprint,key:makeUuid()};
      try {
        const serialized = JSON.stringify(requestRef.current);
        await SecureStore.setItemAsync(storageKey, serialized);
        const persisted = await SecureStore.getItemAsync(storageKey);
        if (persisted !== serialized) throw new Error('Secure storage verification failed');
      } catch (storageError: any) {
        requestRef.current = null;
        const detail = String(storageError?.message || storageError || '').trim();
        setError(
          'Hifadhi salama ya simu imeshindwa kuthibitisha ombi. Hakuna kifurushi kilichotumwa. ' +
          (detail ? 'Maelezo: ' + detail.slice(0, 180) : 'Angalia ruhusa na hifadhi ya simu, kisha jaribu tena.'),
        );
        return;
      }
    }
    const requestKey=requestRef.current?.key;
    if(!requestKey){setError('Imeshindikana kuhifadhi utambulisho wa ombi. Jaribu tena.');return;}
    setBusy(true);
    try{const r=await api.post('/super-agents/offline-intercity',{...payload,requestKey});setResult(r);requestRef.current=null;try{await SecureStore.deleteItemAsync(storageKey);}catch{}}
    catch(e:any){setError(e?.message||'Imeshindikana kusajili kifurushi. Jaribu tena.');}
    finally{setBusy(false);}
  };
  const reset=()=>{setForm(emptyForm());setPlaceText('');setSelectedPlace(null);setPlaces([]);setHubs([]);setDestinationHubId('');setServicePath('local_agent');setPathOverride(false);setRegionMatch(null);setQuote(null);setRoute(null);setPriceEstimate(null);setMarketRange(null);setResult(null);setError('');requestRef.current=null;manualFeeRef.current=false;quoteTotalRef.current=null;};

  if(officeError)return <View style={s.center}><Text style={type.name}>Ofisi haijafunguka</Text><Text style={type.meta}>{officeError}</Text><Pressable style={s.secondary} onPress={()=>navigation.goBack()}><Text style={s.secondaryText}>Rudi</Text></Pressable></View>;
  if(!officeReady)return <View style={s.center}><ActivityIndicator color={colors.brand}/><Text style={type.meta}>Inafungua ofisi…</Text></View>;

  if(result)return <ScrollView contentContainerStyle={s.page}>
    <View style={s.success}><Text style={s.successIcon}>✓</Text><Text style={s.successTitle}>Kifurushi kimesajiliwa</Text><Text style={s.successSub}>Risiti ya kaunta imehifadhiwa.</Text></View>
    <View style={s.card}><Text style={s.label}>NAMBA YA KIFURUSHI</Text><Text style={s.tracking}>{result.customerNumber||result.waybillNumber||result.trackingNumber||result.receipt?.parcelReference||'Imesajiliwa'}</Text><Text style={s.hint}>Mpe mtumaji namba hii kwa ufuatiliaji.</Text><View style={s.rule}/><Row label="Kutoka" value={result.originCity||officeCity}/><Row label="Kwenda" value={result.destinationCity||form.destinationCity}/><Row label="Mpokeaji" value={form.recipientName}/><Row label="Ada iliyokusanywa" value={money(result.shippingFeeCollected??form.shippingFeeCollected)}/></View>
    <Pressable style={s.primary} onPress={reset}><Text style={s.primaryText}>Sajili mzigo mwingine</Text></Pressable>
    <Pressable style={s.secondary} onPress={()=>navigation.goBack()}><Text style={s.secondaryText}>Rudi Ofisi</Text></Pressable>
  </ScrollView>;

  return <KeyboardAvoidingView style={{flex:1,backgroundColor:'#F4F7FC'}} behavior={Platform.OS==='ios'?'padding':undefined}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}>
      <View style={s.intro}><Text style={s.eyebrow}>POKEA · WALK-IN</Text><Text style={type.title}>Sajili kifurushi kipya</Text><Text style={type.meta}>Jaza taarifa za mtumaji, mpokeaji na mzigo. Bei na njia hutumia mifumo ya Kentexa.</Text><Text style={s.office}>Ofisi: {officeCity}</Text></View>
      <View style={s.card}>
        <Section title="MTUMAJI"/>
        <Field label="Jina la mtumaji *"><Input value={form.senderName} onChangeText={(v:string)=>set('senderName',v)} placeholder="Juma Hamisi"/></Field>
        <Field label="Simu ya mtumaji *"><Input value={form.senderPhone} onChangeText={(v:string)=>set('senderPhone',v)} keyboardType="phone-pad" placeholder="0712345678"/></Field>
        <Section title="MPOKEAJI"/>
        <Field label="Jina la mpokeaji *"><Input value={form.recipientName} onChangeText={(v:string)=>set('recipientName',v)} placeholder="Amina Hassan"/></Field>
        <Field label="Simu ya mpokeaji *"><Input value={form.recipientPhone} onChangeText={(v:string)=>set('recipientPhone',v)} keyboardType="phone-pad" placeholder="0787654321"/></Field>
        <Field label="Eneo la mpokeaji *" hint="Chagua eneo kutoka kwenye matokeo. Usitumie maandishi yasiyothibitishwa.">
          <Input value={placeText} onChangeText={(v:string)=>{setPlaceText(v);setSelectedPlace(null);setRegionMatch(null);setPathOverride(false);setServicePath('local_agent');setForm(f=>({...f,destinationCity:'',deliveryAddress:''}));setHubs([]);setDestinationHubId('');setRoute(null);setPriceEstimate(null);setMarketRange(null);setQuote(null);}} placeholder="Tafuta mtaa, kata au wilaya…"/>
          {placesLoading&&<Text style={s.hint}>Inatafuta maeneo…</Text>}
          {places.map((p,i)=><Pressable key={p.placeRef?.providerPlaceId||String(i)} onPress={()=>choosePlace(p)} style={s.place}><Text style={s.placeTitle}>{p.displayLabel}</Text><Text style={s.hint}>{[p.wardName,p.districtName,p.regionName].filter(Boolean).join(' · ')}</Text></Pressable>)}
        </Field>
        {!!selectedPlace&&<View style={s.selected}><Text style={s.selectedTitle}>Eneo limethibitishwa</Text><Text style={s.selectedText}>{selectedPlace.displayLabel}</Text></View>}
        <Field label="Anwani kamili ya mpokeaji *"><Input value={form.deliveryAddress} onChangeText={(v:string)=>set('deliveryAddress',v)} placeholder="Mtaa, jengo au alama muhimu"/></Field>
        <Field label="Njia ya usafirishaji *">
          <View style={s.pathRow}>
            {(regionMatch!=='other'||pathOverride?['local_agent','van']:[]).map(v=><Path key={v} value={v as any} selected={servicePath===v} onPress={()=>setServicePath(v as any)}/>)}
            {(regionMatch!=='same'||pathOverride)&&<Path value="intercity" selected={servicePath==='intercity'} onPress={()=>setServicePath('intercity')}/>}
          </View>
          {!!selectedPlace&&!pathOverride&&<Pressable onPress={()=>setPathOverride(true)}><Text style={s.link}>Badilisha njia kwa mkono</Text></Pressable>}
        </Field>
        {servicePath!=='local_agent'&&<Field label="Ofisi ya kupokea">
          {hubsLoading?<Text style={s.hint}>Inatafuta ofisi za eneo hili…</Text>:hubs.length===0?<Text style={s.hint}>Hakuna ofisi hai iliyopatikana; mfumo utafuata njia ya huduma iliyochaguliwa.</Text>:hubs.length===1?<Text style={s.selectedText}>{hubs[0].businessName} · {hubs[0].city}</Text>:hubs.map(h=><Pressable key={h.id} onPress={()=>setDestinationHubId(String(h.id))} style={[s.hub,destinationHubId===String(h.id)&&s.hubActive]}><Text style={s.hubText}>{h.businessName} · {h.city}</Text></Pressable>)}
        </Field>}
        {!!form.destinationCity&&(routeLoading?<Text style={s.hint}>Inatafuta njia…</Text>:route&&<View style={s.info}><Text style={s.infoTitle}>NJIA YA KENTEXA</Text><Text style={s.infoText}>{officeCity} → {form.destinationCity}{route.transitCity?' · kupitia '+route.transitCity:''}{route.estimatedDays?' · siku '+route.estimatedDays:''}</Text></View>)}
        {!!priceEstimate&&!quote&&<View style={s.info}><Text style={s.infoTitle}>{priceEstimate.confidence==='exact'?'Bei halisi':'Makisio ya bei'}</Text><Text style={s.infoText}>{priceEstimate.displayPrice||''} · {priceEstimate.displayNote||''}</Text></View>}
        {!!marketRange&&servicePath!=='local_agent'&&<View style={s.info}><Text style={s.infoTitle}>BEI SOKONI · {marketRange.destinationCity} · {marketRange.weightKg} kg</Text>{marketRange.range?<><Text style={s.marketMain}>{money(marketRange.range.low)} – {money(marketRange.range.high)}</Text><Text style={s.infoText}>Katikati: {money(marketRange.range.middle)} · Ofisi {marketRange.officeCount}</Text><Text style={s.infoText}>{marketRange.position==='low'?'Bei yako iko chini sokoni':marketRange.position==='middle'?'Bei yako iko katikati ya soko':marketRange.position==='high'?'Bei yako iko juu sokoni':'Hujaweka bei ya kilo ya mji huu.'}</Text></>:<Text style={s.infoText}>Ofisi chache mno kwenye njia hii kuonyesha bei ya soko.</Text>}<Text style={s.hint}>Ni mwongozo tu; unaweza kuweka ada yoyote.</Text></View>}
        <Section title="TAARIFA ZA KIFURUSHI"/>
        <Field label="Maelezo ya kilichomo *"><Input value={form.description} onChangeText={(v:string)=>set('description',v)} placeholder="Nguo, simu, vifaa…"/></Field>
        <View style={s.two}><View style={{flex:1}}><Field label="Uzito (kg)"><Input value={form.weightKg} onChangeText={(v:string)=>set('weightKg',v)} keyboardType="decimal-pad" placeholder="1.5"/></Field></View><View style={{flex:1}}><Field label="Ukubwa"><View style={s.sizeRow}>{['small','medium','large'].map(v=><Pressable key={v} onPress={()=>set('parcelSize',v)} style={[s.size,form.parcelSize===v&&s.sizeActive]}><Text style={[s.sizeText,form.parcelSize===v&&s.sizeTextActive]}>{v==='small'?'Ndogo':v==='medium'?'Kati':'Kubwa'}</Text></Pressable>)}</View></Field></View></View>
        <Section title="THAMANI NA MALIPO"/>
        <Field label="Thamani ya mzigo (TZS) *" hint="Thamani ya bidhaa, si ada ya usafirishaji."><Input value={form.declaredValue} onChangeText={(v:string)=>set('declaredValue',v)} keyboardType="numeric" placeholder="150000"/></Field>
        <Field label="Ada iliyokusanywa (TZS)"><Input value={form.shippingFeeCollected} onChangeText={(v:string)=>{manualFeeRef.current=true;set('shippingFeeCollected',v);}} keyboardType="numeric" placeholder="5000"/></Field>
        {quoteLoading&&<Text style={s.hint}>Inahesabu bei ya ofisi…</Text>}
        {!!quoteError&&<Text style={s.errorText}>{quoteError}</Text>}
        {!!quote&&!quote.noSuggestion&&<View style={s.quote}><Text style={s.quoteTitle}>BEI YA OFISI</Text><Row label="Kuchukua" value={quoteLine(quote.pickup)}/><Row label="Usafirishaji" value={quote.transport?.mode==='same_city'?'Haihusiki':money(quote.transport?.amount)}/><Row label="Kufikisha" value={quoteLine(quote.delivery)}/><View style={s.rule}/><Row label="Jumla" value={money(quote.total)} strong/><Text style={s.hint}>{quote.transport?.mode==='same_city'?'Ndani ya Dar es Salaam: ada ya boda boda tu':quote.transport?.mode==='kg'?'Kwa kilo: '+money(quote.transport.ratePerKg)+'/kg, kiwango cha chini '+money(quote.transport.minimum):String(quote.transport?.percent||'')+'% ya thamani, kiwango cha chini '+money(quote.transport?.minimum)}{quote.ruleSource==='default'?' · Bei ya kawaida':''}</Text>{Number(form.shippingFeeCollected)!==Number(quote.total)&&<Pressable style={s.usePrice} onPress={()=>{manualFeeRef.current=false;setForm(p=>({...p,shippingFeeCollected:String(quote.total),priceChangeReason:''}));}}><Text style={s.usePriceText}>Tumia {money(quote.total)}</Text></Pressable>}</View>}
        {!!quote?.noSuggestion&&<View style={s.info}><Text style={s.infoText}>Hakuna bei ya kilo ya ofisi kwa mji huu. Weka ada mwenyewe.</Text></View>}
        {feeDiffers&&<Field label="Sababu ya kubadilisha bei *"><Input value={form.priceChangeReason} onChangeText={(v:string)=>set('priceChangeReason',v)} placeholder="Mf. Punguzo la mteja wa kudumu"/></Field>}
        <Field label="Njia ya malipo"><View style={s.sizeRow}>{[['cash','Cash'],['mpesa','M-Pesa'],['airtel','Airtel Money']].map(([v,l])=><Pressable key={v} onPress={()=>set('paymentMethod',v)} style={[s.size,form.paymentMethod===v&&s.sizeActive]}><Text style={[s.sizeText,form.paymentMethod===v&&s.sizeTextActive]}>{l}</Text></Pressable>)}</View></Field>
        <Field label="Malipo ya bidhaa">
          <View style={s.codComingSoon}>
            <View style={{flex:1,gap:3}}>
              <Text style={s.codComingTitle}>COD · Mnunuzi atalipa akipokea</Text>
              <Text style={s.codComingHint}>Inakuja hivi karibuni. Kwa sasa sajili walk-in kama malipo ya kawaida; usiweke salio la mnunuzi hapa.</Text>
            </View>
            <View style={s.comingBadge}><Text style={s.comingBadgeText}>KARIBUNI</Text></View>
          </View>
        </Field>
        <Field label="Maelezo ya ziada"><Input value={form.notes} onChangeText={(v:string)=>set('notes',v)} placeholder="Hiari"/></Field>
      </View>
      {!!error&&<View style={s.error}><Text style={s.errorText}>{error}</Text></View>}
      <Pressable disabled={busy} onPress={submit} style={[s.primary,busy&&{opacity:0.6}]}>{busy?<ActivityIndicator color="#fff"/>:<Text style={s.primaryText}>Sajili kifurushi</Text>}</Pressable>
      <Text style={s.footer}>Taarifa za eneo, bei na ofisi zinathibitishwa na mifumo ya Kentexa.</Text>
    </ScrollView>
  </KeyboardAvoidingView>;
}
function Section({title}:{title:string}){return <View style={s.section}><Text style={s.sectionText}>{title}</Text></View>;}
function Row({label,value,strong}:{label:string;value:string;strong?:boolean}){return <View style={s.row}><Text style={s.rowLabel}>{label}</Text><Text style={[s.rowValue,strong&&{fontFamily:F.black,fontSize:16}]}>{value}</Text></View>;}
function Path({value,selected,onPress}:{value:'local_agent'|'van'|'intercity';selected:boolean;onPress:()=>void}){const label=value==='local_agent'?'Agent delivery':value==='van'?'Kentexa Van':'Intercity / Courier';return <Pressable onPress={onPress} style={[s.path,selected&&s.pathActive]}><Text style={[s.pathText,selected&&s.pathTextActive]}>{label}</Text></Pressable>;}
const s=StyleSheet.create({
 page:{padding:16,paddingBottom:34,gap:12,backgroundColor:'#F4F7FC'},intro:{gap:5},eyebrow:{fontSize:11,fontFamily:F.black,color:colors.brand,letterSpacing:1.1},office:{fontSize:12,fontFamily:F.bold,color:colors.muted,marginTop:3},
 card:{backgroundColor:'#fff',borderRadius:18,padding:16,borderWidth:1,borderColor:'#E7EDF5',gap:2},section:{marginTop:12,marginBottom:5,paddingBottom:8,borderBottomWidth:1,borderBottomColor:'#E7EDF5'},sectionText:{fontSize:14,fontFamily:F.black,color:colors.brand,letterSpacing:0.8},
 field:{gap:5,marginBottom:12},label:{fontSize:14,fontFamily:F.black,color:'#334155'},hint:{fontSize:12,lineHeight:17,color:'#8290A3'},input:{minHeight:54,borderWidth:1.5,borderColor:'#B9CDED',borderRadius:12,paddingHorizontal:14,paddingVertical:12,fontSize:16,color:'#142744',backgroundColor:'#fff'},multiline:{minHeight:76,textAlignVertical:'top'},
 place:{padding:12,borderBottomWidth:1,borderBottomColor:'#EEF2F7',backgroundColor:'#F8FAFD',borderRadius:9,marginTop:5},placeTitle:{fontSize:14,fontFamily:F.bold,color:'#142744'},selected:{backgroundColor:'#ECFDF3',borderRadius:10,padding:11,marginBottom:10},selectedTitle:{fontSize:12,fontFamily:F.black,color:'#16834A'},selectedText:{fontSize:13,color:'#24513B',marginTop:2},
 pathRow:{flexDirection:'row',flexWrap:'wrap',gap:7},path:{padding:12,borderWidth:1.5,borderColor:'#B9CDED',borderRadius:11,backgroundColor:'#fff'},pathActive:{borderColor:colors.brand,backgroundColor:colors.brandSoft},pathText:{fontSize:13,fontFamily:F.bold,color:'#64748B'},pathTextActive:{color:colors.brand},link:{fontSize:12,fontFamily:F.bold,color:colors.brand,marginTop:7},
 hub:{padding:11,borderWidth:1,borderColor:'#E1E7EF',borderRadius:10,marginTop:5},hubActive:{borderColor:colors.brand,backgroundColor:colors.brandSoft},hubText:{fontSize:13,fontFamily:F.bold,color:'#233A59'},info:{backgroundColor:'#F0F7FF',borderWidth:1,borderColor:'#D7E8FF',borderRadius:10,padding:11,marginBottom:10},infoTitle:{fontSize:11,fontFamily:F.black,color:colors.brand,marginBottom:4},infoText:{fontSize:13,color:'#334155',lineHeight:19},marketMain:{fontSize:16,fontFamily:F.black,color:'#142744',marginVertical:4},
 two:{flexDirection:'row',gap:10},sizeRow:{flexDirection:'row',flexWrap:'wrap',gap:6},size:{flex:1,padding:9,borderRadius:9,borderWidth:1,borderColor:'#D8E1EC',alignItems:'center'},sizeActive:{borderColor:colors.brand,backgroundColor:colors.brandSoft},sizeText:{fontSize:11,fontFamily:F.bold,color:'#64748B'},sizeTextActive:{color:colors.brand},
 codComingSoon:{flexDirection:'row',alignItems:'center',gap:9,borderWidth:1,borderColor:'#D9E3F0',borderRadius:11,padding:11,backgroundColor:'#F7F9FC'},codComingTitle:{fontSize:13,fontFamily:F.black,color:'#42536B'},codComingHint:{fontSize:11,lineHeight:16,color:'#8290A3'},comingBadge:{backgroundColor:'#EAF1FF',paddingHorizontal:8,paddingVertical:6,borderRadius:7},comingBadgeText:{fontSize:9,fontFamily:F.black,letterSpacing:0.4,color:colors.brand},
 quote:{borderWidth:1,borderColor:'#BFDBFE',borderRadius:12,padding:12,backgroundColor:'#EFF6FF',marginBottom:10},quoteTitle:{fontSize:12,fontFamily:F.black,color:colors.brand,marginBottom:5},row:{flexDirection:'row',justifyContent:'space-between',paddingVertical:5,gap:10},rowLabel:{fontSize:13,color:'#536471'},rowValue:{fontSize:13,fontFamily:F.bold,color:'#142744',textAlign:'right',flexShrink:1},rule:{height:1,backgroundColor:'#D7E3F2',marginVertical:6},usePrice:{marginTop:9,alignSelf:'flex-start',paddingVertical:8,paddingHorizontal:11,borderRadius:8,borderWidth:1,borderColor:colors.brand,backgroundColor:'#fff'},usePriceText:{fontSize:12,fontFamily:F.bold,color:colors.brand},
 error:{backgroundColor:'#FFF1F2',borderRadius:10,padding:12},errorText:{fontSize:13,color:'#B91C1C',lineHeight:18},primary:{minHeight:58,backgroundColor:colors.brand,borderRadius:14,alignItems:'center',justifyContent:'center',padding:15},primaryText:{fontSize:17,fontFamily:F.black,color:'#fff'},secondary:{minHeight:46,borderWidth:1,borderColor:'#D8E1EC',borderRadius:12,alignItems:'center',justifyContent:'center',padding:12},secondaryText:{fontSize:14,fontFamily:F.bold,color:'#34445A'},footer:{fontSize:12,color:'#8290A3',textAlign:'center',lineHeight:17},
 center:{flex:1,alignItems:'center',justifyContent:'center',padding:24,gap:12},success:{backgroundColor:'#EAF8EF',borderRadius:18,padding:22,alignItems:'center',gap:6},successIcon:{fontSize:42,color:'#16834A'},successTitle:{fontSize:20,fontFamily:F.black,color:'#14532D'},successSub:{fontSize:13,color:'#397454'},tracking:{fontSize:23,fontFamily:F.black,color:colors.brand,marginTop:7}
});