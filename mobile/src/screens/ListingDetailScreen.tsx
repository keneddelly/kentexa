import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api } from '../api/client';
import { WEB_URL } from '../config';
import { Button, Empty } from '../components/Ui';
import { FeedSkeleton } from '../components/Skeleton';
import { colors, type } from '../theme';
import type { RootStackParams } from '../navigation/types';

type P = NativeStackScreenProps<RootStackParams, 'ListingDetail'>;

/** Public read endpoints (no sign-in needed) and the web page each listing opens on the site. */
const PATH = { product: 'products', classified: 'classifieds', service: 'services' } as const;
const WEB_PAGE = { product: 'ProductDetail', classified: 'ClassifiedDetail', service: 'ServiceDetail' } as const;

/** 1500000 -> "TZS 1,500,000" (same rule as Tafuta, so it works the same on every phone). */
const money = (value: number | string | null | undefined) => {
  const n = Math.round(Number(value) || 0);
  return `TZS ${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
};

/**
 * One native detail page for a product, a classified ad or a service (Tafuta, step 3 of the native plan).
 * Shows the photo, title, price, where it is and what it is. Buying, contacting and the full web
 * page stay one tap away on the site (decision A: checkout is web in v1).
 */
export default function ListingDetailScreen({ route, navigation }: P) {
  const { kind, id } = route.params;
  const [item, setItem] = useState<any>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState('loading');
    api.get(`/${PATH[kind]}/${id}`)
      .then((r: any) => { if (!cancelled) { setItem(r); setState('ready'); } })
      .catch((e: any) => { if (!cancelled) { setError(e?.message || 'Imeshindikana kupakia.'); setState('error'); } });
    return () => { cancelled = true; };
  }, [kind, id, attempt]);

  if (state === 'loading') return <FeedSkeleton />;
  if (state === 'error' || !item) {
    return (
      <Empty
        title="Imeshindikana kupakia"
        text={error}
        action={<Button title="Jaribu tena" onPress={() => setAttempt((n) => n + 1)} />}
      />
    );
  }

  // Each kind names its fields differently (products: name, displayPrice; classified and service: title).
  const isProduct = kind === 'product';
  const title = String(isProduct ? item.name : item.title || '');
  const priceText = kind === 'product'
    ? money(item.displayPrice)
    : kind === 'service' && (item.priceType === 'free_quote' || item.priceType === 'negotiate' || !Number(item.price))
      ? 'Bei: kwa makubaliano'
      : money(item.price);
  const where = kind === 'service' ? item.coverageCity : kind === 'classified' ? item.location : null;
  const seller = isProduct ? (item.seller?.storeName || item.seller?.name) : null;
  const photo: string | undefined = item.images?.[0];
  const description = typeof item.description === 'string' ? item.description.trim() : '';

  return (
    <ScrollView contentContainerStyle={s.wrap}>
      {photo
        ? <Image source={{ uri: photo }} style={s.photo} contentFit="cover" />
        : <View style={[s.photo, s.photoEmpty]} />}
      <View style={s.body}>
        <Text style={type.title}>{title}</Text>
        <Text style={s.price}>{priceText}</Text>
        {!!where && <Text style={type.meta}>{where}</Text>}
        {!!seller && <Text style={type.meta}>{seller}</Text>}
        {!!description && <Text style={[type.big, s.desc]}>{description}</Text>}
        <Button
          title="Fungua ukurasa kamili"
          onPress={() => navigation.navigate('Web', { url: `${WEB_URL}/p/${WEB_PAGE[kind]}-${id}`, title })}
        />
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  wrap: { backgroundColor: '#fff', paddingBottom: 32 },
  photo: { width: '100%', aspectRatio: 1, maxWidth: '100%', backgroundColor: colors.soft },
  photoEmpty: { backgroundColor: colors.line },
  body: { paddingHorizontal: 16, paddingTop: 16, gap: 8 },
  price: { fontSize: 17, fontFamily: 'Inter-Bold', color: colors.brand },
  desc: { marginTop: 8, marginBottom: 12 },
});
