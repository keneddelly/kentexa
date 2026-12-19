/**
 * Search.js — Soko: discover (no query) + search everything.
 *
 * Owner 2026-10-26: the marketplace must look professional (Twitter-style, no
 * emoji, no emoji loading spinner) and every product leads back to the business
 * behind it, so each card shows its seller.
 *
 * On load (no query): category chips, businesses to follow, new listings, services.
 * On search: All | Listings | Shops | Services | Moments | Transport | Offices | People | Authorized.
 */
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { evaluateDestination } from '../../navigation/navigationPolicy';
import { useTranslation } from 'react-i18next';
import ReputationBadge from '../components/ReputationBadge';
import { Spinner, SkeletonGrid } from '../components/Loading';
import { B, DK, GR, WH, LINE, fmt, Icon, I, Star, Verified, Avatar, Photo, KindBadge, sellerOf, cardBtn, titleStyle, tile, ClassifiedCard, ProductCard } from '../components/ListingCard';
import { trackSearch } from '../hooks/useAnalytics';
import { isAppleMobile } from '../utils/isAppleMobile';
import api           from '../../api/api';
import { listingUrl, listingWhatsAppHref } from '../utils/listingWhatsApp';


const getCategories = t => [
  { label:t('search.cat_phones'),      q:'simu'    },
  { label:t('search.cat_clothes'),     q:'nguo'    },
  { label:t('search.cat_house'),       q:'nyumba'  },
  { label:t('search.cat_cars'),        q:'gari'    },
  { label:t('search.cat_food'),        q:'chakula' },
  { label:t('search.cat_tools'),       q:'vifaa'   },
  { label:t('search.cat_furniture'),   q:'samani'  },
  { label:t('search.cat_beauty'),      q:'urembo'  },
  { label:t('search.cat_health'),      q:'dawa'    },
  { label:t('search.cat_education'),   q:'vitabu'  },
  { label:t('search.cat_agriculture'), q:'kilimo'  },
  { label:t('search.cat_services'),    q:'fundi'   },
];

// Category tile colours (soko-category-tiles): one per category, cycled.
const CAT_COLORS = ['#1d4ed8','#7c3aed','#0f766e','#b45309','#be123c','#4338ca','#15803d','#c2410c','#0369a1','#a16207','#166534','#6d28d9'];

const getTabs = t => [
  { key:'all',        label:t('search.tab_all')         },
  { key:'classifieds',label:t('search.tab_classifieds')  },
  { key:'products',   label:t('search.tab_products')    },
  { key:'services',   label:t('search.tab_services')     },
  { key:'moments',    label:'Moments'                    },
  { key:'communities',label:'Jumuiya'                     },
  { key:'transport',  label:t('search.tab_transport')    },
  { key:'hub',        label:t('search.tab_hub')          },
  { key:'people',     label:t('search.tab_people')       },
  { key:'business',   label:t('search.tab_business')     },
];

// ── Service card ──────────────────────────────────────────────────────────────
// Soko feed (owner 2026-11-30): take one from each list in turn, so classifieds, products and services mix.
const interleaveFeed = (lists) => {
  const out = [];
  const n = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < n; i++) lists.forEach((l) => { if (i < l.length) out.push(l[i]); });
  return out;
};

// Soko sort + region controls (phase 2). Sort applies to products; region
// applies to every listing type through the server's existing location/city
// filters.
const SORT_OPTIONS = [
  { key:'newest',     label:'Mpya zaidi' },
  { key:'price_asc',  label:'Bei: ndogo kwanza' },
  { key:'price_desc', label:'Bei: kubwa kwanza' },
];
const REGION_OPTIONS = ['Dar es Salaam', 'Mwanza', 'Zanzibar', 'Arusha'];
// Feed type chips on the default Soko view (mixed feed filter, client-side).
const FEED_KINDS = [
  { key:'all',         label:'soko_chip_all' },
  { key:'classifieds', label:'soko_chip_classifieds' },
  { key:'products',    label:'soko_chip_products' },
  { key:'services',    label:'soko_chip_services' },
];
const kindOf = (item) => item._type === 'product' ? 'products' : item._type === 'service' ? 'services' : 'classifieds';

const ServiceCard = ({ item, onNavigate }) => {
  const { t } = useTranslation();
  const s = sellerOf(item);
  return (
    <button type="button" onClick={() => onNavigate(`ServiceDetail-${item.id}`)} style={tile}>
      <Photo src={item.images?.[0]} alt={item.title}>
        <KindBadge kind="service" />
      </Photo>
      {item.category && (
        <span style={{ alignSelf:'flex-start', fontSize:12, fontWeight:700, color:'#166534', backgroundColor:'#f0fdf4',
          padding:'3px 8px', borderRadius:100 }}>{item.category}</span>
      )}
      <span style={{ ...titleStyle, fontWeight:700, fontSize:15 }}>{item.title}</span>
      <span style={{ fontSize:15, fontWeight:800 }}>
        {item.priceType==='negotiate' ? t('search.negotiate_price')
         : item.priceType==='free_quote' ? t('search.request_quote')
         : `TZS ${fmt(item.price)}`}
      </span>
      {s && (
        <span style={{ display:'flex', alignItems:'center', gap:6, fontSize:12, color:GR }}>
          <Avatar src={s.photo} name={s.name} />
          <span style={{ whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{s.name}</span>
          {(item.provider?.reputationScore||0) > 0 && <ReputationBadge score={item.provider.reputationScore} size="xs" />}
        </span>
      )}
    </button>
  );
};

// ── Transport provider card ─────────────────────────────────────────────────
const TransportCard = ({ item, isLoggedIn, onNavigate }) => {
  const { t } = useTranslation();
  const contactHref = item.whatsappPhone
    ? listingWhatsAppHref({ phone: item.whatsappPhone, kind: 'transport', url: listingUrl('store', item.userId), shopName: item.name })
    : item.contactPhone ? `tel:${item.contactPhone}` : null;
  // The card opens the provider's public profile; contact stays a secondary action.
  return (
    <div role="button" tabIndex={0} onClick={() => item.userId && onNavigate(`CommerceProfile-${item.userId}-transport`)}
      onKeyDown={e => { if (e.key === 'Enter' && item.userId) onNavigate(`CommerceProfile-${item.userId}-transport`); }}
      style={{ ...tile, cursor: item.userId ? 'pointer' : 'default' }}>
      <div style={{ display:'flex', alignItems:'center', gap:10 }}>
        {item.logoUrl ? <Avatar src={item.logoUrl} name={item.name} size={40} round={false} />
          : <span style={{ width:40, height:40, borderRadius:10, backgroundColor:'#eff6ff', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}><Icon d={I.truck} size={20} color={B} /></span>}
        <div style={{ minWidth:0 }}>
          <div style={{ fontSize:15, fontWeight:800, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{item.name}</div>
          <div style={{ fontSize:12, color:GR, textTransform:'capitalize', display:'flex', gap:6 }}>
            <span>{item.type}</span>{item.rating > 0 && <Star value={item.rating} />}
          </div>
        </div>
      </div>
      {contactHref ? (
        <a href={contactHref} target="_blank" rel="noopener noreferrer"
          onClick={e => { e.stopPropagation(); if (!isLoggedIn) { e.preventDefault(); onNavigate('PublicLogin'); } }}
          style={{ display:'flex', alignItems:'center', justifyContent:'center', height:40, borderRadius:20,
            backgroundColor:DK, color:WH, fontSize:14, fontWeight:700, textDecoration:'none' }}>
          {t('search.transport_contact_button')}
        </a>
      ) : (
        <div style={{ fontSize:12, color:GR }}>{t('search.transport_no_contact')}</div>
      )}
    </div>
  );
};

// ── Office (hub) card ─────────────────────────────────────────────────────────
const HubCard = ({ item, onNavigate }) => {
  const { t } = useTranslation();
  return (
    <button type="button" onClick={() => item.userId && onNavigate(`CommerceProfile-${item.userId}-hub`)} style={tile}>
      <span style={{ display:'flex', alignItems:'center', gap:10 }}>
        <span style={{ width:40, height:40, borderRadius:10, backgroundColor:'#eff6ff', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}><Icon d={I.office} size={20} color={B} /></span>
        <span style={{ minWidth:0, display:'flex', flexDirection:'column' }}>
          <span style={{ fontSize:15, fontWeight:800, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{item.businessName}</span>
          <span style={{ fontSize:12, color:GR, display:'flex', gap:6 }}><span>{item.city}</span>{item.rating > 0 && <Star value={item.rating} />}</span>
        </span>
      </span>
      {item.address && (
        <span style={{ fontSize:12, color:GR, display:'flex', gap:4, alignItems:'center', minWidth:0 }}>
          <Icon d={I.pin} size={13} /><span style={{ overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{item.address}</span>
        </span>
      )}
      <span style={{ fontSize:14, fontWeight:700, color:B }}>{t('search.hub_view_button')}</span>
    </button>
  );
};

// ── Profile card (people/business search results) ──────────────────────────
const ProfileResultCard = ({ item, onNavigate }) => {
  const { t } = useTranslation();
  return (
    <button type="button" onClick={() => onNavigate(`CommerceProfile-${item.ownerId}`, { commerceProfileId: item.id })}
      style={{ ...tile, alignItems:'center', textAlign:'center' }}>
      <Avatar src={item.photoUrl} name={item.displayName} size={56} />
      <span style={{ fontSize:15, fontWeight:800, display:'flex', alignItems:'center', gap:4, maxWidth:'100%' }}>
        <span style={{ overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{item.displayName}</span>
        {item.isVerified && <Verified />}
      </span>
      <span style={{ fontSize:12, color:GR, textTransform:'capitalize' }}>{(item.type||'').replace(/_/g,' ')}</span>
      <span style={{ fontSize:12, color:GR, display:'flex', gap:6 }}>
        <span>{fmt(item.followersCount||0)} {t('commerce_profile.stat_followers')}</span>
        {Number(item.rating||0) > 0 && <Star value={item.rating} />}
      </span>
    </button>
  );
};

// ── Business card (authorized brand dealers, spec §23) ──────────────────────
const BusinessCard = ({ item, onNavigate }) => {
  const { t } = useTranslation();
  return (
    <button type="button" onClick={() => onNavigate(`CommerceProfile-${item.ownerId}`, { commerceProfileId: item.commerceProfileId })}
      style={{ ...tile, alignItems:'center', textAlign:'center' }}>
      <Avatar src={item.photoUrl} name={item.displayName} size={56} />
      <span style={{ fontSize:15, fontWeight:800, display:'flex', alignItems:'center', gap:4 }}>{item.displayName}{item.isVerified && <Verified />}</span>
      {item.location && <span style={{ fontSize:12, color:GR }}>{item.location}</span>}
      <span style={{ fontSize:12, fontWeight:700, color:B, backgroundColor:'#eff6ff', borderRadius:20, padding:'3px 10px' }}>
        {item.coverage?.length ? t('search.business_covers', { area: item.coverage.join(', ') }) : t('search.business_authorized_badge')}
      </span>
    </button>
  );
};

// ── Seller card (businesses to follow) ───────────────────────────────────────
const SellerCard = ({ seller, onNavigate, isLoggedIn }) => {
  const { t } = useTranslation();
  const [following, setFollowing] = useState(!!seller.isFollowing);
  const id = seller.userId || seller.id;
  const name = seller.storeName || seller.name;

  useEffect(() => { setFollowing(!!seller.isFollowing); }, [seller.isFollowing]);

  const handleFollow = async e => {
    e.stopPropagation();
    if (!isLoggedIn) { onNavigate('PublicLogin'); return; }
    try {
      const r = await api.post(`/stores/${id}/follow`);
      setFollowing(r.data.following ?? !following);
    } catch {}
  };
  const open = () => onNavigate(`CommerceProfile-${id}`, seller.commerceProfileId ? { commerceProfileId: seller.commerceProfileId } : undefined);

  return (
    <div role="button" tabIndex={0} onClick={open} onKeyDown={e => { if (e.key === 'Enter') open(); }}
      style={{ flexShrink:0, width:140, border:`1px solid ${LINE}`, borderRadius:16, padding:12, cursor:'pointer',
        display:'flex', flexDirection:'column', alignItems:'center', gap:6, backgroundColor:WH, boxSizing:'border-box' }}>
      <Avatar src={seller.logo} name={name} size={52} />
      <span style={{ fontSize:14, fontWeight:700, display:'flex', alignItems:'center', gap:4, maxWidth:'100%' }}>
        <span style={{ overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{name}</span>
        {seller.isVerified && <Verified />}
      </span>
      <span style={{ fontSize:12, color:GR, maxWidth:'100%', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
        {seller.businessLocation || t('search.location_fallback')}
      </span>
      <button type="button" onClick={handleFollow}
        style={{ marginTop:4, height:32, padding:'0 16px', borderRadius:16, cursor:'pointer', fontSize:13, fontWeight:700, fontFamily:'inherit',
          border: following ? '1px solid #cfd9de' : 'none', backgroundColor: following ? WH : DK, color: following ? DK : WH }}>
        {following ? t('search.unfollow_button') : t('search.follow_button')}
      </button>
    </div>
  );
};

// ── Section ───────────────────────────────────────────────────────────────────
const Section = ({ title, sub, action, onAction, children, hscroll }) => (
  <section style={{ backgroundColor:WH, borderTop:`1px solid ${LINE}`, padding:'16px 0' }}>
    <div style={{ display:'flex', justifyContent:'space-between', alignItems:'baseline', padding:'0 16px 12px', gap:12 }}>
      <div>
        <h2 style={{ margin:0, fontSize:18, fontWeight:800, color:DK }}>{title}</h2>
        {sub && <div style={{ fontSize:13, color:GR, marginTop:2 }}>{sub}</div>}
      </div>
      {action && (
        <button type="button" onClick={onAction}
          style={{ background:'none', border:'none', cursor:'pointer', color:B, fontSize:14, fontWeight:600, fontFamily:'inherit', flexShrink:0 }}>{action}</button>
      )}
    </div>
    {hscroll ? (
      <div style={{ display:'flex', gap:10, overflowX:'auto', padding:'0 16px 4px', scrollbarWidth:'none' }}>{children}</div>
    ) : (
      <div style={{ padding:'0 16px' }}>{children}</div>
    )}
  </section>
);

const EmptyState = ({ icon = I.search, title, desc, children }) => (
  <div style={{ textAlign:'center', padding:'56px 24px', display:'flex', flexDirection:'column', alignItems:'center', gap:8 }}>
    <span style={{ width:56, height:56, borderRadius:28, backgroundColor:'#f7f9f9', display:'flex', alignItems:'center', justifyContent:'center', marginBottom:4 }}>
      <Icon d={icon} size={26} color={GR} />
    </span>
    <div style={{ fontSize:17, fontWeight:800, color:DK }}>{title}</div>
    {desc && <div style={{ fontSize:14, color:GR, maxWidth:320, lineHeight:1.45 }}>{desc}</div>}
    {children}
  </div>
);

// ── Deterministic relevance ranking ─────────────────────────────────────────
// Combines the DB's own keyword-match ordering, the semantic-search cosine
// score (when a result came from /search/semantic), how close the item's
// price sits to the AI-extracted min/max, whether its location matches the
// AI-extracted location, and existing seller-quality fields already present
// on every card (reputationScore/isVerified) — one explainable weighted sum,
// no second AI call. Replaces "keyword list, then append semantic leftovers
// at the end" with a real merged ranking.
const scoreResultItem = (item, index, listLength, intent, isSemanticOnly) => {
  const keywordScore = isSemanticOnly ? 0 : 1 - index / Math.max(listLength, 1);
  const semanticScore = item._score || 0;

  let priceScore = 0;
  const price = item.price ?? item.displayPrice ?? item.basePrice ?? null;
  if (price != null && (intent?.minPrice != null || intent?.maxPrice != null)) {
    const min = intent?.minPrice ?? 0;
    const max = intent?.maxPrice ?? Infinity;
    if (price >= min && price <= max) priceScore = 1;
    else {
      const bound = price < min ? min : max;
      const diff = Math.abs(price - bound);
      priceScore = Math.max(0, 1 - diff / (bound || 1));
    }
  }

  let locationScore = 0;
  if (intent?.location) {
    const loc = intent.location.toLowerCase();
    const itemLoc = (
      item.location || item.sellerCity || item.coverageCity ||
      item.seller?.businessLocation || item.provider?.businessLocation ||
      item.business?.businessLocation || ''
    ).toLowerCase();
    if (itemLoc && itemLoc.includes(loc)) locationScore = 1;
  }

  const seller = item.seller || item.provider || item.business || {};
  const repScore = Math.min(1, (seller.reputationScore || 0) / 1000);
  const verifiedScore = seller.isVerified ? 1 : 0;

  return (
    keywordScore  * 0.30 +
    semanticScore * 0.25 +
    priceScore    * 0.20 +
    locationScore * 0.15 +
    repScore      * 0.06 +
    verifiedScore * 0.04
  );
};

const rankResults = (list, semanticExtras, intent) => {
  const scored = [
    ...list.map((item, i) => ({ item, score: scoreResultItem(item, i, list.length, intent, false) })),
    ...semanticExtras.map((item, i) => ({ item, score: scoreResultItem(item, i, semanticExtras.length, intent, true) })),
  ];
  scored.sort((a, b) => b.score - a.score);
  return scored.map(s => s.item);
};

// ── Main ──────────────────────────────────────────────────────────────────────
const AI_DOMAIN_TO_TAB = { product: 'products', classified: 'classifieds', service: 'services', moment: 'moments', transport: 'transport', hub: 'hub', people: 'people', business: 'business', all: 'all' };

const Search = ({ onNavigate, isLoggedIn, onLogout, userRole, initialQuery, initialTab, aiIntent, track, activeContext, activeProfile, activeBusinessName, capabilities }) => {
  const { t } = useTranslation();
  const CATEGORIES = getCategories(t);
  const TABS = getTabs(t);
  const [query,     setQuery]     = useState(initialQuery || '');
  const [tab,       setTab]       = useState(initialTab || 'all');
  // Discover and Search render the same component. When navigation changes
  // from an already-open Soko/Search screen to Jumuiya, React may preserve
  // this component instance; sync the requested tab instead of relying only
  // on the initial useState value.
  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);
  const [searched,  setSearched]  = useState(false);
  const [loading,   setLoading]   = useState(false);

  // Search results
  const [classifieds, setClassifieds] = useState([]);
  const [products,    setProducts]    = useState([]);
  const [services,    setServices]    = useState([]);
  const [transports,  setTransports]  = useState([]);
  const [hubs,        setHubs]        = useState([]);
  const [profiles,    setProfiles]    = useState([]);
  const [moments,     setMoments]     = useState([]);
  const [communities, setCommunities] = useState([]);
  const [communityPosts, setCommunityPosts] = useState([]);
  const [semanticRoutes, setSemanticRoutes] = useState([]);
  // AI/NL brand query integration (spec §23) — "which businesses sell
  // genuine LG products near me" etc. Same structured, domain-exclusive
  // shape as transports/hubs above, calling /brands/authorized-businesses
  // directly rather than a search-specific endpoint.
  const [businesses,  setBusinesses]  = useState([]);
  const [transportNeedsCities, setTransportNeedsCities] = useState(false);
  const [hubNeedsCity, setHubNeedsCity] = useState(false);
  const [businessNeedsBrand, setBusinessNeedsBrand] = useState(false);

  // AI's conversational summary of the results actually found (not the
  // routing step above — see search.controller.ts's /search/explain).
  // Fetched after results are already showing; never blocks rendering them.
  const [aiSummary,      setAiSummary]      = useState(null);
  const [aiSuggestions,  setAiSuggestions]  = useState([]);
  const [aiExplaining,   setAiExplaining]   = useState(false);

  // Featured / discover content (auto-loaded)
  const [featured,    setFeatured]    = useState([]);    // recent classifieds
  const [sellers,     setSellers]     = useState([]);    // top sellers
  const [featSvc,     setFeatSvc]     = useState([]);    // featured services
  const [loadingFeat, setLoadingFeat] = useState(true);
  // Soko feed: all products (loaded once), the services page by page, and how many feed items show.
  const [feedProducts, setFeedProducts] = useState([]);
  const [feedMore,     setFeedMore]     = useState(true);
  const [feedVisible,  setFeedVisible]  = useState(12);
  const [feedBusy,     setFeedBusy]     = useState(false);
  const feedSentinel = useRef(null);
  const [sellOpen, setSellOpen] = useState(false); // "Start selling" menu at the top right
  const [sortKey, setSortKey] = useState(null);     // 'newest' | 'price_asc' | 'price_desc' | null
  const [regionKey, setRegionKey] = useState(null); // one of REGION_OPTIONS | null
  const [feedKind, setFeedKind] = useState('all');   // default-view feed type filter
  const [verifiedOnly, setVerifiedOnly] = useState(false); // sidebar: only verified sellers

  const inputRef = useRef(null);

  // ── Load featured content on mount (no query needed) ──────────────────────
  useEffect(() => {
    setLoadingFeat(true);
    Promise.allSettled([
      // The plain list returns the live ads; the feed shows all of them as you scroll.
      api.get('/classifieds'),
      api.get('/seller/public/all'),
      api.get('/services?limit=20&offset=0'),
      api.get('/products'),
    ]).then(([c, s, sv, pr]) => {
      if (c.status  === 'fulfilled') setFeatured(c.value.data?.classifieds || c.value.data || []);
      if (s.status  === 'fulfilled') setSellers((s.value.data?.sellers || s.value.data || []).slice(0,8));
      if (sv.status === 'fulfilled') {
        const rows = sv.value.data?.ads || sv.value.data || [];
        setFeatSvc(rows);
        setFeedMore(rows.length === 20);
      }
      if (pr.status === 'fulfilled') setFeedProducts(pr.value.data?.products || pr.value.data || []);
    }).catch(() => {})
      .finally(() => setLoadingFeat(false));
  }, []);

  const feedItems = React.useMemo(() => interleaveFeed([
    featured.map((x) => ({ ...x, _type: 'classified' })),
    feedProducts.map((x) => ({ ...x, _type: 'product' })),
    featSvc.map((x) => ({ ...x, _type: 'service' })),
  ]), [featured, feedProducts, featSvc]);

  // Show more of what is loaded; when that runs out, fetch the next page of services.
  const loadMoreFeed = useCallback(() => {
    if (feedBusy) return;
    if (feedVisible < feedItems.length) { setFeedVisible((v) => v + 12); return; }
    if (!feedMore) return;
    setFeedBusy(true);
    api.get(`/services?limit=20&offset=${featSvc.length}`)
      .then((r) => {
        const rows = r.data?.ads || r.data || [];
        setFeatSvc((prev) => [...prev, ...rows]);
        setFeedMore(rows.length === 20);
      })
      .catch(() => setFeedMore(false))
      .finally(() => setFeedBusy(false));
  }, [feedBusy, feedVisible, feedItems.length, feedMore, featSvc.length]);

  useEffect(() => {
    const el = feedSentinel.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) loadMoreFeed();
    }, { rootMargin: '600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [loadMoreFeed]);

  // ── Auto-search if initialQuery provided ─────────────────────────────────
  // aiIntent (from the homepage AI front door) skips the blind 3x-parallel
  // search below and fetches only the classified domain, pre-filtered.
  useEffect(() => {
    if (initialQuery) {
      if (aiIntent) handleAiSearch(initialQuery, aiIntent);
      else handleSearch(initialQuery);
    }
    if (!isAppleMobile()) inputRef.current?.focus();
  }, [initialQuery]); // eslint-disable-line

  // ── AI-routed search — one domain (or all, filtered) instead of three
  // blind unfiltered calls, PLUS an unconditional people/profile lookup so
  // a name match is never dropped just because the AI guessed the wrong
  // domain. `intent` comes from GET /search/intent, reached either via
  // handleSearch below (every query typed on this page) or the homepage's
  // AiSearchBar handoff (see the mount effect further down). ─────────────
  const handleAiSearch = useCallback(async (q, intent) => {
    const rawQ = (q || query).trim();
    // Preserve the exact user query for deterministic retrieval. AI-extracted
    // keywords can assist intent/ranking, but must not rewrite away search terms.
    const trimmed = rawQ;
    // Only transport/people are genuinely domain-exclusive fetches (see the
    // dedicated branches below — they never join the classifieds/products/
    // services fan-out, so "all" would show nothing for them). For every
    // other guessed domain, classifieds/products/services are ALWAYS
    // searched together regardless of what the AI guessed (see the comment
    // further down) — auto-switching to that one guessed tab was hiding
    // real matches: e.g. the AI guesses "product" for a query whose only
    // real match is a classified ad, so the classified never renders on
    // the auto-selected Products/Store tab and looks like it "vanished"
    // unless the user manually clicks back to All.
    const tabForDomain =
      intent?.domain === 'transport' || intent?.domain === 'people' || intent?.domain === 'hub' || intent?.domain === 'business'
        ? AI_DOMAIN_TO_TAB[intent.domain]
        : 'all';
    setLoading(true);
    setSearched(true);
    setTab(tabForDomain);
    setClassifieds([]);
    setProducts([]);
    setServices([]);
    setTransports([]);
    setHubs([]);
    setProfiles([]);
    setMoments([]);
    setCommunities([]);
    setCommunityPosts([]);
    setSemanticRoutes([]);
    setBusinesses([]);
    setTransportNeedsCities(false);
    setHubNeedsCity(false);
    setBusinessNeedsBrand(false);

    // People/business name match — uses the raw query, not the AI-extracted
    // keywords (that extraction is tuned for listing search, not names).
    // Runs alongside the meaning-based semantic search (GET /search/semantic)
    // — catches matches keyword search structurally cannot, e.g. a query in
    // one language against content in another, or a match that only exists
    // in a business's bio rather than a listing's own title. Both are
    // additive: they never replace or gate what keyword search already
    // finds, only add what it would otherwise miss.
    const [profileResults, semanticResults, communityResults, keywordMomentResults] = rawQ
      ? await Promise.all([
          api.get('/profiles/search', { params: { q: rawQ } }).then(r => r.data || []).catch(() => []),
          api.get('/search/semantic', { params: { q: rawQ } }).then(r => r.data || []).catch(() => []),
          api.get('/search/communities', { params: { q: rawQ } }).then(r => r.data || { communities: [], discussions: [] }).catch(() => ({ communities: [], discussions: [] })),
          api.get('/search/moments', { params: { q: rawQ } }).then(r => r.data || []).catch(() => []),
        ])
      : [[], [], { communities: [], discussions: [] }, []];
    const semanticByType = {
      product:    semanticResults.filter(r => r._type === 'product'),
      classified: semanticResults.filter(r => r._type === 'classified'),
      service:    semanticResults.filter(r => r._type === 'service'),
      profile:    semanticResults.filter(r => r._type === 'profile'),
      moment:     semanticResults.filter(r => r._type === 'moment'),
      transport_route: semanticResults.filter(r => r._type === 'transport_route'),
    };
    const mergedProfiles = [
      ...profileResults,
      ...semanticByType.profile.filter(sp => !profileResults.some(p => p.id === sp.id)),
    ];
    setProfiles(mergedProfiles);
    const mergedMoments = [
      ...keywordMomentResults,
      ...semanticByType.moment.filter(m => !m.communityId && !keywordMomentResults.some(k => k.id === m.id)),
    ];
    // Public community posts are indexed as moments for semantic retrieval.
    // Keep them in Jumuiya results instead of silently discarding them here.
    const mergedCommunityPosts = [
      ...(communityResults.discussions || []),
      ...semanticByType.moment
        .filter(m => m.communityId && !(communityResults.discussions || []).some(k => k.id === m.id))
        .map(m => ({
          ...m,
          _type: 'community_post',
          communityName: (communityResults.communities || []).find(c => Number(c.id) === Number(m.communityId))?.name || m.communityName || null,
        })),
    ];
    setMoments(mergedMoments);
    setCommunities(communityResults.communities || []);
    setCommunityPosts(mergedCommunityPosts);
    setSemanticRoutes(semanticByType.transport_route);

    // finish() closes out every branch below: merges in semantic-only
    // extras for whatever this branch found, logs to search history, then
    // fires the AI "explain what was found" call. Fire-and-forget: never
    // blocks the results themselves from rendering, and if it fails/times
    // out the summary banner simply never appears (search.controller.ts's
    // /explain fails open the same way /intent already does).
    const finish = (otherResultCount, opts = {}) => {
      const {
        topItems = [], domainCounts = {}, skipExplain = false,
        classifiedsList = [], productsList = [], servicesList = [],
      } = opts;

      const mergeSemantic = (list, type) => {
        const extras = semanticByType[type].filter(s => !list.some(x => x.id === s.id));
        return rankResults(list, extras, intent);
      };
      const finalClassifieds = mergeSemantic(classifiedsList, 'classified');
      const finalProducts    = mergeSemantic(productsList, 'product');
      const finalServices    = mergeSemantic(servicesList, 'service');
      setClassifieds(finalClassifieds);
      setProducts(finalProducts);
      setServices(finalServices);
      const semanticExtra =
        (finalClassifieds.length - classifiedsList.length) +
        (finalProducts.length - productsList.length) +
        (finalServices.length - servicesList.length) +
        (mergedProfiles.length - profileResults.length) +
        mergedMoments.length + semanticByType.transport_route.length +
        (communityResults.communities?.length || 0) + mergedCommunityPosts.length;

      setLoading(false);
      if (typeof track === 'function') {
        trackSearch(track, rawQ, otherResultCount + mergedProfiles.length + semanticExtra, {
          domain: intent?.domain ?? null,
          profileMatches: mergedProfiles.length,
          communityMatches: (communityResults.communities?.length || 0) + (communityResults.discussions?.length || 0),
          momentMatches: mergedMoments.length,
          semanticMatches: semanticResults.length,
        });
      }
      setAiSummary(null);
      setAiSuggestions([]);
      if (skipExplain || !rawQ) return;
      const allTopItems = [
        ...topItems,
        ...mergedProfiles.slice(0, 2).map(p => ({
          type: 'profile', name: p.displayName,
          subtitle: (p.type || '').replace(/_/g, ' '),
        })),
        ...(communityResults.communities || []).slice(0, 2).map(c => ({
          type: 'community', name: c.name, subtitle: c.purpose,
        })),
        ...mergedCommunityPosts.slice(0, 2).map(p => ({
          type: 'community discussion', name: p.title || p.body, subtitle: p.communityName,
        })),
      ].slice(0, 6);
      setAiExplaining(true);
      api.post('/search/explain', {
        q: rawQ,
        resultSummary: {
          domain: intent?.domain ?? 'all',
          counts: { ...domainCounts, people: mergedProfiles.length, moments: mergedMoments.length, communities: (communityResults.communities?.length || 0), discussions: mergedCommunityPosts.length },
          topItems: allTopItems,
        },
      }).then(r => {
        setAiSummary(r.data?.summary || null);
        setAiSuggestions(r.data?.suggestions || []);
      }).catch(() => {}).finally(() => setAiExplaining(false));
    };

    // Transport is structured (from/to city), not a free-text match, so it
    // never joins the "all" fan-out below — it only fires when the AI is
    // confident enough to classify the query as transport specifically.
    if (tabForDomain === 'transport') {
      if (!intent?.fromCity || !intent?.toCity) {
        setTransportNeedsCities(true);
        finish(0, { skipExplain: true });
        return;
      }
      try {
        const res = await api.get('/transport/search-public', {
          params: { from: intent.fromCity, to: intent.toCity },
        });
        const transportList = res.data || [];
        setTransports(transportList);
        finish(transportList.length, {
          domainCounts: { transport: transportList.length },
          topItems: transportList.slice(0, 3).map(tItem => ({
            type: 'transport', name: tItem.name, subtitle: tItem.type,
          })),
        });
      } catch { finish(0, { skipExplain: true }); }
      return;
    }

    // Hub (Super Agent lookup) is the same shape as transport — a single
    // structured fetch by city, never joining the classifieds/products/
    // services fan-out below.
    if (tabForDomain === 'hub') {
      if (!intent?.location) {
        setHubNeedsCity(true);
        finish(0, { skipExplain: true });
        return;
      }
      try {
        const res = await api.get(`/super-agents/hubs/${encodeURIComponent(intent.location)}`);
        const hubList = res.data || [];
        setHubs(hubList);
        finish(hubList.length, {
          domainCounts: { hub: hubList.length },
          topItems: hubList.slice(0, 3).map(h => ({
            type: 'hub', name: h.businessName, subtitle: h.city,
          })),
        });
      } catch { finish(0, { skipExplain: true }); }
      return;
    }

    // Business (spec §23 — "which shops sell genuine LG products near
    // me") is the same structured shape as hub/transport above — a real
    // brand name is required (city is optional; an unscoped authorization
    // covers everywhere), and it calls the brand network's own endpoint
    // directly rather than joining the classifieds/products/services
    // fan-out below.
    if (tabForDomain === 'business') {
      if (!intent?.brand) {
        setBusinessNeedsBrand(true);
        finish(0, { skipExplain: true });
        return;
      }
      try {
        const res = await api.get('/brands/authorized-businesses', {
          params: { brand: intent.brand, city: intent.location || undefined },
        });
        const businessList = res.data?.businesses || [];
        setBusinesses(businessList);
        finish(businessList.length, {
          domainCounts: { business: businessList.length },
          topItems: businessList.slice(0, 3).map(b => ({
            type: 'business', name: b.displayName, subtitle: b.location,
          })),
        });
      } catch { finish(0, { skipExplain: true }); }
      return;
    }

    // People is likewise a dedicated single-source domain — the fetch
    // above already covers it, nothing further to fan out to.
    if (tabForDomain === 'people') { finish(0); return; }

    if (!trimmed) { finish(0, { skipExplain: true }); return; }

    // The AI's classified domain picks the DEFAULT tab (already set above
    // via setTab), never which domains get searched — always fan out to
    // all three. A hard per-domain filter here meant that the moment the
    // AI confidently classified a query (e.g. "camera" -> product), the
    // classifieds/services tabs got skipped entirely and showed nothing
    // even when real matches existed there, while people/semantic search
    // (which always run unconditionally, above) kept returning results —
    // exactly the "only profile comes back" regression this fixes.
    const domains = ['classifieds', 'products', 'services'];
    // intent.category/minPrice/maxPrice only ever apply to products/
    // classifieds, which share one category taxonomy — services uses a
    // completely different one (ServiceCategory), so forwarding e.g.
    // "electronics" into the services browse call would silently zero out
    // every service result via a category mismatch that never surfaces as
    // an error.
    const listingParams = new URLSearchParams({ q: trimmed, limit: '20' });
    // Do not apply AI's guessed category as a hard filter: an imperfect
    // classifier must never hide a genuine keyword match in another category.
    if (intent?.minPrice != null) listingParams.set('minPrice', String(intent.minPrice));
    if (intent?.maxPrice != null) listingParams.set('maxPrice', String(intent.maxPrice));
    // Generic location (distinct from transport's fromCity/toCity) — a
    // place mentioned in a product/classified/service query, e.g. "kinasa
    // sauti Mwanza" or "spy camera Keko". classifieds/search already
    // supported this param server-side; products/search gained it
    // alongside this change; services' browse endpoint uses `city`.
    if (intent?.location) listingParams.set('location', intent.location);
    const serviceParams = new URLSearchParams({ q: trimmed, limit: '20' });
    if (intent?.location) serviceParams.set('city', intent.location);
    // User-chosen region overrides the AI-guessed one.
    if (regionKey) {
      listingParams.set('location', regionKey);
      serviceParams.set('city', regionKey);
    }

    let count = 0;
    const domainCounts = {};
    const topItems = [];
    const lists = { classifieds: [], products: [], services: [] };
    try {
      const results = await Promise.allSettled(
        domains.map((d) => {
          if (d === 'classifieds') return api.get(`/classifieds/search?${listingParams}`);
          if (d === 'products') return api.get(`/products/search?${listingParams}${sortKey ? `&sort=${sortKey}` : ''}`);
          return api.get(`/services?${serviceParams}`); // filterable browse endpoint — supports q, not the product/classified category taxonomy
        }),
      );
      domains.forEach((d, i) => {
        const res = results[i];
        if (res.status !== 'fulfilled') return;
        let list = [];
        if (d === 'classifieds') list = res.value.data?.classifieds || res.value.data || [];
        else if (d === 'products') list = res.value.data?.products || res.value.data || [];
        else list = res.value.data?.ads || res.value.data || [];
        lists[d] = list;
        count += list.length;
        domainCounts[d] = list.length;
        topItems.push(...list.slice(0, 2).map(item => ({
          type: d === 'classifieds' ? 'classified' : d === 'products' ? 'product' : 'service',
          name: item.title || item.name,
          subtitle: item.category || null,
          // Product has no plain `price` field — it's displayPrice/basePrice
          // (classifieds/services do use `price` directly). Reading
          // item.price for a product was always undefined, so the AI's own
          // summary of results silently dropped/misstated product prices.
          price: d === 'products' ? (item.displayPrice ?? item.basePrice ?? null) : (item.price ?? null),
          rating: item.rating ?? null,
        })));
      });
    } catch {}
    finish(count, {
      domainCounts, topItems: topItems.slice(0, 4),
      classifiedsList: lists.classifieds, productsList: lists.products, servicesList: lists.services,
    });
  }, [query, track, sortKey, regionKey]);

  // Every search on this page goes through the AI query-understanding step
  // first — previously only the FIRST query (handed off from the homepage's
  // AiSearchBar via the `aiIntent` prop) got AI treatment; retyping a query
  // directly on this page silently fell back to plain keyword search. If
  // /search/intent itself is unreachable, the synthesized "all" intent below
  // reduces to that same plain behavior, so search never goes fully dark.
  const handleSearch = useCallback(async (q) => {
    const trimmed = (q || query).trim();
    if (!trimmed) return;
    let intent = { domain: 'all', keywords: trimmed, category: null, minPrice: null, maxPrice: null, fromCity: null, toCity: null };
    try {
      const res = await api.get('/search/intent', { params: { q: trimmed } });
      if (res?.data) intent = res.data;
    } catch {}
    await handleAiSearch(trimmed, intent);
  }, [query, handleAiSearch]);

  // Re-run the current search when the user changes sort or region (skip mount).
  const filtersMounted = useRef(false);
  useEffect(() => {
    if (!filtersMounted.current) { filtersMounted.current = true; return; }
    if (searched && query.trim()) handleSearch(query);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortKey, regionKey]);

  const total = classifieds.length + products.length + services.length + transports.length + hubs.length + profiles.length + businesses.length + moments.length + semanticRoutes.length + communities.length + communityPosts.length;

  // Every item is tagged with _type so the render loop below picks the
  // right card regardless of whether it came via a single-domain tab or
  // the merged "all" list (previously only "all" items were tagged, which
  // meant viewing the Products/Services tab directly rendered them as
  // classified cards — fixed here since the AI front door routes straight
  // into a single-domain tab).
  const tabItems = {
    all:        [...classifieds.map(c => ({...c, _type:'classified'})),
                 ...products.map(p => ({...p, _type:'product'})),
                 ...services.map(s => ({...s, _type:'service'})),
                 ...profiles.map(p => ({...p, _type:'profile'})),
                 ...moments.map(m => ({...m, _type:'moment'})),
                 ...communities,
                 ...communityPosts,
                 ...semanticRoutes.map(r => ({...r, _type:'transport_route'}))],
    classifieds: classifieds.map(c => ({...c, _type:'classified'})),
    products:    products.map(p => ({...p, _type:'product'})),
    services:    services.map(s => ({...s, _type:'service'})),
    moments:     moments.map(m => ({...m, _type:'moment'})),
    communities: [...communities, ...communityPosts],
    transport:   transports.map(tr => ({...tr, _type:'transport'})),
    hub:         hubs.map(h => ({...h, _type:'hub'})),
    people:      profiles.map(p => ({...p, _type:'profile'})),
    business:    businesses.map(b => ({...b, _type:'business'})),
  };

  const grid = { display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(clamp(155px,16vw,212px),1fr))', gap:'16px 14px' };
  const chip = (active) => ({ flexShrink:0, height:36, padding:'0 14px', borderRadius:18, cursor:'pointer', fontFamily:'inherit',
    fontSize:14, fontWeight: active ? 700 : 600, whiteSpace:'nowrap',
    border: active ? 'none' : '1px solid #cfd9de', backgroundColor: active ? DK : WH, color: active ? WH : DK });
  const runCategory = (label) => { setQuery(label); handleSearch(label); };

  // Soko shows only listings that have a photo. Older listings created before
  // the photo rule are hidden from the mixed feed until they add one.
  const hasPhoto = (i) => Boolean(i.images?.[0] || i.imageUrl);
  const photoFeed = feedItems.filter(hasPhoto).filter(i => !verifiedOnly || Boolean(i.seller?.isVerified || i.isVerified));
  const visibleFeed = feedKind === 'all' ? photoFeed : photoFeed.filter(i => kindOf(i) === feedKind);
  // "Karibu nawe": listings in the region the user picked. Uses no location data.
  const placeOf = (i) => i.location || i.city || i.seller?.businessLocation || '';
  const nearItems = regionKey ? photoFeed.filter(i => placeOf(i).toLowerCase().includes(regionKey.toLowerCase())).slice(0, 8) : [];

  return (
    <div style={{ minHeight:'100vh', backgroundColor:WH, color:DK, fontFamily:'inherit' }}>

      {/* ── Header: title, search, categories (sticky) ── */}
      <header style={{ position:'sticky', top:0, zIndex:200, backgroundColor:'rgba(255,255,255,0.96)',
        backdropFilter:'blur(8px)', borderBottom:`1px solid ${LINE}`, padding:'10px 16px' }}>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, margin:'2px 0 10px', position:'relative' }}>
          <h1 style={{ margin:0, fontSize:20, fontWeight:800 }}>Soko</h1>
          <button type="button" data-testid="soko-start-selling" aria-expanded={sellOpen} onClick={() => setSellOpen(v => !v)}
            style={{ height:36, padding:'0 14px', borderRadius:18, border:'none', background:B, color:WH, fontSize:14, fontWeight:700, cursor:'pointer', fontFamily:'inherit', whiteSpace:'nowrap' }}>
            {t('search.start_selling')}
          </button>
          {sellOpen && (() => {
            // Each option shows only when the identity acting now may use that page (navigation policy,
            // which reads the role and capabilities the server issued). Signed out: all three, leading to sign-in.
            const allowed = (dest) => !isLoggedIn || evaluateDestination({ page: dest, isAuthenticated: true, roleType: activeContext?.roleType, capabilities: capabilities || [] }).allowed;
            const options = [
              ['CreateClassified', 'search.sell_ad'],
              ['SellerProducts', 'search.sell_product'],
              ['PostService', 'search.sell_service'],
            ].filter(([dest]) => allowed(dest));
            const hidden = options.length < 3 && isLoggedIn;
            const who = activeBusinessName || activeProfile?.displayName || '';
            const itemStyle = { display:'block', width:'100%', textAlign:'left', padding:'10px 12px', border:'none', background:'none', borderRadius:10, fontSize:15, fontWeight:600, color:DK, cursor:'pointer', fontFamily:'inherit' };
            return (
              <div role="menu" data-testid="soko-sell-menu"
                style={{ position:'absolute', top:'100%', right:0, marginTop:6, minWidth:220, background:WH, border:`1px solid ${LINE}`, borderRadius:14, boxShadow:'0 8px 24px rgba(15,20,25,0.12)', padding:6, zIndex:300 }}>
                {who && isLoggedIn && (
                  <div data-testid="soko-sell-as" style={{ padding:'6px 12px 8px', fontSize:12, color:GR, borderBottom:`1px solid ${LINE}`, marginBottom:4 }}>
                    {t('search.posting_as', { name: who })}
                  </div>
                )}
                {options.map(([dest, key]) => (
                  <button key={dest} type="button" role="menuitem" data-testid={`soko-sell-${dest}`}
                    onClick={() => { setSellOpen(false); onNavigate(isLoggedIn ? dest : 'PublicLogin'); }} style={itemStyle}>
                    {t(key)}
                  </button>
                ))}
                {hidden && (
                  <button type="button" role="menuitem" data-testid="soko-sell-setup"
                    onClick={() => { setSellOpen(false); onNavigate('StartSelling'); }}
                    style={{ ...itemStyle, color:B, fontWeight:700 }}>
                    {t('search.set_up_selling')}
                  </button>
                )}
              </div>
            );
          })()}
        </div>
        <form role="search" onSubmit={e => { e.preventDefault(); handleSearch(query); }}
          style={{ display:'flex', alignItems:'center', gap:10, height:44, borderRadius:22, backgroundColor:LINE, padding:'0 6px 0 16px' }}>
          <Icon d={I.search} size={18} />
          <input ref={inputRef} type="search" aria-label={t('search.search_placeholder')}
            value={query} onChange={e => setQuery(e.target.value)}
            placeholder={t('search.search_placeholder')}
            style={{ flex:1, minWidth:0, border:'none', background:'none', outline:'none', fontSize:15, color:DK, fontFamily:'inherit' }} />
          {query && (
            <button type="button" aria-label="Futa" onClick={() => { setQuery(''); setSearched(false); }}
              style={{ width:32, height:32, borderRadius:16, border:'none', background:'none', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center' }}>
              <Icon d="M6 6l12 12M18 6L6 18" size={16} />
            </button>
          )}
          {query.trim() && (
            <button type="submit" style={{ height:34, padding:'0 14px', borderRadius:17, border:'none', backgroundColor:B, color:WH,
              fontSize:14, fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>{t('search.search_button')}</button>
          )}
        </form>
        {!searched && (
          <nav aria-label={t('search.search_by_type')} style={{ display:'flex', gap:8, overflowX:'auto', scrollbarWidth:'none', marginTop:10 }}>
            <button type="button" style={chip(false)} onClick={() => onNavigate('FlashSales')}>{t('search.flash_sales_title')}</button>
            {/* "Uza tena" (owner 2026-11-10): the catalogue of products anyone can resell for a profit. */}
            <button type="button" data-testid="search-resale" style={chip(false)} onClick={() => onNavigate('MyResales', { tab: 'open' })}>Bidhaa za kuuza tena</button>
            {CATEGORIES.map((c, i) => (
              <button type="button" key={c.q} data-testid={`soko-cat-${c.q}`} onClick={() => runCategory(c.label)}
                style={{ flexShrink:0, width:76, display:'flex', flexDirection:'column', alignItems:'center', gap:6, padding:0, border:'none', background:'none', cursor:'pointer', fontFamily:'inherit', color:DK }}>
                <span aria-hidden="true" style={{ width:56, height:56, borderRadius:16, backgroundColor:CAT_COLORS[i % CAT_COLORS.length], color:WH,
                  display:'flex', alignItems:'center', justifyContent:'center', fontSize:20, fontWeight:800 }}>{c.label.charAt(0)}</span>
                <span style={{ fontSize:12, fontWeight:600, textAlign:'center', lineHeight:1.2 }}>{c.label}</span>
              </button>
            ))}
          </nav>
        )}
      </header>

      <div className="soko-layout" style={{ maxWidth:1280, margin:'0 auto', paddingBottom:96 }}>
        {/* Desktop sort + region column (hidden on phones, see the style block). */}
        <aside className="soko-side" aria-label={t('search.search_by_type')}>
          {SORT_OPTIONS.map(o => (
            <button type="button" key={o.key} data-testid={`soko-side-sort-${o.key}`} aria-pressed={sortKey === o.key}
              onClick={() => setSortKey(sortKey === o.key ? null : o.key)} style={chip(sortKey === o.key)}>{o.label}</button>
          ))}
          <span aria-hidden="true" style={{ height:1, background:LINE, margin:'6px 0' }} />
          {FEED_KINDS.map(k => (
            <button type="button" key={k.key} data-testid={`soko-side-kind-${k.key}`} aria-pressed={feedKind === k.key}
              onClick={() => setFeedKind(k.key)} style={chip(feedKind === k.key)}>{t(`search.${k.label}`)}</button>
          ))}
          <button type="button" data-testid="soko-side-verified" aria-pressed={verifiedOnly}
            onClick={() => setVerifiedOnly(v => !v)} style={chip(verifiedOnly)}>{t('search.soko_verified_only')}</button>
          <span aria-hidden="true" style={{ height:1, background:LINE, margin:'6px 0' }} />
          {REGION_OPTIONS.map(r => (
            <button type="button" key={r} data-testid={`soko-side-region-${r}`} aria-pressed={regionKey === r}
              onClick={() => setRegionKey(regionKey === r ? null : r)} style={chip(regionKey === r)}>{r}</button>
          ))}
        </aside>
        <div className="soko-main" style={{ minWidth:0 }}>

        {/* ── SEARCH RESULTS ── */}
        {searched && (
          <>
            <div data-testid="soko-filters" className="soko-filter-row" style={{ display:'flex', gap:8, overflowX:'auto', scrollbarWidth:'none', padding:'10px 16px' }}>
              {SORT_OPTIONS.map(o => (
                <button type="button" key={o.key} data-testid={`soko-sort-${o.key}`} aria-pressed={sortKey === o.key}
                  onClick={() => setSortKey(sortKey === o.key ? null : o.key)} style={chip(sortKey === o.key)}>{o.label}</button>
              ))}
              <span aria-hidden="true" style={{ width:1, flexShrink:0, background:LINE, margin:'4px 4px' }} />
              {REGION_OPTIONS.map(r => (
                <button type="button" key={r} data-testid={`soko-region-${r}`} aria-pressed={regionKey === r}
                  onClick={() => setRegionKey(regionKey === r ? null : r)} style={chip(regionKey === r)}>{r}</button>
              ))}
            </div>
            <div role="tablist" style={{ display:'flex', borderBottom:`1px solid ${LINE}`, overflowX:'auto', scrollbarWidth:'none', padding:'0 8px' }}>
              {TABS.map(tabItem => {
                const on = tab === tabItem.key;
                const n = tabItem.key !== 'all' ? tabItems[tabItem.key]?.length : 0;
                return (
                  <button type="button" role="tab" aria-selected={on} key={tabItem.key} onClick={() => setTab(tabItem.key)}
                    style={{ position:'relative', height:48, padding:'0 12px', border:'none', background:'none', cursor:'pointer', fontFamily:'inherit',
                      fontSize:15, fontWeight: on ? 700 : 500, whiteSpace:'nowrap', color: on ? DK : GR }}>
                    {tabItem.label}{n > 0 ? ` ${n}` : ''}
                    {on && <span style={{ position:'absolute', left:12, right:12, bottom:0, height:4, borderRadius:2, backgroundColor:B }} />}
                  </button>
                );
              })}
            </div>

            <div style={{ padding:16 }}>
              {/* AI summary: a short explanation of what was found, plus follow-ups.
                  Never blocks the results, which render as soon as they're back. */}
              {(aiExplaining || aiSummary) && (
                <div style={{ display:'flex', gap:10, border:`1px solid ${LINE}`, borderRadius:16, padding:'12px 14px', marginBottom:16 }}>
                  <Icon d={I.spark} size={18} color={B} />
                  <div style={{ flex:1, minWidth:0 }}>
                    {!aiSummary ? (
                      <div style={{ fontSize:14, color:GR, display:'flex', alignItems:'center', gap:8 }}>
                        <Spinner size={14} color={B} />{t('search.ai_thinking')}
                      </div>
                    ) : (
                      <>
                        <div style={{ fontSize:15, color:DK, lineHeight:1.5 }}>{aiSummary}</div>
                        {aiSuggestions.length > 0 && (
                          <div style={{ display:'flex', gap:6, flexWrap:'wrap', marginTop:10 }}>
                            {aiSuggestions.map(s => (
                              <button type="button" key={s} onClick={() => { setQuery(s); handleSearch(s); }}
                                style={{ fontSize:13, fontWeight:600, color:B, backgroundColor:WH, border:'1px solid #bfdbfe',
                                  borderRadius:100, padding:'6px 12px', cursor:'pointer', fontFamily:'inherit' }}>{s}</button>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}
              {loading ? (
                <>
                  <div role="status" style={{ fontSize:14, color:GR, marginBottom:14, display:'flex', alignItems:'center', gap:8 }}>
                    <Spinner size={16} color={B} />{t('search.searching', { query })}
                  </div>
                  <SkeletonGrid count={6} />
                </>
              ) : transportNeedsCities ? (
                <EmptyState icon={I.truck} title={t('search.transport_needs_cities_title')} desc={t('search.transport_needs_cities_desc')} />
              ) : hubNeedsCity ? (
                <EmptyState icon={I.office} title={t('search.hub_needs_city_title')} desc={t('search.hub_needs_city_desc')} />
              ) : businessNeedsBrand ? (
                <EmptyState title={t('search.business_needs_brand_title')} desc={t('search.business_needs_brand_desc')} />
              ) : total === 0 ? (
                <EmptyState title={t('search.no_results_title', { query })} desc={t('search.no_results_desc')}>
                  <button type="button" onClick={() => { setSearched(false); setQuery(''); }}
                    style={{ marginTop:12, height:44, padding:'0 22px', borderRadius:22, border:'none', backgroundColor:DK, color:WH,
                      fontSize:15, fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>
                    {t('search.back_discover_button')}
                  </button>
                </EmptyState>
              ) : (
                <>
                  <div style={{ fontSize:14, color:GR, marginBottom:14 }}>{t('search.results_count', { count: total, query })}</div>
                  <div style={grid}>
                    {(tab === 'all' ? tabItems.all : tabItems[tab]).map((item) => {
                      if (item._type === 'community') return (
                        <button type="button" key={`community-${item.id}`} onClick={() => onNavigate(`Community-${item.id}`)} style={tile}>
                          <span style={{ fontSize:12, fontWeight:700, color:B }}>Jumuiya</span>
                          <span style={{ ...titleStyle, fontSize:16 }}>{item.name}</span>
                          {item.purpose && <span style={{ fontSize:13, color:GR }}>{item.purpose}</span>}
                          <span style={{ fontSize:12, color:GR }}>{Number(item.memberCount || 0)} wanachama · {item.joinPolicy === 'request' ? 'Kwa ombi' : 'Jiunge wazi'}</span>
                        </button>
                      );
                      if (item._type === 'community_post') return (
                        <button type="button" key={`community-post-${item.id}`} onClick={() => onNavigate(`Community-${item.communityId}`, { postId: item.id })} style={cardBtn}>
                          <span style={{ fontSize:12, fontWeight:700, color:B }}>Majadiliano · {item.communityName}</span>
                          <span style={titleStyle}>{item.title || item.body || 'Majadiliano'}</span>
                          {item.body && item.title && <span style={{ fontSize:13, color:GR }}>{item.body}</span>}
                        </button>
                      );
                      if (item._type === 'service') return <ServiceCard key={`s-${item.id}`} item={item} onNavigate={onNavigate} />;
                      if (item._type === 'moment') {
                        return (
                          <button type="button" key={`m-${item.id}`} onClick={() => onNavigate(item.intentRef?.destination || 'Home', { momentId: item.id })} style={cardBtn}>
                            <Photo src={item.imageUrl} />
                            <span style={{ fontSize:12, fontWeight:700, color:B }}>Moment</span>
                            <span style={titleStyle}>{item.title || item.body || 'Moment'}</span>
                            {item.locationLabel && <span style={{ fontSize:12, color:GR }}>{item.locationLabel}</span>}
                          </button>
                        );
                      }
                      if (item._type === 'transport_route') {
                        return (
                          <button type="button" key={`tr-${item.id}`} onClick={() => onNavigate(isLoggedIn ? 'SendShipment' : 'PublicLogin')} style={tile}>
                            <span style={{ display:'flex', alignItems:'center', gap:6, fontSize:12, fontWeight:700, color:B }}><Icon d={I.truck} size={14} color={B} />Njia</span>
                            <span style={{ fontSize:15, fontWeight:800 }}>{item.originCity || item.coverageCity || item.loopStops?.[0] || 'Njia'} → {item.destinationCity || item.loopStops?.[item.loopStops.length-1] || 'Mwisho'}</span>
                            <span style={{ fontSize:13, color:GR }}>Tuma mzigo kwa njia hii</span>
                          </button>
                        );
                      }
                      if (item._type === 'transport') return <TransportCard key={`t-${item.id}`} item={item} isLoggedIn={isLoggedIn} onNavigate={onNavigate} />;
                      if (item._type === 'hub') return <HubCard key={`h-${item.id}`} item={item} onNavigate={onNavigate} />;
                      if (item._type === 'profile') return <ProfileResultCard key={`pr-${item.id}`} item={item} onNavigate={onNavigate} />;
                      if (item._type === 'business') return <BusinessCard key={`b-${item.commerceProfileId}`} item={item} onNavigate={onNavigate} />;
                      if (item._type === 'product') return <ProductCard key={`p-${item.id}`} item={item} onNavigate={onNavigate} />;
                      return <ClassifiedCard key={`c-${item.id}`} item={item} onNavigate={onNavigate} isLoggedIn={isLoggedIn} />;
                    })}
                  </div>
                </>
              )}
            </div>
          </>
        )}

        {/* ── DISCOVER (no search yet) ── */}
        {!searched && (
          <>
            <section data-testid="soko-hero" style={{ margin:'12px 16px 0', borderRadius:16, background:'linear-gradient(120deg,#1e3a8a,#1d4ed8 60%,#3b82f6)', color:WH, padding:'22px 20px' }}>
              <div style={{ fontSize:22, fontWeight:800, lineHeight:1.2 }}>{t('search.soko_hero_title')}</div>
              <div style={{ fontSize:14, opacity:0.92, marginTop:6 }}>{t('search.soko_hero_sub')}</div>
              <button type="button" onClick={() => setSellOpen(true)}
                style={{ marginTop:14, height:38, padding:'0 16px', borderRadius:19, border:'none', background:WH, color:B, fontSize:14, fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>
                {t('search.soko_hero_cta')}
              </button>
            </section>
            {/* Owner 2026-12-02: this row is Start selling (the contacts invite page, InviteFriends, is kept as it was). */}
            <button type="button" data-testid="soko-start-selling-row"
              onClick={() => { window.scrollTo?.({ top: 0, behavior: 'smooth' }); setSellOpen(true); }}
              style={{ display:'block', margin:'0 0 14px', padding:0, border:'none', background:'none', color:B, fontSize:14, fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>
              {t('search.start_selling')} →
            </button>
            {/* Owner 2026-11-30: Soko is one mixed feed (classifieds, products, services) that keeps loading as you scroll. */}
            {loadingFeat ? (
              <Section title={t('search.new_products_title')}>
                <SkeletonGrid count={4} />
              </Section>
            ) : feedItems.length > 0 ? (
              <>
                {nearItems.length > 0 && (
                  <Section title={t('search.near_you_title')} sub={regionKey} hscroll>
                    {nearItems.map(item => item._type === 'product'
                      ? <div key={`np-${item.id}`} style={{ minWidth:160, width:160 }}><ProductCard item={item} onNavigate={onNavigate} /></div>
                      : item._type === 'service'
                        ? <div key={`ns-${item.id}`} style={{ minWidth:160, width:160 }}><ServiceCard item={item} onNavigate={onNavigate} /></div>
                        : <div key={`nc-${item.id}`} style={{ minWidth:160, width:160 }}><ClassifiedCard item={item} onNavigate={onNavigate} isLoggedIn={isLoggedIn} /></div>)}
                  </Section>
                )}

                <Section title={t('search.soko_feed_title')} sub={t('search.new_products_sub')}>
                  <div role="group" aria-label={t('search.soko_feed_title')} style={{ display:'flex', gap:8, overflowX:'auto', scrollbarWidth:'none', marginBottom:12 }}>
                    {FEED_KINDS.map(k => (
                      <button type="button" key={k.key} data-testid={`soko-feed-${k.key}`} aria-pressed={feedKind === k.key}
                        onClick={() => setFeedKind(k.key)} style={chip(feedKind === k.key)}>{t(`search.${k.label}`)}</button>
                    ))}
                  </div>
                  <div style={grid}>
                    {visibleFeed.slice(0, Math.min(8, feedVisible)).map((item) => item._type === 'product'
                    ? <ProductCard key={`p-${item.id}`} item={item} onNavigate={onNavigate} />
                    : item._type === 'service'
                      ? <ServiceCard key={`s-${item.id}`} item={item} onNavigate={onNavigate} />
                      : <ClassifiedCard key={`c-${item.id}`} item={item} onNavigate={onNavigate} isLoggedIn={isLoggedIn} />)}
                  </div>
                </Section>

                {sellers.length > 0 && (
                  <Section title={t('search.businesses_title')} sub={t('search.businesses_sub')}
                    action={t('search.see_all')} onAction={() => onNavigate('Stores')} hscroll>
                    {sellers.map(s => (
                      <SellerCard key={s.id||s.userId} seller={s} onNavigate={onNavigate} isLoggedIn={isLoggedIn} />
                    ))}
                  </Section>
                )}

                {feedVisible > 8 && (
                  <div style={{ ...grid, marginTop: 16 }}>
                    {visibleFeed.slice(8, feedVisible).map((item) => item._type === 'product'
                    ? <ProductCard key={`p-${item.id}`} item={item} onNavigate={onNavigate} />
                    : item._type === 'service'
                      ? <ServiceCard key={`s-${item.id}`} item={item} onNavigate={onNavigate} />
                      : <ClassifiedCard key={`c-${item.id}`} item={item} onNavigate={onNavigate} isLoggedIn={isLoggedIn} />)}
                  </div>
                )}
                <div ref={feedSentinel} aria-hidden="true" style={{ height: 1 }} />
                {feedBusy && <div style={{ textAlign: 'center', padding: '16px 0', color: GR, fontSize: 14 }}>Inapakia zaidi…</div>}
              </>
            ) : null}

            {!loadingFeat && feedItems.length === 0 && sellers.length === 0 && (
              <EmptyState title={t('search.discover_empty_title')} desc={t('search.discover_empty_desc')} />
            )}
          </>
        )}
        </div>
      </div>

      <style>{`
        ::-webkit-scrollbar { display:none }
        .soko-side { display:none }
        @media (min-width:1024px) {
          .soko-layout { display:grid; grid-template-columns:220px minmax(0,1fr); gap:24px; padding:0 24px; box-sizing:border-box }
          .soko-side { display:flex; flex-direction:column; align-items:stretch; gap:8px; position:sticky; top:120px; align-self:start }
          .soko-filter-row { display:none !important }
        }
      `}</style>
    </div>
  );
};

export default Search;
