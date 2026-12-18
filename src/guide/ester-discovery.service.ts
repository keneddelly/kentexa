import { Injectable } from '@nestjs/common';
import { AiSearchParserService } from '../ai/ai-search-parser.service';
import { ProductsService } from '../products/products.service';
import { ClassifiedsService } from '../classifieds/classifieds.service';
import { ServicesService } from '../services/services.service';
import { GuideAnswer, GuideRecommendationCard } from './guide-answer';

type SearchDomain = 'product' | 'classified' | 'service' | 'all' | string;

@Injectable()
export class EsterDiscoveryService {
  constructor(
    private readonly parser: AiSearchParserService,
    private readonly products: ProductsService,
    private readonly classifieds: ClassifiedsService,
    private readonly services: ServicesService,
  ) {}

  private languageOf(value: string): 'sw' | 'en' | 'fr' {
    const q = value.toLowerCase();
    if (/\b(acheter|cherche|recherche|besoin|produit|service|annonce|caméra|maison|trouver)\b/.test(q)) return 'fr';
    if (/\b(i need|looking for|find|search|buy|purchase|recommend|camera|security|product|service|classified|listing|near me|home)\b/.test(q)) return 'en';
    return 'sw';
  }

  private isDiscoveryRequest(question: string): boolean {
    const q = question.toLowerCase();
    const item = /(camera|kamera|phone|simu|laptop|computer|tv|fridge|furniture|samani|car|gari|house|nyumba|land|kiwanja|property|cctv|plumber|fund[iy]|electrician|fundi|cleaning|usafi|service|huduma|classified|tangazo|second hand|used item|product|bidhaa)/i.test(q);
    // A person describing an item they want to SELL or advertise is asking
    // how to use Kentexa as a seller, not asking Ester to find that item.
    // Route those requests to the reviewed seller/classified lessons.
    const sellerIntent = /\b(i want to sell|i need to sell|sell my|selling my|list my|put .* up for sale|post (a classified|classified ad|an ad|an advert|a listing|my service)|publish (an ad|a listing|my service)|advertise (my|a|an)|nataka kutangaza|kutangaza huduma|weka huduma yangu|nataka kuuza|ninataka kuuza|nauza|kuuza bidhaa|kuuza kitu|weka tangazo|tangaza bidhaa|tangaza kitu|vendre mon|je veux vendre|mettre .* en vente|publier une annonce|publier mon service)\b/i.test(q);
    if (sellerIntent) return false;
    const intent = /(i need|i want|looking for|searching for|find me|find|search for|search|recommend|suggest|buy|purchase|where can i get|nahitaji|nataka|natafuta|ninunue|unanishauri|nisaidie kupata|acheter|je cherche|j'ai besoin|trouver|recommander)/i.test(q);
    // Short noun phrases are common search requests in chat ("camera",
    // "camera for home", "used iPhone"). Treat them as discovery unless
    // they are clearly asking an informational question.
    const words = q.trim().split(/\s+/).filter(Boolean);
    const shortSearch = words.length > 0 && words.length <= 6
      && !/^(what|why|when|who|how|is|are|does|do|can|tell me|explain)\b/i.test(q.trim());
    return item && (intent || shortSearch);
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

  private factsOf(row: any): string[] {
    const facts: string[] = [];
    const featureText = this.plain(row.features);
    if (featureText) facts.push(...featureText.split(/[,;|]/).map((v) => v.trim()).filter(Boolean));
    const specsText = this.plain(row.specs);
    if (specsText) facts.push(...specsText.split(/[,;|]/).map((v) => v.trim()).filter(Boolean));
    if (!facts.length && row.description) facts.push(String(row.description).replace(/\s+/g, ' ').slice(0, 180));
    return [...new Set(facts)].filter((v) => v.length > 2).slice(0, 3);
  }

  private card(type: 'product' | 'classified' | 'service', row: any, language: 'sw' | 'en' | 'fr'): GuideRecommendationCard {
    const title = String(row.name || row.title || 'Kentexa listing').trim();
    const id = Number(row.id);
    const facts = this.factsOf(row);
    const seller = row.commerceProfile?.displayName || row.seller?.storeName || row.seller?.name
      || row.provider?.commerceProfile?.displayName || row.provider?.storeName || row.provider?.name || null;
    const priceValue = type === 'product' ? (row.displayPrice ?? row.basePrice) : row.price;
    const price = priceValue == null || !Number.isFinite(Number(priceValue)) ? null : Number(priceValue);
    const location = row.location || row.coverageCity || row.seller?.businessLocation || null;
    const why = facts.length
      ? ({ sw: `Imechaguliwa kwa sababu maelezo ya tangazo yanaonyesha: ${facts.join('; ')}.`, en: `Selected because the listing states: ${facts.join('; ')}.`, fr: `Sélectionné car l’annonce indique : ${facts.join('; ')}.` }[language])
      : ({ sw: 'Inalingana na maneno uliyotafuta. Fungua tangazo kuthibitisha vipimo na maelezo kabla ya kununua.', en: 'It matches your search terms. Open the listing to verify its specifications and details before buying.', fr: 'Cette annonce correspond à votre recherche. Consultez ses caractéristiques avant l’achat.' }[language]);
    return {
      id, type, title,
      imageUrl: row.images?.[0] || row.imageUrl || row.image || null,
      price, currency: 'TZS',
      sellerName: seller ? String(seller) : null,
      location: location ? String(location) : null,
      destination: `${type === 'product' ? 'ProductDetail' : type === 'classified' ? 'ClassifiedDetail' : 'ServiceDetail'}-${id}`,
      why, facts,
      viewLabel: ({ sw: 'Fungua tangazo', en: 'View listing', fr: 'Voir l’annonce' }[language]),
    };
  }

  private matchScore(card: GuideRecommendationCard, question: string): number {
    const terms = question.toLowerCase().split(/[^a-z0-9]+/).filter((term) => term.length > 2 && !['the', 'for', 'and', 'with', 'need', 'want', 'looking', 'home', 'please'].includes(term));
    const haystack = [card.title, ...card.facts].join(' ').toLowerCase();
    return terms.reduce((score, term) => score + (haystack.includes(term) ? 1 : 0), 0);
  }

  async discover(question: string): Promise<GuideAnswer | null> {
    if (!this.isDiscoveryRequest(question)) return null;
    const language = this.languageOf(question);
    const parsed = await this.parser.parse(question).catch(() => null);
    const domain = (parsed?.domain || 'all') as SearchDomain;
    const query = String(parsed?.keywords || question).trim() || question;
    const filters = {
      minPrice: parsed?.minPrice ?? undefined,
      maxPrice: parsed?.maxPrice ?? undefined,
      location: parsed?.location ?? undefined,
      category: parsed?.category ?? undefined,
    };
    const includeProducts = domain === 'all' || domain === 'product';
    const includeClassifieds = domain === 'all' || domain === 'classified';
    const includeServices = domain === 'all' || domain === 'service';
    const settled = await Promise.allSettled([
      includeProducts ? this.products.search(query, filters) : Promise.resolve([]),
      includeClassifieds ? this.classifieds.search(query, filters) : Promise.resolve([]),
      includeServices ? this.services.browse({ q: query, city: filters.location, limit: 12 }) : Promise.resolve({ ads: [] }),
    ]);
    const products: any[] = settled[0].status === 'fulfilled' ? settled[0].value as any[] : [];
    const classifieds: any[] = settled[1].status === 'fulfilled' ? settled[1].value as any[] : [];
    const serviceResult: any = settled[2].status === 'fulfilled' ? settled[2].value : { ads: [] };
    const services = Array.isArray(serviceResult) ? serviceResult : serviceResult?.ads || [];
    const cards: GuideRecommendationCard[] = [
      ...products.map((row: any) => this.card('product', row, language)),
      ...classifieds.map((row: any) => this.card('classified', row, language)),
      ...services.map((row: any) => this.card('service', row, language)),
    ].filter((item) => Number.isInteger(item.id) && item.id > 0 && item.title)
      .sort((a, b) => this.matchScore(b, question) - this.matchScore(a, question))
      .slice(0, 6);
    const text = cards.length
      ? ({
          sw: `Nimepata matangazo ${cards.length} yanayoweza kuendana na unachotafuta. Nimechagua kwa kutumia taarifa zilizowekwa na wauzaji au watoa huduma; linganisha maelezo kabla ya kuamua.`,
          en: `I found ${cards.length} Kentexa listings that may match what you need. The reasons below use information supplied in the listings; compare the details before deciding.`,
          fr: `J’ai trouvé ${cards.length} annonces Kentexa susceptibles de répondre à votre besoin. Les raisons ci-dessous proviennent des informations des annonces ; comparez les détails avant de choisir.`,
        }[language])
      : ({
          sw: 'Sijapata tangazo linalolingana kwa sasa. Jaribu kueleza aina au jina la bidhaa, huduma au tangazo unalotafuta kwa maneno tofauti.',
          en: 'I could not find a matching listing right now. Try describing the product, service, or classified item in a different way.',
          fr: 'Je n’ai pas trouvé d’annonce correspondante pour le moment. Essayez de décrire le produit, le service ou l’article recherché autrement.',
        }[language]);
    return { answered: cards.length > 0, text, featureKeys: ['live_discovery'], recommendations: cards };
  }
}
