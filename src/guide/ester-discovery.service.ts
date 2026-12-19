import { Injectable } from '@nestjs/common';
import { AiSearchParserService } from '../ai/ai-search-parser.service';
import { GuideAnswer, GuideRecommendationCard } from './guide-answer';
import { UnifiedSearchService } from '../search/unified-search.service';
import { ProductsService } from '../products/products.service';
import { ClassifiedsService } from '../classifieds/classifieds.service';
import { ServicesService } from '../services/services.service';

type Language = 'sw' | 'en' | 'fr';
type DiscoveryType = 'product' | 'classified' | 'service' | 'profile' | 'moment' | 'transport_route';

@Injectable()
export class EsterDiscoveryService {
  constructor(
    private readonly parser: AiSearchParserService,
    private readonly unifiedSearch: UnifiedSearchService,
    private readonly products: ProductsService,
    private readonly classifieds: ClassifiedsService,
    private readonly services: ServicesService,
  ) {}

  private languageOf(value: string): Language {
    const q = value.toLowerCase();
    if (/\b(acheter|cherche|recherche|besoin|produit|service|annonce|caméra|maison|trouver)\b/.test(q)) return 'fr';
    if (/\b(i need|looking for|find|search|buy|purchase|recommend|camera|security|product|service|classified|listing|near me|home|voice|recorder|dictaphone|audio|scanner|microphone|speaker|tablet|laptop|phone|computer|person|people|business|moment|post|route|transport|from|to)\b/.test(q)) return 'en';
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
      (type === 'profile' ? 'Kentexa profile' : type === 'moment' ? 'Kentexa Moment' : type === 'transport_route' ? 'Transport route' : 'Kentexa listing'),
    ).replace(/\s+/g, ' ').trim().slice(0, 140);
    const facts: string[] = [];
    const featureText = this.plain(row.features);
    if (featureText) facts.push(...featureText.split(/[,;|]/).map((v) => v.trim()).filter(Boolean));
    const specsText = this.plain(row.specs);
    if (specsText) facts.push(...specsText.split(/[,;|]/).map((v) => v.trim()).filter(Boolean));
    if (!facts.length && row.description) facts.push(String(row.description).replace(/\s+/g, ' ').slice(0, 180));
    if (!facts.length && type === 'moment' && (row.text || row.body)) facts.push(String(row.text || row.body).replace(/\s+/g, ' ').slice(0, 180));
    if (!facts.length && type === 'transport_route') {
      const route = [row.fromCity || row.origin || row.fromLocation, row.toCity || row.destination || row.toLocation].filter(Boolean).join(' → ');
      if (route) facts.push(route);
    }
    const uniqueFacts = [...new Set(facts)].filter((v) => v.length > 2).slice(0, 3);
    const seller = row.commerceProfile?.displayName || row.seller?.storeName || row.seller?.name
      || row.provider?.commerceProfile?.displayName || row.provider?.storeName || row.provider?.name
      || (type === 'profile' ? row.displayName || row.businessName || row.name : null);
    const priceValue = type === 'product' ? (row.displayPrice ?? row.basePrice) : row.price;
    const price = priceValue == null || !Number.isFinite(Number(priceValue)) ? null : Number(priceValue);
    const location = row.location || row.coverageCity || row.seller?.businessLocation || row.city || null;
    const destination = row.intentRef?.destination || (
      type === 'product' ? `ProductDetail-${id}` :
      type === 'classified' ? `ClassifiedDetail-${id}` :
      type === 'service' ? `ServiceDetail-${id}` :
      type === 'profile' ? `CommerceProfile-${Number(row.ownerId || row.userId || id)}` :
      type === 'moment' ? 'Home' : 'Search'
    );
    const why = uniqueFacts.length
      ? ({ sw: `Imechaguliwa kwa sababu taarifa inasema: ${uniqueFacts.join('; ')}.`, en: `Selected because the available details say: ${uniqueFacts.join('; ')}.`, fr: `Sélectionné selon les informations disponibles : ${uniqueFacts.join('; ')}.` }[language])
      : ({ sw: 'Inaweza kuendana na unachotafuta. Fungua ili uthibitishe maelezo.', en: 'This may match what you need. Open it to check the details.', fr: 'Cela peut correspondre à votre recherche. Ouvrez pour vérifier les détails.' }[language]);
    return {
      id, type, title,
      imageUrl: row.images?.[0] || row.imageUrl || row.image || row.coverImage || null,
      price, currency: 'TZS',
      sellerName: seller ? String(seller) : null,
      location: location ? String(location) : null,
      destination, why, facts: uniqueFacts,
      viewLabel: ({
        sw: type === 'profile' ? 'Fungua wasifu' : type === 'moment' ? 'Tazama Moment' : type === 'transport_route' ? 'Angalia njia' : 'Fungua tangazo',
        en: type === 'profile' ? 'View profile' : type === 'moment' ? 'View Moment' : type === 'transport_route' ? 'View route' : 'View listing',
        fr: type === 'profile' ? 'Voir le profil' : type === 'moment' ? 'Voir le Moment' : type === 'transport_route' ? 'Voir l’itinéraire' : 'Voir l’annonce',
      }[language]),
    };
  }

  async discover(question: string, viewerId = 0): Promise<GuideAnswer | null> {
    if (!this.isDiscoveryRequest(question)) return null;
    const language = this.languageOf(question);
    const parsed = await this.parser.parse(question).catch(() => null);
    const query = String(parsed?.keywords || question).trim() || question;
    const domain = parsed?.domain || 'all';
    const filters = {
      minPrice: parsed?.minPrice ?? undefined,
      maxPrice: parsed?.maxPrice ?? undefined,
      location: parsed?.location ?? undefined,
      category: parsed?.category ?? undefined,
    };
    const includeProducts = domain === 'all' || domain === 'product';
    const includeClassifieds = domain === 'all' || domain === 'classified';
    const includeServices = domain === 'all' || domain === 'service';
    const [productRows, classifiedRows, serviceResult, semanticRows] = await Promise.all([
      includeProducts ? this.products.search(query, filters).catch(() => []) : Promise.resolve([]),
      includeClassifieds ? this.classifieds.search(query, filters).catch(() => []) : Promise.resolve([]),
      includeServices ? this.services.browse({ q: query, city: filters.location, limit: 12 }).catch(() => ({ ads: [] })) : Promise.resolve({ ads: [] }),
      this.unifiedSearch.semanticSearch(query, viewerId).catch(() => []),
    ]);
    const serviceRows: any[] = Array.isArray(serviceResult) ? serviceResult : (serviceResult as any)?.ads || [];
    const results = [
      ...productRows.map((row: any) => ({ ...row, _type: 'product' })),
      ...classifiedRows.map((row: any) => ({ ...row, _type: 'classified' })),
      ...serviceRows.map((row: any) => ({ ...row, _type: 'service' })),
      ...semanticRows,
    ];
    const allowed = new Set<DiscoveryType>(
      domain === 'product' ? ['product'] :
      domain === 'classified' ? ['classified'] :
      domain === 'service' ? ['service'] :
      domain === 'transport' || domain === 'hub' ? ['transport_route'] :
      domain === 'people' || domain === 'business' ? ['profile'] :
      domain === 'moment' ? ['moment'] :
      ['product', 'classified', 'service', 'profile', 'moment', 'transport_route'],
    );
    const cards: GuideRecommendationCard[] = results
      .filter((row: any) => allowed.has(row._type) && ['product', 'classified', 'service', 'profile', 'moment', 'transport_route'].includes(row._type))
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
