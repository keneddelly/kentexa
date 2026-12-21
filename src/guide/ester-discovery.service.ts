import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AiSearchParserService } from '../ai/ai-search-parser.service';
import { GuideAnswer, GuideRecommendationCard } from './guide-answer';
import { UnifiedSearchService } from '../search/unified-search.service';
import { ProductsService } from '../products/products.service';
import { ClassifiedsService } from '../classifieds/classifieds.service';
import { ServicesService } from '../services/services.service';
import { AiCategorySuggestionService } from '../ai/ai-category-suggestion.service';
import { CommerceProfilesService } from '../commerce-profiles/commerce-profiles.service';

type Language = 'sw' | 'en' | 'fr';
type DiscoveryType = 'product' | 'classified' | 'service' | 'profile' | 'moment' | 'transport_route' | 'series' | 'article';

@Injectable()
export class EsterDiscoveryService {
  constructor(
    private readonly parser: AiSearchParserService,
    private readonly unifiedSearch: UnifiedSearchService,
    private readonly products: ProductsService,
    private readonly classifieds: ClassifiedsService,
    private readonly services: ServicesService,
    private readonly db: DataSource,
    private readonly categorySuggestion: AiCategorySuggestionService,
    private readonly commerceProfiles: CommerceProfilesService,
  ) {}

  private languageOf(value: string): Language {
    const q = value.toLowerCase();
    if (/\b(acheter|cherche|recherche|besoin|produit|service|annonce|caméra|maison|trouver)\b/.test(q)) return 'fr';
    if (/\b(i need|looking for|find|search|buy|purchase|recommend|camera|security|product|service|classified|listing|near me|home|voice|recorder|dictaphone|audio|scanner|microphone|speaker|tablet|laptop|phone|computer|person|people|business|moment|post|route|transport|from|to|series|article|articles|reading|read|best|popular|trending|hot)\b/.test(q)) return 'en';
    return 'sw';
  }

  private isDiscoveryRequest(question: string): boolean {
    const q = question.toLowerCase().trim();
    if (!q) return false;
    if (/(i need|i want|looking for|searching for|find me|find|search for|search|recommend|suggest|buy|purchase|where can i get|nahitaji|nataka|natafuta|ninunue|unanishauri|nisaidie kupata|nunua|tafuta|acheter|je cherche|j'ai besoin|trouver|recommander)/i.test(q)) return true;
    const words = q.split(/\s+/).filter(Boolean);
    if (words.length === 0 || words.length > 6) return false;
    if (/^(what|why|when|who|how|is|are|does|do|can|tell me|explain)\b/i.test(q)) return false;
    if (/^(hi|hello|hey|mambo|habari|thanks|thank you|asante|sawa|okay|ok|good morning|good afternoon|good evening)\b/i.test(q)) return false;
    return true;
  }

  /**
   * Deterministic safety net for the parser's documented "all" fallback.
   * Common, unambiguous customer phrases still need a domain when the AI
   * search parser is unavailable; otherwise category-aware discovery is
   * silently bypassed.
   */
  private fallbackDomain(question: string): string {
    // Match customer intent, not only catalogue nouns. Seller/provider wording
    // must win over the product name: "wauzaji wa kamera" asks for businesses,
    // while "nataka kamera" asks for a product.
    const q = question.toLowerCase().normalize('NFKC')
      .replace(/[’']/g, "'").replace(/[^\\p{L}\\p{N}]+/gu, ' ').replace(/\\s+/g, ' ').trim();
    const has = (pattern: RegExp) => pattern.test(q);

    if (has(/\\b(wauzaji|muuzaji|supplier|suppliers|vendor|vendors|seller|sellers|store|stores|shop|shops|duka|maduka|kampuni|company|companies|business|businesses|biashara|dealer|dealers|distributor|distributors)\\b/)) return 'business';
    if (has(/\\b(used|second hand|mtumba|vilivyotumika|pre owned)\\b/)) return 'classified';
    if (has(/\\b(fundi|mafundi|mtoa huduma|watoa huduma|huduma|service provider|service providers|electrician|plumber|plumbing|technician|technicians|tutor|teacher|cleaner|cleaning|repairer|photographer|caterer|mechanic|mechanics|installer|installation|salon|barber)\\b/)) return 'service';
    if (has(/\\b(camera|kamera|simu|phone|smartphone|voice recorder|recorder|kinasa sauti|laptop|computer|charger|chaja|gps tracker|printer|tablet)\\b/)) return 'product';
    return 'all';
  }

  private plain(value: unknown): string {
    if (value == null) return '';
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map((v) => typeof v === 'string' ? v : '').filter(Boolean).join(', ');
    if (typeof value === 'object') return Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v != null && ['string', 'number', 'boolean'].includes(typeof v))
      .map(([k, v]) => `${k}: ${String(v)}`).join(', ');
    return String(value);
  }

  private card(type: DiscoveryType, row: any, language: Language): GuideRecommendationCard {
    const id = Number(row.id);
    const title = String(
      row.name || row.title || row.displayName || row.businessName ||
      row.content || row.caption || row.routeName ||
      (type === 'profile' ? 'Kentexa profile' : type === 'moment' ? 'Kentexa Moment' : type === 'transport_route' ? 'Transport route' : type === 'series' ? 'Mfululizo' : type === 'article' ? 'Makala' : 'Kentexa listing'),
    ).replace(/\s+/g, ' ').trim().slice(0, 140);
    const facts: string[] = [];
    const featureText = this.plain(row.features);
    if (featureText) facts.push(...featureText.split(/[,;|]/).map((v) => v.trim()).filter(Boolean));
    const specsText = this.plain(row.specs);
    if (specsText) facts.push(...specsText.split(/[,;|]/).map((v) => v.trim()).filter(Boolean));
    if (!facts.length && row.description) facts.push(String(row.description).replace(/\s+/g, ' ').slice(0, 180));
    if (!facts.length && type === 'moment' && (row.text || row.body)) facts.push(String(row.text || row.body).replace(/\s+/g, ' ').slice(0, 180));
    if (!facts.length && type === 'series') {
      facts.push(`Sehemu: ${Number(row.episodes || 0)}`, `Wafuasi: ${Number(row.followers || 0)}`, `Wasomaji: ${Number(row.views || 0)}`);
    }
    if (!facts.length && type === 'article' && row.body) facts.push(String(row.body).replace(/\s+/g, ' ').slice(0, 180));
    if (!facts.length && type === 'transport_route') {
      const route = [row.fromCity || row.origin || row.fromLocation, row.toCity || row.destination || row.toLocation].filter(Boolean).join(' → ');
      if (route) facts.push(route);
    }
    const uniqueFacts = [...new Set(facts)].filter((v) => v.length > 2).slice(0, 3);
    const seller = row.commerceProfile?.displayName || row.seller?.storeName || row.seller?.name
      || row.provider?.commerceProfile?.displayName || row.provider?.storeName || row.provider?.name
      || (type === 'profile' ? row.displayName || row.businessName || row.name : null)
      || (type === 'series' || type === 'article' ? row.publisher : null);
    const priceValue = type === 'product' ? (row.displayPrice ?? row.basePrice) : row.price;
    const price = priceValue == null || !Number.isFinite(Number(priceValue)) ? null : Number(priceValue);
    const location = row.location || row.coverageCity || row.seller?.businessLocation || row.city || null;
    const destination = row.intentRef?.destination || (
      type === 'product' ? `ProductDetail-${id}` :
      type === 'classified' ? `ClassifiedDetail-${id}` :
      type === 'service' ? `ServiceDetail-${id}` :
      type === 'profile' ? `CommerceProfile-${Number(row.ownerId || row.userId || id)}` :
      type === 'moment' ? 'Home' :
      type === 'series' ? `Series-${id}` :
      type === 'article' ? `PostDetail-${id}` : 'Search'
    );
    const why = uniqueFacts.length
      ? ({ sw: `Imechaguliwa kwa sababu taarifa inasema: ${uniqueFacts.join('; ')}.`, en: `Selected because the available details say: ${uniqueFacts.join('; ')}.`, fr: `Sélectionné selon les informations disponibles : ${uniqueFacts.join('; ')}.` }[language])
      : ({ sw: 'Inaweza kuendana na unachotafuta. Fungua ili uthibitishe maelezo.', en: 'This may match what you need. Open it to check the details.', fr: 'Cela peut correspondre à votre recherche. Ouvrez pour vérifier les détails.' }[language]);
    return {
      id, type, title,
      imageUrl: row.images?.[0] || row.imageUrl || row.image || row.photoUrl || row.coverImage || row.coverUrl || null,
      price, currency: 'TZS',
      sellerName: seller ? String(seller) : null,
      // CommerceProfile routes are keyed by owner user ID; the exact profile
      // identity must travel separately so a multi-profile owner opens the right shop.
      sellerDestination: ['product', 'classified', 'service', 'profile'].includes(type)
        && Number(row.commerceProfile?.id || (type === 'profile' ? row.id : 0)) > 0
        && Number(row.commerceProfile?.ownerId || row.seller?.id || row.provider?.userId || row.sellerId || row.providerId || row.ownerId || row.userId) > 0
        ? `CommerceProfile-${Number(row.commerceProfile?.ownerId || row.seller?.id || row.provider?.userId || row.sellerId || row.providerId || row.ownerId || row.userId)}`
        : null,
      sellerCommerceProfileId: Number(row.commerceProfile?.id || (type === 'profile' ? row.id : 0)) > 0
        ? Number(row.commerceProfile?.id || row.id)
        : null,
      sellerViewLabel: ({ sw: 'Tembelea duka', en: 'Visit Store', fr: 'Visiter la boutique' }[language]),
      location: location ? String(location) : null,
      destination, why, facts: uniqueFacts,
      viewLabel: ({
        sw: type === 'profile' ? 'Fungua wasifu' : type === 'moment' ? 'Tazama Moment' : type === 'transport_route' ? 'Angalia njia' : type === 'series' ? 'Soma mfululizo' : type === 'article' ? 'Soma makala' : 'Fungua tangazo',
        en: type === 'profile' ? 'View profile' : type === 'moment' ? 'View Moment' : type === 'transport_route' ? 'View route' : type === 'series' ? 'Read series' : type === 'article' ? 'Read article' : 'View listing',
        fr: type === 'profile' ? 'Voir le profil' : type === 'moment' ? 'Voir le Moment' : type === 'transport_route' ? 'Voir l’itinéraire' : type === 'series' ? 'Lire la série' : type === 'article' ? 'Lire l’article' : 'Voir l’annonce',
      }[language]),
    };
  }

  /** Public, published reading content only. Database results are rechecked at request time. */
  private async contentResults(query: string): Promise<any[]> {
    // Remove generic recommendation wording so "recommend a hot series" returns
    // the most-read published content instead of searching literally for "hot series".
    const focusedQuery = String(query || '').toLowerCase()
      .replace(/\b(recommend|recommendation|suggest|show|find|hot|best|popular|trending|series|mfululizo|article|articles|makala|reading|read|please|me|a|an|the|about|for|to)\b/g, ' ')
      .replace(/\s+/g, ' ').trim().slice(0, 160);
    const term = focusedQuery ? `%${focusedQuery}%` : '%';
    const [series, articles] = await Promise.all([
      this.db.query(
        `SELECT s.id, s.title, s.description, s."coverUrl" AS "imageUrl",
                COALESCE(cp."displayName", u.name, 'Kentexa') AS publisher,
                (SELECT COUNT(*)::int FROM public.content_series_episode e
                  JOIN public.business_feed_item x ON x.id = e."postId"
                 WHERE e."seriesId" = s.id AND x."isActive" = true
                   AND (x.visibility IS NULL OR x.visibility::text = 'public')) AS episodes,
                (SELECT COUNT(*)::int FROM public.content_series_follow sf WHERE sf."seriesId" = s.id) AS followers,
                (SELECT COALESCE(SUM(x."viewCount"), 0)::int FROM public.content_series_episode e
                  JOIN public.business_feed_item x ON x.id = e."postId"
                 WHERE e."seriesId" = s.id AND x."isActive" = true
                   AND (x.visibility IS NULL OR x.visibility::text = 'public')) AS views
           FROM public.content_series s
           LEFT JOIN public.commerce_profile cp ON cp.id = s."commerceProfileId"
           LEFT JOIN public."user" u ON u.id = s."ownerUserId"
          WHERE s.status = 'published'
            AND (s.title ILIKE $1 OR COALESCE(s.description, '') ILIKE $1
              OR EXISTS (
                SELECT 1 FROM public.content_series_episode e
                JOIN public.business_feed_item x ON x.id = e."postId"
                WHERE e."seriesId" = s.id AND x."isActive" = true
                  AND (x.visibility IS NULL OR x.visibility::text = 'public')
                  AND (x.title ILIKE $1 OR COALESCE(x.body, '') ILIKE $1)
              ))
          ORDER BY (SELECT COUNT(*) FROM public.content_series_follow sf WHERE sf."seriesId" = s.id) DESC,
                   (SELECT COALESCE(SUM(x."viewCount"), 0) FROM public.content_series_episode e
                     JOIN public.business_feed_item x ON x.id = e."postId" WHERE e."seriesId" = s.id) DESC,
                   s."publishedAt" DESC NULLS LAST
          LIMIT 6`,
        [term],
      ).catch(() => []),
      this.db.query(
        `SELECT f.id, f.title, f.body, f."imageUrl", f."viewCount",
                COALESCE(cp."displayName", u.name, 'Kentexa') AS publisher,
                f.topic
           FROM public.business_feed_item f
           LEFT JOIN public.commerce_profile cp ON cp.id = f."commerceProfileId"
           LEFT JOIN public."user" u ON u.id = f."businessId"
          WHERE f."isActive" = true AND f.intent::text = 'article'
            AND f.visibility::text = 'public'
            AND (f.title ILIKE $1 OR COALESCE(f.body, '') ILIKE $1 OR COALESCE(f.topic, '') ILIKE $1)
          ORDER BY f."viewCount" DESC, f."createdAt" DESC
          LIMIT 6`,
        [term],
      ).catch(() => []),
    ]);
    return [
      ...series.filter((r: any) => Number(r.episodes) > 0).map((r: any) => ({ ...r, _type: 'series' })),
      ...articles.map((r: any) => ({ ...r, _type: 'article' })),
    ];
  }

  async discover(question: string, viewerId = 0, force = false, intentDomain?: string): Promise<GuideAnswer | null> {
    if (!force && !this.isDiscoveryRequest(question)) return null;
    const language = this.languageOf(question);
    const parsed = await this.parser.parse(question).catch(() => null);
    const parsedDomain = intentDomain || parsed?.domain || 'all';
    const domain = parsedDomain === 'all' ? this.fallbackDomain(question) : parsedDomain;
    // Products and classifieds share Kentexa's existing listing taxonomy.
    // Services use their own real ServiceCategory enum and dedicated AI prompt.
    // Always classify the customer's original words, not parser keywords.
    const listingIntent = domain === 'product' || domain === 'classified'
      ? await this.categorySuggestion.suggest({ title: question }).catch(() => null)
      : null;
    const hasReliableListingCategory = !!listingIntent
      && listingIntent.confidence !== 'low'
      && !!String(listingIntent.category || '').trim();
    const serviceIntent = domain === 'service'
      ? await this.categorySuggestion.suggestService({ title: question }).catch(() => null)
      : null;
    const hasReliableServiceCategory = !!serviceIntent
      && serviceIntent.confidence !== 'low'
      && !!String(serviceIntent.category || '').trim();
    // Category classification needs the customer's original sentence, but
    // catalogue search must use the parser's focused keywords. Passing the
    // full conversational sentence ("Nahitaji fundi wa umeme", "I need a
    // camera") into the multi-term LIKE search makes filler words mandatory
    // matches and silently hides real listings.
    const query = String(parsed?.keywords || '').trim() || question;
    const filters = {
      minPrice: parsed?.minPrice ?? undefined,
      maxPrice: parsed?.maxPrice ?? undefined,
      location: parsed?.location ?? undefined,
      category: hasReliableListingCategory ? listingIntent!.category : (parsed?.category ?? undefined),
      subcategory: hasReliableListingCategory && listingIntent!.subcategory
        ? listingIntent!.subcategory
        : undefined,
    };
    const includeProducts = domain === 'all' || domain === 'product';
    const includeClassifieds = domain === 'all' || domain === 'classified';
    const includeServices = domain === 'all' || domain === 'service';
    const [productRows, classifiedRows, serviceResult, semanticRows, businessProfiles, contentRows] = await Promise.all([
      includeProducts ? this.products.search(query, filters).catch(() => []) : Promise.resolve([]),
      includeClassifieds ? this.classifieds.search(query, filters).catch(() => []) : Promise.resolve([]),
      includeServices ? this.services.browse({ q: query, city: filters.location, category: hasReliableServiceCategory ? serviceIntent!.category : undefined, subcategory: hasReliableServiceCategory ? serviceIntent!.subcategory || undefined : undefined, limit: 12 }).catch(() => ({ ads: [] })) : Promise.resolve({ ads: [] }),
      this.unifiedSearch.semanticSearch(query, viewerId).catch(() => []),
      domain === 'business'
        ? this.commerceProfiles.search(query, 30, filters.location).then((profiles) =>
            profiles.filter((profile) => profile.type === 'business').map((profile) => ({
              id: profile.id,
              ownerId: profile.ownerId,
              displayName: profile.displayName,
              username: profile.username,
              bio: profile.bio,
              description: profile.bio,
              category: profile.category,
              location: profile.location,
              photoUrl: profile.photoUrl,
              coverImage: profile.coverImage,
              isVerified: profile.isVerified,
              followersCount: profile.followersCount,
              commerceProfile: { id: profile.id, ownerId: profile.ownerId, displayName: profile.displayName },
              _type: 'profile',
            })))
          .catch(() => [])
        : Promise.resolve([]),
      this.contentResults(query),
    ]);
    const serviceRows: any[] = Array.isArray(serviceResult) ? serviceResult : (serviceResult as any)?.ads || [];
    const results = [
      ...productRows.map((row: any) => ({ ...row, _type: 'product' })),
      ...classifiedRows.map((row: any) => ({ ...row, _type: 'classified' })),
      ...serviceRows.map((row: any) => ({ ...row, _type: 'service' })),
      ...businessProfiles,
      ...semanticRows.filter((row: any) => {
        // Semantic search spans the whole marketplace. Keep each request in
        // its requested domain so a camera cannot leak into a used-car or
        // electrician recommendation.
        if (domain === 'product' || domain === 'classified') {
          if (row._type !== domain) return false;
          if (!hasReliableListingCategory) return true;
          return String(row.category || '').toLowerCase() === String(listingIntent!.category).toLowerCase()
            && (!listingIntent!.subcategory
              || String(row.subcategory || '').toLowerCase() === String(listingIntent!.subcategory).toLowerCase());
        }
        if (domain === 'service') {
          if (row._type !== 'service') return false;
          return !hasReliableServiceCategory
            || (String(row.category || '').toLowerCase() === String(serviceIntent!.category).toLowerCase()
              && (!serviceIntent!.subcategory
                || String(row.subcategory || '').toLowerCase() === String(serviceIntent!.subcategory).toLowerCase()));
        }
        if (domain === 'business') return row._type === 'profile' && row.type === 'business';
        if (domain === 'people') return row._type === 'profile';
        if (domain === 'transport' || domain === 'hub') return row._type === 'transport_route';
        if (domain === 'moment') return row._type === 'moment';
        return true;
      }),
      ...contentRows,
    ];
    const wantsSeries = /\b(series|mfululizo|episode|episodes|vipindi)\b/i.test(question);
    const wantsArticle = /\b(articles?|makala|reading)\b/i.test(question);
    const allowed = new Set<DiscoveryType>(
      domain === 'product' ? ['product'] :
      domain === 'classified' ? ['classified'] :
      domain === 'service' ? ['service'] :
      domain === 'transport' || domain === 'hub' ? ['transport_route'] :
      domain === 'people' || domain === 'business' ? ['profile'] :
      domain === 'moment' ? ['moment'] :
      (wantsSeries && !wantsArticle) ? ['series'] :
      (wantsArticle && !wantsSeries) ? ['article'] :
      ['product', 'classified', 'service', 'profile', 'moment', 'transport_route', 'series', 'article'],
    );
    const cards: GuideRecommendationCard[] = results
      .filter((row: any) => allowed.has(row._type) && ['product', 'classified', 'service', 'profile', 'moment', 'transport_route', 'series', 'article'].includes(row._type))
      .map((row: any) => this.card(row._type as DiscoveryType, row, language))
      .filter((item) => Number.isInteger(item.id) && item.id > 0 && item.title)
      .filter((item, index, all) => all.findIndex((candidate) => candidate.type === item.type && candidate.id === item.id) === index)
      .slice(0, 6);
    const text = cards.length
      ? ({
          sw: `Nimepata matokeo ${cards.length} yanayoweza kuendana na unachotafuta. Fungua matokeo kuona maelezo zaidi.`,
          en: `I found ${cards.length} Kentexa results that may match what you need. Open a result to see more details.`,
          fr: `J’ai trouvé ${cards.length} résultats Kentexa susceptibles de répondre à votre besoin. Ouvrez un résultat pour en savoir plus.`,
        }[language])
      : ({
          sw: 'Sijapata matokeo yanayolingana kwa sasa. Jaribu kueleza unachotafuta kwa maneno tofauti.',
          en: 'I could not find a matching result right now. Try describing what you need in different words.',
          fr: 'Je n’ai pas trouvé de résultat correspondant pour le moment. Essayez de décrire votre besoin autrement.',
        }[language]);
    return { answered: cards.length > 0, text, featureKeys: ['live_discovery'], recommendations: cards };
  }
}
