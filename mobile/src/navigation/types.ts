import type { NavigatorScreenParams } from '@react-navigation/native';

export type RootStackParams = {
  Tabs: NavigatorScreenParams<TabParams> | undefined;
  Post: { id: number };
  Thread: { mode: 'buyer' | 'seller'; id: number; title?: string };
  Web: { url: string; title?: string };
  Login: undefined;
  Register: undefined;
  OfisiApplication: undefined;
  Create: undefined;
  CreateClassified: undefined;
  Account: undefined;
  OfisiSettings: undefined;
  OfisiShehena: undefined;
  OfisiTuma: undefined;
  OfisiCodPickup: undefined;
  OfisiWalkIn: undefined;
  OfisiMapato: undefined;
  OfisiReports: undefined;
  OfisiPokea: undefined;
  OfisiMenu: undefined;
  OfisiVan: undefined;
  OfisiBei: undefined;
  OfisiHistoria: undefined;
};

export type TabParams = {
  Mwanzo: undefined;
  Cod: undefined;
  WalkInShortcut: undefined;
  Ripoti: undefined;
  Settings: undefined;
  /** Legacy marketplace tabs; not mounted in the Ofisi app variant. */
  Tafuta?: undefined;
  Ongeza?: undefined;
  Inbox?: undefined;
  Kazi?: undefined;
};
