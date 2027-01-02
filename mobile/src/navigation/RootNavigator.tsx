import React from 'react';
import { Platform } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon, { IconName } from '../components/Icon';
import { F, colors } from '../theme';
import HomeScreen from '../screens/HomeScreen';
import PostScreen from '../screens/PostScreen';
import LoginScreen from '../screens/LoginScreen';
import RegisterScreen from '../screens/RegisterScreen';
import OfisiApplicationScreen from '../screens/OfisiApplicationScreen';
import WebScreen from '../screens/WebScreen';
import KaziScreen from '../screens/KaziScreen';
import { CreateScreen } from '../screens/Placeholders';
import CreateClassifiedScreen from '../screens/CreateClassifiedScreen';
import AccountScreen from '../screens/AccountScreen';
import SearchScreen from '../screens/SearchScreen';
import InboxScreen from '../screens/InboxScreen';
import ThreadScreen from '../screens/ThreadScreen';
import OfisiScreen from '../screens/OfisiScreen';
import OfisiSettingsScreen from '../screens/OfisiSettingsScreen';
import OfisiShehenaScreen from '../screens/OfisiShehenaScreen';
import OfisiTumaScreen from '../screens/OfisiTumaScreen';
import OfisiCodPickupScreen from '../screens/OfisiCodPickupScreen';
import OfisiWalkInScreen from '../screens/OfisiWalkInScreen';
import OfisiMapatoScreen from '../screens/OfisiMapatoScreen';
import OfisiReportsScreen from '../screens/OfisiReportsScreen';
import OfisiMenuScreen from '../screens/OfisiMenuScreen';
import OfisiVanScreen from '../screens/OfisiVanScreen';
import OfisiBeiScreen from '../screens/OfisiBeiScreen';
import OfisiHistoriaScreen from '../screens/OfisiHistoriaScreen';
import OfisiPokeaScreen from '../screens/OfisiPokeaScreen';
import { VARIANT } from '../config';
import type { RootStackParams, TabParams } from './types';

/**
 * Native navigation (#422 N0, owner: "it should be native with navigations"):
 * - bottom tabs Mwanzo · Tafuta · + · Inbox · Kazi (same bar as the web, owner 2026-11-01); each tab keeps its place;
 * - a native stack on top: Android back button and iOS swipe-back go back one screen;
 * - "+" and Ingia open as sheets from the bottom.
 */
const Stack = createNativeStackNavigator<RootStackParams>();
const Tab = createBottomTabNavigator<TabParams>();

const TAB_ICONS: Partial<Record<keyof TabParams, IconName>> = { Mwanzo: 'home', Cod: 'inbox', WalkInShortcut: 'plusBox', Ripoti: 'book', Settings: 'kazi', Tafuta: 'search', Ongeza: 'plusBox', Inbox: 'inbox', Kazi: 'kazi' };

/** The Ofisi app (VARIANT=ofisi) is the office's own bar: Mwanzo (the office), Inbox, Kazi. */
const OFISI = VARIANT === 'ofisi';

function Tabs({ navigation }: any) {
  const insets = useSafeAreaInsets();
  // Android 3-button navigation can report a zero safe-area inset while the
  // system navigation strip still overlays the bottom of the app. Reserve a
  // real touch/label area so Ofisi tabs remain fully visible on compact phones.
  const officeBottomInset = Platform.OS === 'android' ? Math.max(insets.bottom, 24) : Math.max(insets.bottom, 8);
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        tabBarShowLabel: OFISI,
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { borderTopColor: '#E7EDF5', backgroundColor: '#fff', height: OFISI ? 66 + officeBottomInset : undefined, paddingTop: OFISI ? 5 : 0, paddingBottom: OFISI ? officeBottomInset : 0, elevation: OFISI ? 10 : 0 },
        tabBarLabelStyle: { fontFamily: F.bold, fontSize: 11, marginTop: 1 },
        tabBarItemStyle: OFISI ? { paddingVertical: 2 } : undefined,
        headerTitleAlign: 'center',
        headerShadowVisible: false,
        headerStyle: { backgroundColor: '#fff' },
        headerTitleStyle: { fontFamily: F.black, fontSize: 17, color: colors.ink },
        tabBarIcon: ({ focused }) => (route.name === 'Mwanzo' && focused
          ? <Icon name="homeFill" color={colors.ink} fill={colors.ink} size={26} />
          : <Icon name={TAB_ICONS[route.name as keyof TabParams] || 'home'} color={colors.ink} strokeWidth={focused ? 2.6 : 1.8} size={route.name === 'Ongeza' ? 28 : 26} />),
        tabBarAccessibilityLabel: route.name === 'Ongeza' ? 'Tengeneza' : route.name,
      })}
    >
      <Tab.Screen name="Mwanzo" component={(OFISI ? OfisiScreen : HomeScreen) as any} options={{ headerShown: false }} />
      {OFISI ? (
        <>
          <Tab.Screen name="Cod" component={OfisiCodPickupScreen as any} options={{ title: 'COD', tabBarLabel: 'COD' }} />
          <Tab.Screen name="WalkInShortcut" component={SearchScreen as any}
            options={{ headerShown: false, tabBarLabel: 'Walk-in', tabBarIcon: () => <Icon name="plusBox" color={colors.brand} size={34} strokeWidth={2.4} /> }}
            listeners={{ tabPress: (e) => { e.preventDefault(); navigation.navigate('OfisiWalkIn'); } }} />
          <Tab.Screen name="Ripoti" component={OfisiReportsScreen as any} options={{ title: 'Ripoti' }} />
          <Tab.Screen name="Settings" component={OfisiSettingsScreen as any} options={{ title: 'Mipangilio' }} />
        </>
      ) : (
        <>
          <Tab.Screen name="Tafuta" component={SearchScreen as any} />
          <Tab.Screen name="Ongeza" component={SearchScreen as any}
            listeners={{ tabPress: (e) => { e.preventDefault(); navigation.navigate('Create'); } }} />
          <Tab.Screen name="Inbox" component={InboxScreen as any} />
          <Tab.Screen name="Kazi" component={KaziScreen as any} />
        </>
      )}
    </Tab.Navigator>
  );
}

export default function RootNavigator() {
  return (
    <Stack.Navigator screenOptions={{ headerShadowVisible: false, headerTintColor: colors.ink, headerTitleStyle: { fontFamily: F.black, fontSize: 17 }, headerBackTitle: 'Rudi' }}>
      <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
      <Stack.Screen name="Post" component={PostScreen} options={{ title: 'Chapisho' }} />
      <Stack.Screen name="CreateClassified" component={CreateClassifiedScreen} options={{ title: 'Weka tangazo' }} />
      <Stack.Screen name="OfisiPokea" component={OfisiPokeaScreen} options={{ title: "Pokea mizigo", headerStyle: { backgroundColor: "#F4F7FC" }, headerTitleStyle: { fontFamily: F.black, fontSize: 17, color: "#142744" } }} />
      <Stack.Screen name="OfisiSettings" component={OfisiSettingsScreen} options={{ title: 'Mipangilio ya ofisi', headerStyle: { backgroundColor: '#F4F7FC' }, headerTitleStyle: { fontFamily: F.black, fontSize: 17, color: '#142744' } }} />
      <Stack.Screen name="OfisiShehena" component={OfisiShehenaScreen} options={{ title: 'Shehena', headerStyle: { backgroundColor: '#F4F7FC' }, headerTitleStyle: { fontFamily: F.black, fontSize: 17, color: '#142744' } }} />
      <Stack.Screen name="OfisiTuma" component={OfisiTumaScreen} options={{ title: 'Tuma mizigo', headerStyle: { backgroundColor: '#F4F7FC' }, headerTitleStyle: { fontFamily: F.black, fontSize: 17, color: '#142744' } }} />
      <Stack.Screen name="OfisiCodPickup" component={OfisiCodPickupScreen} options={{ title: 'COD — Makabidhiano', headerStyle: { backgroundColor: '#F4F7FC' }, headerTitleStyle: { fontFamily: F.black, fontSize: 17, color: '#142744' } }} />
      <Stack.Screen name="OfisiMapato" component={OfisiMapatoScreen} options={{ title: 'Mapato ya ofisi', headerStyle: { backgroundColor: '#F4F7FC' }, headerTitleStyle: { fontFamily: F.black, fontSize: 17, color: '#142744' } }} />
      <Stack.Screen name="OfisiReports" component={OfisiReportsScreen} options={{ title: 'Ripoti za ofisi', headerStyle: { backgroundColor: '#F4F7FC' }, headerTitleStyle: { fontFamily: F.black, fontSize: 17, color: '#142744' } }} />
      <Stack.Screen name="OfisiMenu" component={OfisiMenuScreen} options={{ title: 'Menyu ya ofisi', headerStyle: { backgroundColor: '#F4F7FC' }, headerTitleStyle: { fontFamily: F.black, fontSize: 17, color: '#142744' } }} />
      <Stack.Screen name="OfisiVan" component={OfisiVanScreen} options={{ title: 'Dawati la Van', headerStyle: { backgroundColor: '#F4F7FC' }, headerTitleStyle: { fontFamily: F.black, fontSize: 17, color: '#142744' } }} />
      <Stack.Screen name="OfisiBei" component={OfisiBeiScreen} options={{ title: 'Bei zangu', headerStyle: { backgroundColor: '#F4F7FC' }, headerTitleStyle: { fontFamily: F.black, fontSize: 17, color: '#142744' } }} />
      <Stack.Screen name="OfisiHistoria" component={OfisiHistoriaScreen} options={{ title: 'Historia ya ofisi', headerStyle: { backgroundColor: '#F4F7FC' }, headerTitleStyle: { fontFamily: F.black, fontSize: 17, color: '#142744' } }} />
      <Stack.Screen name="OfisiWalkIn" component={OfisiWalkInScreen} options={{ title: 'Walk-in · Sajili mzigo', headerStyle: { backgroundColor: '#F4F7FC' }, headerTitleStyle: { fontFamily: F.black, fontSize: 17, color: '#142744' } }} />
      <Stack.Screen name="OfisiApplication" component={OfisiApplicationScreen} options={{ title: 'Ombi la ofisi', headerStyle: { backgroundColor: '#F4F7FC' }, headerTitleStyle: { fontFamily: F.black, fontSize: 17, color: '#142744' } }} />
      <Stack.Screen name="Thread" component={ThreadScreen} options={{ title: 'Mazungumzo' }} />
      <Stack.Screen name="Web" component={WebScreen} options={{ title: 'KenteXa' }} />
      <Stack.Group screenOptions={{ presentation: 'modal' }}>
        <Stack.Screen name="Login" component={LoginScreen} options={{ title: 'Ingia' }} />
        <Stack.Screen name="Register" component={RegisterScreen} options={{ title: 'Jisajili' }} />
        <Stack.Screen name="Create" component={CreateScreen} options={{ title: 'Tengeneza' }} />
        <Stack.Screen name="Account" component={AccountScreen} options={{ title: 'Akaunti' }} />
      </Stack.Group>
    </Stack.Navigator>
  );
}
