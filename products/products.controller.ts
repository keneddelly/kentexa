import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Put,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  ParseIntPipe,
  NotFoundException,
} from '@nestjs/common';
import { OptionalJwtAuthGuard } from '../auth/optional-auth.guard';
import { ProductsService } from './products.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { CreateReviewDto } from './dto/create-review.dto';
import { JwtAuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { User, UserRole } from '../users/entities/user.entity';
import { AiListingService } from './ai-listing.service';
import { GenerateListingDto } from './dto/generate-listing.dto';
import { AiListingDescriptionService } from '../ai/ai-listing-description.service';
import { GenerateDescriptionDto } from '../ai/dto/generate-description.dto';
import { AiCategorySuggestionService } from '../ai/ai-category-suggestion.service';
import { SuggestCategoryDto } from '../ai/dto/suggest-category.dto';
import { AiSearchParserService } from '../ai/ai-search-parser.service';
import { resolveCategoryKey } from '../categories/categories.data';
import { SellerScopeService } from '../business/seller-scope.service';
import { VerificationService } from '../identity/verification.service';
import { Feature } from '../identity/verification.constants';
import { ProductSerialStatus } from './entities/product-serial.entity';
import { RoleContextGuard } from '../role-context/role-context.guard';
import { CurrentRoleContext } from '../role-context/current-role-context.decorator';
import type { RoleContext } from '../role-context/role-context.types';
import { AccountRoleType } from '../role-context/entities/account-role.entity';

@Controller('products')
export class ProductsController {
  constructor(
    private service: ProductsService,
    private aiListing: AiListingService,
    private aiDescription: AiListingDescriptionService,
    private aiCategorySuggestion: AiCategorySuggestionService,
    private aiSearchParser: AiSearchParserService,
    private sellerScope: SellerScopeService,
    private verification: VerificationService,
  ) {}

  // ── Public ─────────────────────────────────────────────────────────────

  // Live badge-status read — used by the product-creation form to show a
  // seller whether they're authorized for a brand BEFORE they submit.
  // Declared before ':id' so it isn't swallowed by that route.
  @Get('brand-status')
  getBrandStatus(
    @Query('commerceProfileId', ParseIntPipe) commerceProfileId: number,
    @Query('brandId', ParseIntPipe) brandId: number,
    @Query('category') category?: string,
    @Query('model') model?: string,
    @Query('city') city?: string,
  ) {
    return this.service.getBrandStatus({ commerceProfileId, brandId, category, model, city });
  }

  // Public authenticity check (spec §14) — a customer scans a QR code or
  // types a serial/IMEI and learns whether it's a genuine registered unit
  // and who sold it, without needing an account. Declared before `:id` so
  // it isn't swallowed by that catch-all, same rule 'brand-status'/'search'
  // above already follow.
  @Get('verify/:code')
  verifySerial(@Param('code') code: string) {
    return this.service.verifySerial(code);
  }

  @Get('search')
  async search(
    @Query('q') q: string,
    @Query('ai') ai?: string,
    @Query('category') category?: string,
    @Query('minPrice') minPrice?: string,
    @Query('maxPrice') maxPrice?: string,
    @Query('location') location?: string,
    @Query('sort') sort?: string,
    @Query() allQuery?: Record<string, string>,
  ) {
    if (!q) return [];
    const validSort = sort === 'price_asc' || sort === 'price_desc' || sort === 'newest' ? sort : null;
    // Structured attribute filters — e.g. ?attr_color=Black&attr_brand=Hisense
    // — read alongside the named params above rather than replacing them,
    // since NestJS doesn't support a "everything except these keys" query
    // decorator. See categories.data.ts's validateAttributes()/AttributeDef
    // for where these keys come from.
    const attributes: Record<string, string> = {};
    Object.entries(allQuery || {}).forEach(([key, value]) => {
      if (key.startsWith('attr_') && value) {
        attributes[key.slice('attr_'.length)] = String(value);
      }
    });
    // NEW — Kentexa AI: opt-in query understanding, backward-compatible.
    if (ai === 'true') {
      try {
        const parsed = await this.aiSearchParser.parse(q);
        // The AI's category guess is free text ("phones") that won't
        // strict-equal-match a canonical key ("electronics") — resolving it
        // here means a near-miss still narrows the search instead of
        // silently zeroing out results, and an unresolvable guess is
        // dropped rather than applied as a wrong, over-strict filter.
        const aiCategory = resolveCategoryKey(parsed.category);
        return this.service.search(parsed.keywords || q, {
          ...parsed,
          category: aiCategory || undefined,
          attributes: Object.keys(attributes).length ? attributes : undefined,
          sort: validSort,
        });
      } catch {
        // AI parsing failed — fall through to the plain keyword search.
      }
    }
    // Plain path — these are the exact category/minPrice/maxPrice/location
    // values the frontend already resolved once via GET /search/intent and
    // sends as ordinary query params; this was previously silently
    // ignoring all of them (only `q` was read), so a correctly AI-parsed
    // price/category never actually narrowed the results.
    return this.service.search(q, {
      category: category || undefined,
      minPrice: minPrice ? Number(minPrice) : undefined,
      maxPrice: maxPrice ? Number(maxPrice) : undefined,
      location: location || undefined,
      attributes: Object.keys(attributes).length ? attributes : undefined,
      sort: validSort,
    });
  }

  @Get()
  findAll(@Query('category') category?: string, @Query() allQuery?: Record<string, string>) {
    const attributes: Record<string, string> = {};
    Object.entries(allQuery || {}).forEach(([key, value]) => {
      if (key.startsWith('attr_') && value) {
        attributes[key.slice('attr_'.length)] = String(value);
      }
    });
    return this.service.findAll(category, Object.keys(attributes).length ? attributes : undefined);
  }

  // ── Authenticated — MUST be before :id ─────────────────────────────────

  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Get('my/products')
  async getMyProducts(
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
    @Query('commerceProfileId') commerceProfileId?: string,
  ) {
    const sellerId = await this.sellerScope.resolveAny(
      req.user,
      ['canManageProducts', 'canOperatePOS'], // a cashier's till reads the products too (owner 2026-11-03)
    );
    const scope = await this.sellerScope.resolveScope(sellerId, req.user, roleContext);
    return this.service.findMyProducts(
      { id: sellerId } as User,
      commerceProfileId ? Number(commerceProfileId) : undefined,
      scope,
    );
  }

  // Fast lookup for the POS/product-management screens — scoped to the
  // caller's own seller, since sku/barcode are seller-defined and not
  // unique across sellers (two BIS-like businesses may reuse the same
  // manufacturer barcode for the same physical item).
  @UseGuards(JwtAuthGuard)
  @Get('my/lookup')
  async lookupMyProduct(
    @Request() req,
    @Query('barcode') barcode?: string,
    @Query('sku') sku?: string,
  ) {
    const sellerId = await this.sellerScope.resolveAny(
      req.user,
      ['canManageProducts', 'canOperatePOS'], // a cashier's till reads the products too (owner 2026-11-03)
    );
    return this.service.findBySkuOrBarcode(sellerId, { sku, barcode });
  }

  // ── Kentexa AI: suggestion-only listing generation ───────────────────────
  // Never creates a product — the seller reviews/edits, then calls POST /products.
  @UseGuards(JwtAuthGuard)
  @Post('ai/generate-listing')
  generateListing(@Body() dto: GenerateListingDto, @Request() req) {
    return this.aiListing.generateListing(dto, req.user.id);
  }

  // Narrower than the above — the seller has already chosen a title and
  // uploaded photo(s); this reads the actual photo(s) and writes just the
  // description, grounded in what's visible. Suggestion-only, same as
  // above: never creates/updates a product.
  @UseGuards(JwtAuthGuard)
  @Post('ai/generate-description')
  generateDescription(@Body() dto: GenerateDescriptionDto) {
    return this.aiDescription.generate(dto);
  }

  // Auto-suggests a category/subcategory from just the title, fired as the
  // seller types (see SellerProducts.js) rather than making them scan all
  // 36 top-level categories manually. Suggestion-only — never sets the
  // form field itself, the seller's own dropdown is always the actual
  // source of truth and stays fully editable.
  @UseGuards(JwtAuthGuard)
  @Post('ai/suggest-category')
  suggestCategory(@Body() dto: SuggestCategoryDto) {
    return this.aiCategorySuggestion.suggest(dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Get('admin/all')
  findAllAdmin() {
    return this.service.findAllAdmin();
  }

  // Curatorial merchandising badges — admin-only, separate from the normal
  // seller-facing update() below (isFeatured/isRecommended aren't in
  // CreateProductDto/UpdateProductDto on purpose).
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Patch(':id/badges')
  setBadges(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: { isFeatured?: boolean; isRecommended?: boolean },
  ) {
    return this.service.setBadges(id, dto);
  }

  // The seller (or their staff) viewing their own shop also gets sold-out
  // products, so they can see them marked "Imeisha"; buyers never do.
  @UseGuards(OptionalJwtAuthGuard)
  @Get('seller/:sellerId')
  async findBySeller(@Param('sellerId', ParseIntPipe) sellerId: number, @Request() req) {
    const ownShop = !!req.user && (await this.sellerScope.isAuthorizedFor(req.user, sellerId, 'canManageProducts'));
    return this.service.findBySeller(sellerId, ownShop);
  }

  // Scoped to one commerce profile — use this instead of seller/:sellerId
  // when rendering a specific profile's own products tab (a personal and
  // a business profile on the same account must not show each other's
  // products). Mirrors ClassifiedsController's equivalent route.
  @UseGuards(OptionalJwtAuthGuard)
  @Get('profile/:commerceProfileId')
  findByCommerceProfile(
    @Param('commerceProfileId', ParseIntPipe) commerceProfileId: number,
    @Request() req,
  ) {
    return this.service.findByCommerceProfile(commerceProfileId, req.user ?? null);
  }

  // ── Social proof: track daily views — public, fire-and-forget ─────────
  @Post(':id/view')
  trackView(@Param('id', ParseIntPipe) id: number) {
    return this.service.trackView(id);
  }

  // ── Reviews (public GET, auth POST) ────────────────────────────────────

  @Get(':id/reviews')
  getReviews(@Param('id', ParseIntPipe) id: number) {
    return this.service.getReviews(id);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/reviews')
  addReview(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateReviewDto,
    @Request() req,
  ) {
    return this.service.addReview(id, dto, req.user);
  }

  // Layer 1 seller verification — digital products. Purchase-gated: the
  // service verifies a real completed Order before ever generating a URL.
  @UseGuards(JwtAuthGuard)
  @Get(':id/download')
  getDownloadUrl(@Param('id', ParseIntPipe) id: number, @Request() req) {
    return this.service.getDownloadUrl(id, req.user);
  }

  // ── :id routes LAST ─────────────────────────────────────────────────────

  // A sold-out product (stock 0) is hidden from buyers: only its seller (or
  // their staff) and admins can still open it.
  @UseGuards(OptionalJwtAuthGuard)
  @Get(':id')
  async findOne(@Param('id', ParseIntPipe) id: number, @Request() req) {
    const product: any = await this.service.findOne(id);
    const viewer: User | null = req.user ?? null;
    const sellerId = product.seller?.id ?? null;
    const isSellerSide = !!viewer && (
      viewer.role === UserRole.ADMIN ||
      (sellerId != null && (await this.sellerScope.isAuthorizedFor(viewer, sellerId, 'canManageProducts')))
    );
    if (isSellerSide) return product;
    if (Number(product.stock) <= 0) throw new NotFoundException('Bidhaa hii imeisha.');
    return {
      ...product,
      variants: (product.variants || []).filter((v) => Number(v.stock) > 0),
      otherOffers: (product.otherOffers || []).filter((o) => Number(o.stock) > 0),
    };
  }

  // Layer 1/2 seller verification gate — CREATE_PRODUCT was declared at
  // Level 2 in verification.constants.ts (identity verified + seller
  // application approved) since that table was first built, but never
  // actually checked here. sellerScope.resolve() only answers "is this
  // caller authorized to act for THIS business" (owner or a permissioned
  // team member) — it says nothing about whether that business has cleared
  // identity verification, so a brand-new unverified account could create
  // products the moment it somehow acquired role='seller'/'admin'/'manager'
  // or team membership. The check runs against `sellerId` (the resolved
  // business owner), not the caller, so a staff member submitting on an
  // employer's behalf is gated on the EMPLOYER's verification, not their own.
  // Business-First Stage 2A: gated on RoleContextGuard (not just JwtAuthGuard)
  // so an authoritative RoleContext is guaranteed before resolveScope() runs
  // -- "RoleContext could not be established" must fail the request outright,
  // never be silently treated as "an intentionally unresolved legacy Seller."
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Post()
  async create(
    @Body() dto: CreateProductDto,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    const sellerId = await this.sellerScope.resolve(
      req.user,
      'canManageProducts',
    );
    await this.verification.requireFeature(sellerId, Feature.CREATE_PRODUCT);
    const scope = await this.sellerScope.resolveScope(sellerId, req.user, roleContext);
    return this.service.create(dto, { id: sellerId } as User, scope);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Put(':id/sale')
  async setSale(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { salePrice: number; saleEndsAt?: string | null },
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    const sellerId = await this.sellerScope.resolve(req.user, 'canManageProducts');
    const scope = await this.sellerScope.resolveScope(sellerId, req.user, roleContext);
    return this.service.setSale(id, body, { id: sellerId } as User, roleContext?.roleType === AccountRoleType.ADMIN, scope);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Delete(':id/sale')
  async endSale(
    @Param('id', ParseIntPipe) id: number,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    const sellerId = await this.sellerScope.resolve(req.user, 'canManageProducts');
    const scope = await this.sellerScope.resolveScope(sellerId, req.user, roleContext);
    return this.service.endSale(id, { id: sellerId } as User, roleContext?.roleType === AccountRoleType.ADMIN, scope);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Patch(':id')
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateProductDto,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    // service.update() short-circuits its ownership check when the CALLER'S
    // CURRENTLY ACTIVE role is admin — never the legacy req.user.role field,
    // since sellerScope.resolve() gives an admin back their own id, not a
    // license to edit anyone's product.
    const sellerId = await this.sellerScope.resolve(
      req.user,
      'canManageProducts',
    );
    const scope = await this.sellerScope.resolveScope(sellerId, req.user, roleContext);
    return this.service.update(
      id,
      dto,
      { id: sellerId } as User,
      roleContext?.roleType === AccountRoleType.ADMIN,
      scope,
    );
  }

  // Adds a real variant (own price/stock/images) linked to :id's product,
  // e.g. the same shirt in a different color — see products.entity.ts's
  // own comment on why this is a new Product row, not a restructure.
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Post(':id/variants')
  async createVariant(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: any,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    const sellerId = await this.sellerScope.resolve(
      req.user,
      'canManageProducts',
    );
    const scope = await this.sellerScope.resolveScope(sellerId, req.user, roleContext);
    return this.service.createVariant(
      id,
      dto,
      { id: sellerId } as User,
      roleContext?.roleType === AccountRoleType.ADMIN,
      scope,
    );
  }

  // ── Serial/IMEI authenticity tracking (spec §14) ─────────────────────────
  // Registration/assignment/reporting are all seller-scoped, mirroring
  // createVariant()'s exact sellerScope.resolve() + ownership-check shape
  // above. The matching public read is 'verify/:code' near the top of this
  // controller.
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Post(':id/serials')
  async registerSerials(
    @Param('id', ParseIntPipe) id: number,
    @Body('serialNumbers') serialNumbers: string[],
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    const sellerId = await this.sellerScope.resolve(req.user, 'canManageProducts');
    const scope = await this.sellerScope.resolveScope(sellerId, req.user, roleContext);
    return this.service.registerSerials(
      id,
      serialNumbers,
      { id: sellerId } as User,
      roleContext?.roleType === AccountRoleType.ADMIN,
      scope,
    );
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Get(':id/serials')
  async getSerials(
    @Param('id', ParseIntPipe) id: number,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    const sellerId = await this.sellerScope.resolve(req.user, 'canManageProducts');
    const scope = await this.sellerScope.resolveScope(sellerId, req.user, roleContext);
    return this.service.getSerials(
      id,
      { id: sellerId } as User,
      roleContext?.roleType === AccountRoleType.ADMIN,
      scope,
    );
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Patch('serials/:serialId/assign')
  async assignSerial(
    @Param('serialId', ParseIntPipe) serialId: number,
    @Body() dto: { orderId?: number; saleId?: number },
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    const sellerId = await this.sellerScope.resolve(req.user, 'canManageProducts');
    const scope = await this.sellerScope.resolveScope(sellerId, req.user, roleContext);
    return this.service.assignSerial(
      serialId,
      dto,
      { id: sellerId } as User,
      roleContext?.roleType === AccountRoleType.ADMIN,
      scope,
    );
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Patch('serials/:serialId/report')
  async reportSerial(
    @Param('serialId', ParseIntPipe) serialId: number,
    @Body('status') status: ProductSerialStatus.REPORTED_LOST | ProductSerialStatus.REPORTED_STOLEN,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    const sellerId = await this.sellerScope.resolve(req.user, 'canManageProducts');
    const scope = await this.sellerScope.resolveScope(sellerId, req.user, roleContext);
    return this.service.reportSerial(
      serialId,
      status,
      { id: sellerId } as User,
      roleContext?.roleType === AccountRoleType.ADMIN,
      scope,
    );
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Delete(':id')
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    const sellerId = await this.sellerScope.resolve(
      req.user,
      'canManageProducts',
    );
    const scope = await this.sellerScope.resolveScope(sellerId, req.user, roleContext);
    return this.service.remove(
      id,
      { id: sellerId } as User,
      roleContext?.roleType === AccountRoleType.ADMIN,
      scope,
    );
  }
}
