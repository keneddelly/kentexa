import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { answerFromKnowledge, answerFromKnowledgeIntent, GuideAnswer } from './guide-answer';
import { EsterDiscoveryService } from './ester-discovery.service';
import { EsterIntentService } from './ester-intent.service';
import { AiService } from '../ai/ai.service';
import { AiPromptTemplateService } from '../ai/ai-prompt-templates.service';
import { ProductsService } from '../products/products.service';
import type { SellerScope } from '../business/seller-scope.service';

const MAX_QUESTION = 500;
const INTERNAL_ACTION_PAGES = new Set([
  'CustomerProfile', 'MyProfile', 'Announcements', 'Home', 'Search', 'JumuiyaHome',
  'Workspace', 'MyBusinesses', 'MyServices', 'SellerDashboard', 'POS', 'Onboarding',
  'ProductDetail', 'ClassifiedDetail', 'ServiceDetail', 'CommerceProfile', 'PostDetail',
  'Community', 'Series', 'Topic', 'Tag',
]);

export interface EsterProactiveMessage {
  userId: number;
  kind: 'account' | 'announcement' | 'recommendation' | 'system';
  title: string;
  content: string;
  actionLabel?: string | null;
  actionPage?: string | null;
  actionParam?: string | null;
  actionUrl?: string | null;
  dedupeKey: string;
  sourceType: string;
  sourceId?: number | null;
}

@Injectable()
export class GuideService {
  constructor(
    private readonly db: DataSource,
    private readonly discovery: EsterDiscoveryService,
    private readonly intent: EsterIntentService,
    private readonly ai: AiService,
    private readonly prompts: AiPromptTemplateService,
    private readonly products: ProductsService,
  ) {}

  /**
   * Read-only seller listing audit. Product retrieval is delegated to the
   * existing ownership/profile/workspace-scoped ProductsService method.
   * Only customer-facing listing fields are returned; internal costs and
   * operational identifiers are deliberately excluded.
   */
  async getProductCoaching(sellerId: number, scope: SellerScope, productId?: number) {
    const products = await this.products.findMyProducts({ id: sellerId } as any, scope.commerceProfileId ?? undefined, scope);
    const selected = productId ? products.filter((product: any) => Number(product.id) === productId) : products;
    if (productId && selected.length === 0) {
      throw new BadRequestException('PRODUCT_NOT_FOUND_IN_ACTIVE_SELLER_CONTEXT');
    }
    const listings = selected.slice(0, 50).map((product: any) => {
      const images = Array.isArray(product.images) ? product.images : [];
      const description = String(product.description || '').trim();
      const title = String(product.name || '').trim();
      const category = String(product.category || '').trim();
      const price = Number(product.basePrice || 0);
      const findings: string[] = [];
      if (title.length < 12) findings.push('Make the product title more specific so buyers can identify it quickly.');
      if (description.length < 80) findings.push('Add a clearer description covering the product condition, key features and intended use.');
      if (!category || category.toLowerCase() === 'general') findings.push('Choose the closest accurate product category.');
      if (images.length === 0) findings.push('Add clear product photos from more than one useful angle.');
      if (!(price > 0)) findings.push('Add a valid selling price.');
      if (product.isActive === false || product.isAvailable === false) findings.push('This listing is not currently active and available to buyers.');
      if (product.stock === 0 && product.productType !== 'digital') findings.push('Stock is zero; update availability or stock before promoting the listing.');
      return {
        id: product.id,
        title,
        description,
        category,
        subcategory: product.subcategory || null,
        model: product.model || null,
        price,
        currency: 'TZS',
        imageCount: images.length,
        stock: Number(product.stock || 0),
        productType: product.productType || 'physical',
        isActive: Boolean(product.isActive),
        isAvailable: Boolean(product.isAvailable),
        findings,
        status: findings.length ? 'needs_attention' : 'looks_complete',
      };
    });
    return { count: listings.length, truncated: selected.length > listings.length, listings };
  }

  private async ensureThread(userId: number): Promise<void> {
    await this.db.query(
      `INSERT INTO public.ester_guide_thread (user_id)
       VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
      [userId],
    );
  }

  /** A signed-in user can read only their own persistent Ester thread. Opening it marks incoming messages read. */
  async getThread(userId: number) {
    await this.ensureThread(userId);
    await this.db.query(
      `UPDATE public.ester_guide_message SET read_at = now()
        WHERE user_id = $1 AND sender = 'ester' AND read_at IS NULL`,
      [userId],
    );
    const [thread] = await this.db.query(
      `SELECT reminders_enabled FROM public.ester_guide_thread WHERE user_id = $1`,
      [userId],
    );
    const messages = await this.db.query(
      `SELECT id, sender, content, answered, message_kind AS "kind",
              title, action_label AS "actionLabel", action_page AS "actionPage",
              action_param AS "actionParam", action_url AS "actionUrl", metadata,
              created_at AS "createdAt", read_at AS "readAt"
         FROM (
           SELECT id, sender, content, answered, message_kind, title, action_label,
                  action_page, action_param, action_url, metadata, created_at, read_at
             FROM public.ester_guide_message
            WHERE user_id = $1
            ORDER BY id DESC
            LIMIT 200
         ) recent
        ORDER BY id ASC`,
      [userId],
    );
    return { remindersEnabled: thread?.reminders_enabled !== false, messages, unreadCount: 0 };
  }

  /** Clear only the signed-in user's Ester conversation. */
  async clearThread(userId: number) {
    await this.ensureThread(userId);
    await this.db.query(
      `DELETE FROM public.ester_guide_message WHERE user_id = $1`,
      [userId],
    );
    return { cleared: true };
  }

  async getUnreadCount(userId: number) {
    const [row] = await this.db.query(
      `SELECT COUNT(*)::int AS count FROM public.ester_guide_message
        WHERE user_id = $1 AND sender = 'ester' AND read_at IS NULL`,
      [userId],
    );
    return { unreadCount: Number(row?.count || 0) };
  }

  /** Insert a proactive Ester message exactly once. The unique dedupe key makes cron retries safe. */
  async sendProactive(input: EsterProactiveMessage) {
    const title = String(input.title || '').trim();
    const content = String(input.content || '').trim();
    const dedupeKey = String(input.dedupeKey || '').trim();
    if (!Number.isInteger(input.userId) || input.userId <= 0) throw new BadRequestException('INVALID_USER');
    if (!title || title.length > 120 || !content || content.length > 1200) throw new BadRequestException('INVALID_ESTER_MESSAGE');
    if (!dedupeKey || dedupeKey.length > 180) throw new BadRequestException('INVALID_DEDUPE_KEY');
    const actionPage = input.actionPage ? String(input.actionPage) : null;
    const actionParam = input.actionParam ? String(input.actionParam) : null;
    const actionUrl = input.actionUrl ? String(input.actionUrl).trim() : null;
    if (actionPage && !INTERNAL_ACTION_PAGES.has(actionPage)) throw new BadRequestException('UNAPPROVED_ESTER_ACTION_PAGE');
    if (actionParam && (!actionPage || !/^[A-Za-z0-9_-]{1,120}$/.test(actionParam))) throw new BadRequestException('INVALID_ESTER_ACTION_PARAM');
    if (actionUrl && !/^https:\/\/[^\s]+$/i.test(actionUrl)) throw new BadRequestException('INVALID_ESTER_ACTION_URL');
    if (actionPage && actionUrl) throw new BadRequestException('CHOOSE_ONE_ACTION_DESTINATION');

    await this.ensureThread(input.userId);
    const rows = await this.db.query(
      `INSERT INTO public.ester_guide_message
        (user_id, sender, content, answered, feature_keys, message_kind, title,
         action_label, action_page, action_param, action_url, dedupe_key, source_type, source_id)
       VALUES ($1, 'ester', $2, true, '[]'::jsonb, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (dedupe_key) DO NOTHING
       RETURNING id, user_id AS "userId", message_kind AS "kind", title, content,
                 action_label AS "actionLabel", action_page AS "actionPage",
                 action_param AS "actionParam", action_url AS "actionUrl",
                 created_at AS "createdAt"`,
      [input.userId, content, input.kind, title, input.actionLabel || null, actionPage, actionParam,
       actionUrl, dedupeKey, input.sourceType, input.sourceId ?? null],
    );
    return rows[0] || null;
  }

  /** Deliver a recommendation only when the caller has a real target and a destination for the action button. */
  async sendRecommendation(input: Omit<EsterProactiveMessage, 'kind' | 'sourceType'> & { sourceType?: string }) {
    if (!input.actionPage && !input.actionUrl) throw new BadRequestException('RECOMMENDATION_REQUIRES_ACTION_LINK');
    return this.sendProactive({
      ...input,
      kind: 'recommendation',
      sourceType: input.sourceType || 'ester_recommendation',
    });
  }

  /**
   * Read a minimal, private account snapshot for contextual guidance.
   * Never include phone, email, payout details, credentials, or precise addresses
   * in the model prompt. Missing tables/legacy rows fail closed to no context.
   */
  private async loadAccountContext(userId: number): Promise<Record<string, unknown> | null> {
    try {
      const [users, roles] = await Promise.all([
        this.db.query(
          `SELECT role, "activeRoles", "onboardingCompleted", "kycLevel",
                  "storeName", "storeDescription", logo, "businessLocation",
                  "businessHours", "followersCount", "completedOrders",
                  rating, "reviewsCount"
             FROM public."user"
            WHERE id = $1
            LIMIT 1`,
          [userId],
        ),
        this.db.query(
          `SELECT ar."roleType", ar.status,
                  (ars.id IS NOT NULL) AS "isActiveRole"
             FROM public.account_role ar
             LEFT JOIN LATERAL (
               SELECT id
                 FROM public.active_role_session
                WHERE "accountRoleId" = ar.id
                  AND "userId" = ar."userId"
                  AND "revokedAt" IS NULL
                  AND "expiresAt" > now()
                  AND "contextVersion" = ar."contextVersion"
                ORDER BY "createdAt" DESC
                LIMIT 1
             ) ars ON true
            WHERE ar."userId" = $1
            ORDER BY ar."createdAt" ASC`,
          [userId],
        ),
      ]);
      const user = users?.[0];
      if (!user) return null;
      // Aggregate only the signed-in user's own catalogue activity. Do not load
      // listing text, customer records, costs, contacts, or workspace data.
      const [activityRows] = await Promise.all([
        this.db.query(
          `SELECT
             (SELECT COUNT(*)::int FROM public.product p WHERE p."sellerId" = $1) AS "productsTotal",
             (SELECT COUNT(*)::int FROM public.product p WHERE p."sellerId" = $1 AND p."isActive" = true AND p."isAvailable" = true) AS "productsLive",
             (SELECT COUNT(*)::int FROM public.product p WHERE p."sellerId" = $1 AND (COALESCE(BTRIM(p.description), '') = '' OR COALESCE(BTRIM(p.images), '') = '' OR COALESCE(BTRIM(p.category), '') = '' OR p."basePrice" <= 0)) AS "productsIncomplete",
             (SELECT COUNT(*)::int FROM public.service_ad s WHERE s."providerId" = $1) AS "servicesTotal",
             (SELECT COUNT(*)::int FROM public.service_ad s WHERE s."providerId" = $1 AND s.status = 'active' AND s."isAvailableForBooking" = true) AS "servicesLive",
             (SELECT COUNT(*)::int FROM public.classified c WHERE c."sellerId" = $1) AS "classifiedsTotal",
             (SELECT COUNT(*)::int FROM public.classified c WHERE c."sellerId" = $1 AND c.status = 'active') AS "classifiedsLive"
          `,
          [userId],
        ),
      ]);
      const activity = activityRows?.[0] ?? {};
      const providerRows = await this.db.query(
        `SELECT status, "businessName", "businessDescription", "primaryCategory",
                city, "logoUrl", "website"
           FROM public.service_provider
          WHERE "userId" = $1
          ORDER BY "createdAt" DESC
          LIMIT 1`,
        [userId],
      );
      const provider = providerRows?.[0] ?? null;
      const roleRows = Array.isArray(roles) ? roles : [];
      const activeRoles = roleRows.filter((r: any) => r.status === 'active').map((r: any) => ({
        role: String(r.roleType),
        activeSession: Boolean(r.isActiveRole),
      }));
      const profileFields = [
        ['Store name', user.storeName],
        ['Store description', user.storeDescription],
        ['Store logo', user.logo],
        ['Business location', user.businessLocation],
        ['Business hours', user.businessHours],
      ];
      const missingStoreDetails = profileFields.filter(([, value]) => !String(value ?? '').trim()).map(([label]) => label);
      const productsTotal = Number(activity.productsTotal || 0);
      const productsLive = Number(activity.productsLive || 0);
      const productsIncomplete = Number(activity.productsIncomplete || 0);
      const servicesTotal = Number(activity.servicesTotal || 0);
      const servicesLive = Number(activity.servicesLive || 0);
      const classifiedsTotal = Number(activity.classifiedsTotal || 0);
      const classifiedsLive = Number(activity.classifiedsLive || 0);
      const growthSignals: string[] = [];
      if (productsTotal > 0 && productsLive === 0) growthSignals.push('products_exist_but_none_are_live');
      if (productsIncomplete > 0) growthSignals.push('some_products_need_listing_details');
      if (servicesTotal > 0 && servicesLive === 0) growthSignals.push('services_exist_but_none_are_bookable');
      if (classifiedsTotal > 0 && classifiedsLive === 0) growthSignals.push('classifieds_exist_but_none_are_active');
      if (missingStoreDetails.length > 0) growthSignals.push('seller_store_profile_has_missing_details');
      const providerMissingDetails = provider ? [
        !String(provider.businessName || '').trim() ? 'Business name' : null,
        !String(provider.businessDescription || '').trim() ? 'Business description' : null,
        !String(provider.primaryCategory || '').trim() ? 'Business category' : null,
        !String(provider.city || '').trim() ? 'Business city' : null,
        !String(provider.logoUrl || '').trim() ? 'Business logo' : null,
      ].filter(Boolean) : [];
      if (providerMissingDetails.length > 0) growthSignals.push('service_provider_profile_has_missing_details');
      return {
        legacyRole: user.role || 'user',
        activeRoles,
        onboardingCompleted: Boolean(user.onboardingCompleted),
        kycLevel: user.kycLevel || 'none',
        sellerProfile: {
          present: Boolean(user.storeName || user.storeDescription || user.logo || user.businessLocation),
          missingDetails: missingStoreDetails,
          followers: Number(user.followersCount || 0),
          completedOrders: Number(user.completedOrders || 0),
          rating: Number(user.rating || 0),
          reviews: Number(user.reviewsCount || 0),
        },
        businessActivity: {
          products: { total: productsTotal, live: productsLive, incomplete: productsIncomplete },
          services: { total: servicesTotal, live: servicesLive },
          classifieds: { total: classifiedsTotal, live: classifiedsLive },
        },
        growthSignals,
        serviceProviderProfile: provider ? {
          status: String(provider.status || 'unknown'),
          missingDetails: providerMissingDetails,
        } : null,
      };
    } catch {
      return null;
    }
  }

  private async latestGuidedLesson(userId: number): Promise<any | null> {
    const rows = await this.db.query(
      `SELECT metadata FROM public.ester_guide_message
        WHERE user_id = $1 AND sender = 'ester'
        ORDER BY id DESC LIMIT 1`,
      [userId],
    );
    const metadata = rows?.[0]?.metadata;
    const value = typeof metadata === 'string' ? (() => { try { return JSON.parse(metadata); } catch { return null; } })() : metadata;
    return value?.guidedLesson && Array.isArray(value.guidedLesson.steps) ? value.guidedLesson : null;
  }

  private async saveGuidedReply(userId: number, answer: GuideAnswer, guidedLesson: any | null): Promise<GuideAnswer> {
    await this.db.query(
      `INSERT INTO public.ester_guide_message
        (user_id, sender, content, answered, feature_keys, action_label, action_page, metadata)
       VALUES ($1, 'ester', $2, true, $3::jsonb, $4, $5, $6::jsonb)`,
      [userId, answer.text, JSON.stringify(answer.featureKeys || []),
        answer.actionLabel || null, answer.actionPage || null,
        JSON.stringify(guidedLesson ? { guidedLesson } : {})],
    );
    return answer;
  }

  private guidedStepAnswer(state: any, index: number, language: 'sw' | 'en' | 'fr'): GuideAnswer {
    const total = state.steps.length;
    const step = String(state.steps[index] || '');
    const intro = String(state.intro || '');
    const text = language === 'sw'
      ? `${intro ? intro + '\n\n' : ''}Hatua ya ${index + 1} kati ya ${total}: ${step}\n\nUkimaliza, niambie “nimekamilisha” au “sawa” tuendelee. Ukikwama, niambie ulipoishia.`
      : language === 'fr'
        ? `${intro ? intro + '\n\n' : ''}Étape ${index + 1} sur ${total} : ${step}\n\nQuand c’est fait, dites « terminé » ou « d’accord » pour continuer. Si vous êtes bloqué, dites-moi où.`
        : `${intro ? intro + '\n\n' : ''}Step ${index + 1} of ${total}: ${step}\n\nWhen you finish, say “done” or “okay” and we’ll continue. If you get stuck, tell me where.`;
    return { answered: true, text, featureKeys: [String(state.key || 'guided_lesson')],
      ...(state.actionLabel && state.actionPage ? { actionLabel: state.actionLabel, actionPage: state.actionPage } : {}) };
  }

  private isGuidanceRequest(question: string): boolean {
    return /\b(how do i|how can i|how to|teach me|guide me|walk me through|show me how|help me use|explain how|instructions?|verification|verify|check (?:my )?(?:order|receipt|payment)|order status|payment status|nifanyeje|naanzaje|nawezaje|nifundishe|nisaidie kutumia|nielekeze|jinsi ya|namna ya|maelekezo|uthibitisho|hakiki|kuangalia hali ya oda)\b/i.test(question);
  }

  /** AI-first conversation flow: understand intent, retrieve trusted Kentexa evidence, then answer naturally. */
  async ask(userId: number, question: unknown): Promise<GuideAnswer> {
    const q = typeof question === 'string' ? question.trim() : '';
    if (q.length < 2) throw new BadRequestException('QUESTION_TOO_SHORT');
    if (q.length > MAX_QUESTION) throw new BadRequestException('QUESTION_TOO_LONG');
    await this.ensureThread(userId);
    const previousGuidedLesson = await this.latestGuidedLesson(userId).catch(() => null);
    // Persist the customer's turn before calling external AI/search providers.
    // If a request times out or the process restarts, the user's message remains
    // in their own thread and can be recovered on the next visit.
    await this.db.query(
      `INSERT INTO public.ester_guide_message (user_id, sender, content, answered, feature_keys)
       VALUES ($1, 'user', $2, NULL, '[]'::jsonb)`,
      [userId, q],
    );

    // Keep conversation-language detection aligned with discovery so the
    // assistant and its result cards never answer the same French request
    // in different languages.
    const language = /\b(terminé|d'accord|bonjour|acheter|cherche|recherche|besoin|produit|service|annonce|caméra|maison|trouver|recommander|je|j'ai)\b/i.test(q) ? 'fr'
      : /\b(i|my|me|how|what|where|please|help|done|okay|yes|step|need|looking|find|search|buy|purchase|recommend|camera|security|product|service|classified|listing|home|business|people|transport|series|article|reading)\b/i.test(q) ? 'en' : 'sw';
    const normalizedReply = q.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    // Advance only on an explicit completion acknowledgement. A short message,
    // greeting, thanks, or unrelated question must never complete a tutorial.
    const completedStep = /^(done|yes|okay|ok|sawa|ndio|ndiyo|poa|finished|completed|nimekamilisha|nimefanya|imekamilika|endelea|next|continue|terminé|c'est fait|i am at my order|i'm at my order|at my order|i am in my order|i'm in my order|i opened my orders|my orders is open)[.! ]*$/i.test(normalizedReply);
    const asksHelpCurrentStep = /\b(stuck|help|sijaona|sielewi|kwama|imeshindwa|where|which|what|how|wapi|ipi|nini|sijui|imekwama)\b/i.test(normalizedReply);
    const cancelLesson = /\b(stop|cancel|acha|sitaki|badili mada|another question|different question)\b/i.test(normalizedReply);
    const newTask = /\b(another topic|different topic|new topic|something else|another question|badili mada|mada nyingine|jambo lingine|nataka kuuliza kingine)\b/i.test(q)
      || /\b(find me|recommend|show me|natafuta|nipe|tafuta|suggest)\b/i.test(q);

    if (previousGuidedLesson && !cancelLesson && !newTask && (completedStep || asksHelpCurrentStep)) {
      const nextIndex = completedStep ? Number(previousGuidedLesson.index || 0) + 1 : Number(previousGuidedLesson.index || 0);
      if (nextIndex >= previousGuidedLesson.steps.length) {
        const finished: GuideAnswer = { answered: true, text: language === 'sw'
          ? 'Hongera! Tumemaliza hatua zote. Kama kuna sehemu nyingine ungependa nifafanue, niambie.'
          : language === 'fr' ? 'Bravo ! Nous avons terminé toutes les étapes. Dites-moi si vous souhaitez que je clarifie quelque chose.'
          : 'Great! We have completed all the steps. Tell me if you would like me to clarify anything.', featureKeys: [String(previousGuidedLesson.key || 'guided_lesson')] };
        return this.saveGuidedReply(userId, finished, null);
      }
      const state = { ...previousGuidedLesson, index: nextIndex };
      return this.saveGuidedReply(userId, this.guidedStepAnswer(state, nextIndex, language), state);
    }

    let answer: GuideAnswer = answerFromKnowledge(q);
    const accountContext = await this.loadAccountContext(userId);
    let discoveryAnswer: GuideAnswer | null = null;
    let aiAvailable = false;

    // Explicit reading intent must outrank product nouns inside a Series topic
    // (for example, "find me an AI series"). Do not let the planner turn it into shopping.
    const wantsSeries = /\b(series|mfululizo|episode|episodes|vipindi)\b/i.test(q);
    const seriesDiscoveryRequest = wantsSeries
      && /\b(find|find me|search|looking for|recommend|suggest|show me|popular|trending|natafuta|nipe|tafuta|nataka kusoma|unanishauri)\b/i.test(q);
    if (!seriesDiscoveryRequest && this.isGuidanceRequest(q)) {
      // Prefer reviewed knowledge-base matches before AI intent planning.
      // This keeps known Lipa Namba questions on the verified guided path.
      const directLesson = answerFromKnowledge(q);
      const isLipaNumberQuestion = /\b(lipa\s*(?:number|namba)|how to pay|how do i pay|pay with)\b/i.test(q);
      const directKey = isLipaNumberQuestion ? 'payment_guidance'
        : directLesson.answered && directLesson.featureKeys?.length ? directLesson.featureKeys[0] : null;
      const lessonKey = directKey || await this.intent.classify(q, userId).catch(() => null);
      const lesson = directKey ? directLesson : lessonKey ? answerFromKnowledgeIntent(q, lessonKey) : null;
      const steps = lesson?.text.split('\n').map((line) => line.trim())
        .filter((line) => /^\d+[.)]\s+/.test(line))
        .map((line) => line.replace(/^\d+[.)]\s+/, '').trim()).filter(Boolean) || [];
      if (lesson?.answered && steps.length > 1) {
        const rawLines = lesson.text.split('\n').map((line) => line.trim()).filter(Boolean);
        const firstStepIndex = rawLines.findIndex((line) => /^\d+[.)]\s+/.test(line));
        const state = { key: lessonKey, steps, index: 0,
          intro: firstStepIndex > 0 ? rawLines.slice(0, firstStepIndex).join(' ') : '',
          actionLabel: lesson.actionLabel, actionPage: lesson.actionPage };
        return this.saveGuidedReply(userId, this.guidedStepAnswer(state, 0, language), state);
      }
    }

    try {
      const orchestration = this.prompts.esterOrchestrationPrompt();
      const planResult = await this.ai.generate<{
        intent: 'product' | 'business' | 'service' | 'classified' | 'content' | 'support' | 'conversation' | 'unknown';
        shouldSearch: boolean;
        searchQuery: string;
        confidence: 'high' | 'medium' | 'low';
      }>({
        task: 'ester-chat', system: orchestration.system, prompt: q,
        schema: orchestration.schema, schemaName: orchestration.schemaName,
        userId, maxTokens: 220, temperature: 0,
      });
      aiAvailable = true;
      const plan = planResult.data;
      const effectiveIntent = wantsSeries ? 'content' : plan.intent;
      const shouldSearch = wantsSeries || plan.shouldSearch;

      if (shouldSearch && ['product', 'business', 'service', 'classified', 'content'].includes(effectiveIntent)) {
        const domain = wantsSeries ? 'content' : effectiveIntent === 'content' ? undefined : effectiveIntent;
        discoveryAnswer = await this.discovery.discover(
          String(wantsSeries ? q : plan.searchQuery || q).trim().slice(0, MAX_QUESTION) || q,
          userId, true, domain,
        ).catch(() => null);
      }

      if (discoveryAnswer) {
        answer = discoveryAnswer;
      } else if (!answer.answered) {
        const intentKey = await this.intent.classify(q, userId).catch(() => null);
        if (intentKey) answer = answerFromKnowledgeIntent(q, intentKey) ?? answer;
      }

      const evidence = discoveryAnswer?.recommendations?.length
        ? discoveryAnswer.recommendations.map((item) => ({
            type: item.type, title: item.title, price: item.price, currency: item.currency,
            sellerName: item.sellerName, location: item.location, facts: item.facts,
          }))
        : answer.answered ? [{ approvedKentexaGuidance: answer.text }] : [];

      // Reviewed knowledge is authoritative. Do not ask a generative model to
      // rewrite approved instructions, safety guidance, or deterministic lessons.
      if (!answer.answered || discoveryAnswer) {
        const responsePrompt = this.prompts.esterResponsePrompt();
        const response = await this.ai.generate<{ text: string }>({
          task: 'ester-chat', system: responsePrompt.system,
          prompt: JSON.stringify({ userMessage: q, evidence, accountContext,
            targetLanguage: language === 'sw' ? 'Swahili' : language === 'fr' ? 'French' : 'English',
            responseStyle: /\\b(shortly|briefly|in short|quickly|short answer)\\b/i.test(q)
              ? 'Very brief: no more than 2-3 short sentences, then ask at most one focused next-step question.'
              : 'Concise and conversational; avoid unnecessary account statistics or setup detail.',
            accountContextInstruction: 'Use this private account snapshot only when relevant. Its missingDetails values are already customer-facing labels: repeat them as ordinary words, never convert them into database names, camelCase, API keys, or code. Distinguish active role memberships from the currently active role session. Use the businessActivity aggregates to identify practical catalogue improvements; distinguish total from live listings and incomplete product records. Do not claim access to individual listings, customers, orders, revenue, or metrics not included here. If context is null, answer normally without assuming account details.',
            hasLiveSearchResults: !!discoveryAnswer,
            resultCount: discoveryAnswer?.recommendations?.length || 0 }),
          schema: responsePrompt.schema, schemaName: responsePrompt.schemaName,
          userId, maxTokens: 500, temperature: 0.35,
        });
        const generatedText = String(response.data?.text || '').trim();
        if (generatedText) answer = { ...answer, text: generatedText };
      }
    } catch {
      // AI unavailable: preserve the existing deterministic safety-net path.
      if (!aiAvailable) {
        discoveryAnswer = await this.discovery.discover(q, userId).catch(() => null);
        answer = discoveryAnswer ?? answerFromKnowledge(q);
        if (!discoveryAnswer && !answer.answered) {
          const intentKey = await this.intent.classify(q, userId).catch(() => null);
          if (intentKey) answer = answerFromKnowledgeIntent(q, intentKey) ?? answer;
        }
      }
    }

    await this.db.transaction(async (manager) => {
      await manager.query(
        `INSERT INTO public.ester_guide_message
          (user_id, sender, content, answered, feature_keys, action_label, action_page, metadata)
         VALUES ($1, 'ester', $2, $3, $4::jsonb, $5, $6, $7::jsonb)`,
        [userId, answer.text, answer.answered, JSON.stringify(answer.featureKeys),
          answer.actionLabel || null, answer.actionPage || null,
          JSON.stringify({
            ...(answer.recommendations?.length ? { recommendations: answer.recommendations } : {}),
            ...(discoveryAnswer && !answer.answered ? { discovery: { attempted: true, noMatches: true } } : {}),
            ...(!cancelLesson && !newTask && previousGuidedLesson ? { guidedLesson: previousGuidedLesson } : {}),
          })],
      );
    });
    return answer;
  }

  async setReminders(userId: number, enabled: boolean) {
    await this.ensureThread(userId);
    await this.db.query(
      `UPDATE public.ester_guide_thread SET reminders_enabled = $2, updated_at = now() WHERE user_id = $1`,
      [userId, enabled],
    );
    return { remindersEnabled: enabled };
  }
}
