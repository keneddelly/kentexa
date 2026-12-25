import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  UseGuards,
  Request,
  ParseIntPipe,
  Query,
  BadRequestException,
} from '@nestjs/common';
import { OrdersService } from './orders.service';
import { OrderReturnsService } from './order-returns.service';
import { OrderReturnDisposition } from './entities/order-return.entity';
import { LipaReviewService } from './lipa-review.service';
import { marketplacePaymentMode } from './direct-payment';
import { CreateOrderDto } from './dto/create-order.dto';
import { CreateCheckoutDto } from './dto/create-checkout.dto';
import { JwtAuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { User, UserRole } from '../users/entities/user.entity';
import { SellerScopeService } from '../business/seller-scope.service';
import { parseOrderIdParam } from '../common/utils/order-id.util';
import { VerificationService } from '../identity/verification.service';
import { Feature } from '../identity/verification.constants';
import { CodCalculationService } from '../cod/cod-calculation.service';
import { RoleContextGuard } from '../role-context/role-context.guard';
import { ActiveRoleGuard } from '../role-context/active-role.guard';
import { RequireActiveRole } from '../role-context/require-active-role.decorator';
import { AccountRoleType } from '../role-context/entities/account-role.entity';
import { CurrentRoleContext } from '../role-context/current-role-context.decorator';
import type { RoleContext } from '../role-context/role-context.types';

@Controller('orders')
export class OrdersController {
  constructor(
    private ordersService: OrdersService,
    private sellerScope: SellerScopeService,
    private verification: VerificationService,
    private codCalculation: CodCalculationService,
    private lipaReview: LipaReviewService,
    private readonly orderReturns: OrderReturnsService,
  ) {}

  // ── Lipa Namba payment review (owner 2026-10-23) ─────────────────────────
  // The seller sees the buyer's screenshot and confirms or rejects it; the buyer
  // sees the decision and, after a rejection, sends a new screenshot.
  @UseGuards(JwtAuthGuard)
  @Get(':id/lipa')
  getLipaReview(@Param('id', ParseIntPipe) id: number, @Request() req) {
    return this.lipaReview.get(req.user, id);
  }

  @UseGuards(JwtAuthGuard)
  @Patch(':id/lipa/confirm')
  confirmLipa(@Param('id', ParseIntPipe) id: number, @Request() req) {
    return this.lipaReview.confirm(req.user, id);
  }

  @UseGuards(JwtAuthGuard)
  @Patch(':id/lipa/reject')
  rejectLipa(@Param('id', ParseIntPipe) id: number, @Body() body: { reason?: string }, @Request() req) {
    return this.lipaReview.reject(req.user, id, body?.reason);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/lipa/proof')
  resendLipaProof(@Param('id', ParseIntPipe) id: number, @Body() body: { proofId?: string; reference?: string }, @Request() req) {
    return this.lipaReview.resend(req.user, id, body);
  }


  // ── Physical order returns: buyer request ────────────────────────────────
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.BUYER)
  @Post(':id/returns')
  requestOrderReturn(
    @Param('id', ParseIntPipe) id: number,
    @Request() req,
    @Body() body: { requestKey: string; reason: string; quantity?: number },
  ) {
    return this.orderReturns.requestReturn(id, req.user.id, String(body?.requestKey || ''), String(body?.reason || ''), body?.quantity);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.TRANSPORT_PROVIDER)
  @Get('returns/reverse-assignments')
  getMyReverseCarrierAssignments(
    @Query('status') status: string,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.orderReturns.getMyReverseCarrierAssignments(roleContext, status);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Get('returns/:returnId')
  getOrderReturn(
    @Param('returnId', ParseIntPipe) returnId: number,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.orderReturns.getReturnForActor(returnId, req.user.id, roleContext);
  }

  // Admin review is deliberately separate from order cancellation/refunds.
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Patch('returns/:returnId/review')
  reviewOrderReturn(
    @Param('returnId', ParseIntPipe) returnId: number,
    @Request() req,
    @Body() body: { approve: boolean; note?: string },
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    if (typeof body?.approve !== 'boolean') throw new BadRequestException('approve must be true or false.');
    return this.orderReturns.reviewReturn(returnId, req.user.id, roleContext, body.approve, body.note);
  }

  // Reverse carrier assignment is a separate custody domain from outbound parcel assignments.
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.ADMIN, AccountRoleType.MANAGER)
  @Post('returns/:returnId/reverse-carrier')
  assignReverseCarrier(
    @Param('returnId', ParseIntPipe) returnId: number,
    @Request() req,
    @Body() body: { providerId: number; hubId?: number; note?: string },
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.orderReturns.assignReverseCarrier(returnId, Number(body?.providerId), req.user.id, roleContext, body?.hubId, body?.note);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.ADMIN, AccountRoleType.MANAGER)
  @Patch('returns/reverse-assignments/:assignmentId/cancel')
  cancelReverseCarrier(
    @Param('assignmentId', ParseIntPipe) assignmentId: number,
    @Request() req,
    @Body() body: { note?: string },
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.orderReturns.cancelReverseCarrierAssignment(assignmentId, req.user.id, roleContext, body?.note);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.TRANSPORT_PROVIDER)
  @Patch('returns/reverse-assignments/:assignmentId/respond')
  respondReverseCarrier(
    @Param('assignmentId', ParseIntPipe) assignmentId: number,
    @Request() req,
    @Body() body: { accept: boolean; note?: string },
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    if (typeof body?.accept !== 'boolean') throw new BadRequestException('accept must be true or false.');
    return this.orderReturns.respondReverseCarrierAssignment(assignmentId, req.user.id, roleContext, body.accept, body.note);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.TRANSPORT_PROVIDER)
  @Patch('returns/reverse-assignments/:assignmentId/collect')
  collectReverseReturn(
    @Param('assignmentId', ParseIntPipe) assignmentId: number,
    @Request() req,
    @Body() body: { evidenceRef: string },
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.orderReturns.collectReverseReturn(assignmentId, req.user.id, roleContext, body?.evidenceRef);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.TRANSPORT_PROVIDER)
  @Patch('returns/reverse-assignments/:assignmentId/deliver')
  deliverReverseReturn(
    @Param('assignmentId', ParseIntPipe) assignmentId: number,
    @Request() req,
    @Body() body: { evidenceRef: string },
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.orderReturns.deliverReverseReturn(assignmentId, req.user.id, roleContext, body?.evidenceRef);
  }

  // A seller can confirm receipt only after the assigned carrier records delivery.
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Patch('returns/:returnId/seller-receipt')
  async sellerConfirmOrderReturnReceipt(
    @Param('returnId', ParseIntPipe) returnId: number,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
    @Body() body: { evidenceRef?: string },
  ) {
    const sellerId = await this.sellerScope.resolve(req.user, 'canCreateOrders');
    return this.orderReturns.confirmSellerReceipt(returnId, sellerId, req.user.id, body?.evidenceRef);
  }

  // Seller inspection records a disposition; sellable items are restocked through
  // the same transaction that writes their location-aware RETURN movement.
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Patch('returns/:returnId/inspect')
  async inspectOrderReturn(
    @Param('returnId', ParseIntPipe) returnId: number,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
    @Body() body: { disposition: OrderReturnDisposition; note?: string },
  ) {
    const sellerId = await this.sellerScope.resolve(req.user, 'canCreateOrders');
    return this.orderReturns.inspectReturn(returnId, sellerId, req.user.id, body.disposition, body.note);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Patch('returns/:returnId/in-transit')
  markOrderReturnInTransit(
    @Param('returnId', ParseIntPipe) returnId: number,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
    @Body() body: { evidenceRef?: string },
  ) {
    return this.orderReturns.markInTransit(returnId, req.user.id, roleContext, body?.evidenceRef);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Patch('returns/:returnId/close')
  closeOrderReturn(
    @Param('returnId', ParseIntPipe) returnId: number,
    @Request() req,
    @Body() body: { note?: string },
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.orderReturns.closeReturn(returnId, req.user.id, roleContext, body?.note);
  }

  // ── Customer ──────────────────────────────────────────────────────────────
  // Security closure pass, item 2: private buyer commerce must not silently
  // stay reachable while the account is operating as another role. create/
  // my-orders/rate-seller are strictly buyer-owned (verified against their
  // services: findMyOrders filters by buyer.id, rateSellerForOrder throws
  // unless order.buyer.id === caller). getOrderDetail below is deliberately
  // NOT gated the same way -- it's a genuine multi-party endpoint (buyer,
  // seller, admin, order creator, or authorized seller staff can all view
  // the same order), each already checked by real ownership inside the
  // service, not by active role.

  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.BUYER)
  @Post()
  create(@Body() dto: CreateOrderDto, @Request() req) {
    return this.ordersService.create(dto, req.user);
  }

  // The whole cart in one request (same guards and rules as POST /orders, item by item). Its
  // direct-payment orders get one seller notice per seller; see seller-checkout-notice.ts.
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.BUYER)
  @Post('checkout')
  createCheckout(@Body() dto: CreateCheckoutDto, @Request() req) {
    return this.ordersService.createCheckout(dto, req.user);
  }

  // What the buyer will pay, per seller, with each seller's Lipa Namba — the same
  // checks and prices as POST /orders/checkout, nothing created.
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.BUYER)
  @Post('checkout/quote')
  quoteCheckout(@Body() dto: CreateCheckoutDto, @Request() req) {
    return this.ordersService.quoteCheckout(dto, req.user);
  }

  // The private link in the seller notice. Login required, and the signed token (7 days) must
  // name the logged-in seller (or their order staff / an active admin); it opens only that
  // seller's orders from that checkout.
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Get('seller-checkout/:token')
  getSellerCheckout(
    @Param('token') token: string,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.ordersService.getSellerCheckoutView(token, req.user, roleContext);
  }

  // Live preview for checkout — lets the buyer see the upfront/remaining
  // split BEFORE placing the order, instead of only after (the actual
  // split is decided server-side at order creation, in OrdersService.create()
  // via this same CodCalculationService, so this is a read-only preview of
  // that same calculation, not a second implementation of it).
  @UseGuards(JwtAuthGuard)
  @Get('cod-quote')
  getCodQuote(
    @Query('totalAmount') totalAmount: string,
    @Query('isIntercity') isIntercity: string,
  ) {
    const amount = Number(totalAmount || 0);
    try {
      const result = this.codCalculation.calculate({
        basePrice: amount,
        deliveryFee: 0,
        isIntercity: isIntercity === 'true',
      });
      return { eligible: true, ...result };
    } catch (err) {
      return { eligible: false, message: err.message };
    }
  }

  // Release F: which marketplace payment mode is on ('cod_lipa' | 'online'), so the website can
  // hide the old online-payment buttons on older unpaid orders. Public; carries nothing else.
  @Get('payment-mode')
  getPaymentMode() {
    return { mode: marketplacePaymentMode() };
  }

  // Release F: the ways to pay this product, in the active MARKETPLACE_PAYMENT_MODE, for the
  // buyer's region (tz_region id from the checkout place list). The checkout shows exactly these;
  // OrdersService.create() applies the same rule again.
  @UseGuards(JwtAuthGuard)
  @Get('payment-options')
  getPaymentOptions(
    @Query('productId', ParseIntPipe) productId: number,
    @Query('regionId') regionId?: string,
  ) {
    const region = Number.parseInt(String(regionId ?? ''), 10);
    return this.ordersService.getPaymentOptions(productId, Number.isFinite(region) && region > 0 ? region : null);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.BUYER)
  @Post(':id/rate-seller')
  rateSeller(
    @Param('id', ParseIntPipe) id: number,
    @Request() req,
    @Body() body: { rating: number; comment?: string },
  ) {
    return this.ordersService.rateSellerForOrder(
      id,
      req.user,
      body.rating,
      body.comment,
    );
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.BUYER)
  @Get('my-orders')
  getMyOrders(@Request() req) {
    return this.ordersService.findMyOrders(req.user);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Get(':id/detail')
  getOrderDetail(
    @Param('id', ParseIntPipe) id: number,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.ordersService.getOrderDetail(id, req.user, roleContext);
  }

  // Find order by tracking number — public, for boda/personal tracking fallback
  @Get('by-tracking/:trackingNumber')
  findByTrackingNumber(@Param('trackingNumber') trackingNumber: string) {
    return this.ordersService.findByTrackingNumber(trackingNumber);
  }

  // Seller creates order on behalf of customer (offline payment)
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Post('on-behalf')
  async createOnBehalf(@Request() req, @Body() dto: any, @CurrentRoleContext() roleContext: RoleContext) {
    // I2G: acting workspace/profile come from the authenticated context, never the payload.
    const scope = await this.sellerScope.resolveScope(req.user.id, req.user, roleContext);
    return this.ordersService.createOnBehalf(req.user, dto, scope);
  }

  // Admin: force change order status — requires the CURRENTLY ACTIVE role to
  // be admin/manager (RolesGuard resolves this via RoleContext, never the
  // account's legacy User.role — an admin operating as buyer/seller must not
  // retain this override until they switch back).
  // Admin: remove (cancel) an order with a reason -- same active-role guard as below.
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Patch(':id/admin-cancel')
  adminCancel(
    @Param('id', ParseIntPipe) id: number,
    @Request() req,
    @Body() body: { reason?: string },
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.ordersService.adminCancel(id, req.user, body?.reason, roleContext);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Patch(':id/admin-status')
  adminChangeStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { status: string },
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.ordersService.adminChangeStatus(id, body.status, roleContext);
  }

  // Get available delivery methods for a buyer address + product
  // Called by Checkout when buyer fills in their address
  @Get('delivery-methods')
  getDeliveryMethods(
    @Query('address') address: string,
    @Query('productId') productId: string,
    @Query('qty') qty?: string,
    @Query('regionId') regionId?: string,
    @Query('districtId') districtId?: string,
    @Query('wardId') wardId?: string,
    @Query('region') region?: string,
  ) {
    // The picked place and the quantity (owner 2026-11-09): priced like the order will be.
    const id = (v?: string) => (Number(v) > 0 ? Math.floor(Number(v)) : null);
    const place = id(regionId) || region
      ? { regionId: id(regionId), districtId: id(districtId), wardId: id(wardId), regionName: region ? String(region).slice(0, 80) : null }
      : null;
    return this.ordersService.getDeliveryMethods(address, Number(productId), { quantity: Number(qty) || 1, place: place as any });
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Patch(':id/cancel')
  cancel(
    @Param('id', ParseIntPipe) id: number,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.ordersService.cancel(id, req.user, roleContext);
  }

  // ── Buyer: Confirm receipt ────────────────────────────────────────────────
  @UseGuards(JwtAuthGuard)
  @Patch(':id/confirm')
  buyerConfirm(@Param('id', ParseIntPipe) id: number, @Request() req) {
    return this.ordersService.buyerConfirm(id, req.user);
  }

  // ── Buyer: Raise dispute ──────────────────────────────────────────────────
  @UseGuards(JwtAuthGuard)
  @Patch(':id/dispute')
  raiseDispute(
    @Param('id', ParseIntPipe) id: number,
    @Request() req,
    @Body() body: { reason: string; image?: string },
  ) {
    return this.ordersService.raiseDispute(id, req.user, body);
  }

  // ── Seller: Upload shipping proof (direct shipping) ───────────────────────
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Patch(':id/shipping-proof')
  async uploadShippingProof(
    @Param('id', ParseIntPipe) id: number,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
    @Body()
    body: {
      trackingNumber: string;
      shippingReceiptImage: string;
      shippingProductImage: string;
      shippingNote?: string;
      shippingMethod?: string;
    },
  ) {
    const sellerId = await this.sellerScope.resolve(
      req.user,
      'canCreateOrders',
    );
    await this.verification.requireFeature(sellerId, Feature.CREATE_SHIPMENT);
    const scope = await this.sellerScope.resolveScope(sellerId, req.user, roleContext);
    return this.ordersService.uploadShippingProof(
      id,
      { id: sellerId } as User,
      body,
      scope,
    );
  }

  // ── Seller: Mark as shipped ───────────────────────────────────────────────
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Patch(':id/ship')
  async markShipped(@Param('id', ParseIntPipe) id: number, @Request() req, @CurrentRoleContext() roleContext: RoleContext) {
    const sellerId = await this.sellerScope.resolve(
      req.user,
      'canCreateOrders',
    );
    await this.verification.requireFeature(sellerId, Feature.CREATE_SHIPMENT);
    const scope = await this.sellerScope.resolveScope(sellerId, req.user, roleContext);
    return this.ordersService.markShipped(id, { id: sellerId } as User, scope);
  }

  // ── Seller: ship through the shipment engine (one engine for every order) ─
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Post(':id/ship-engine')
  async sellerShipWithEngine(
    @Param('id', ParseIntPipe) id: number,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
    @Body() body: { shipmentId: number; confirm?: Record<string, unknown> },
  ) {
    const sellerId = await this.sellerScope.resolve(req.user, 'canCreateOrders');
    await this.verification.requireFeature(sellerId, Feature.CREATE_SHIPMENT);
    const scope = await this.sellerScope.resolveScope(sellerId, req.user, roleContext);
    return this.ordersService.shipWithEngine(id, { id: sellerId } as User, req.user.id, body, scope);
  }

  // ── The order's agent (owner 2026-11-01): seller hands over, buyer receives ──
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Get(':id/agent-job')
  async sellerOrderAgent(@Param('id', ParseIntPipe) id: number, @Request() req, @CurrentRoleContext() roleContext: RoleContext) {
    const sellerId = await this.sellerScope.resolve(req.user, 'canCreateOrders');
    const scope = await this.sellerScope.resolveScope(sellerId, req.user, roleContext);
    return this.ordersService.sellerOrderAgent(id, { id: sellerId } as User, scope);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Post(':id/agent-job/handoff-code')
  async sellerOrderHandoffCode(@Param('id', ParseIntPipe) id: number, @Request() req, @CurrentRoleContext() roleContext: RoleContext) {
    const sellerId = await this.sellerScope.resolve(req.user, 'canCreateOrders');
    const scope = await this.sellerScope.resolveScope(sellerId, req.user, roleContext);
    return this.ordersService.sellerOrderHandoffCode(id, { id: sellerId } as User, scope);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id/delivery-agent')
  buyerOrderAgent(@Param('id', ParseIntPipe) id: number, @Request() req) {
    return this.ordersService.buyerOrderAgent(id, req.user);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/delivery-agent/receive-code')
  buyerOrderReceiveCode(@Param('id', ParseIntPipe) id: number, @Request() req) {
    return this.ordersService.buyerOrderReceiveCode(id, req.user);
  }

  // ── Seller: Hand parcel to Super Agent ────────────────────────────────────
  // Called when seller physically hands parcel to super agent
  // System records handover — super agent will scan and generate tracking
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Patch(':id/hand-to-agent')
  async sellerHandToSuperAgent(
    @Param('id', ParseIntPipe) id: number,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
    @Body() body: { superAgentCity: string; superAgentId?: number; notes?: string },
  ) {
    const sellerId = await this.sellerScope.resolve(
      req.user,
      'canCreateOrders',
    );
    await this.verification.requireFeature(sellerId, Feature.CREATE_SHIPMENT);
    const scope = await this.sellerScope.resolveScope(sellerId, req.user, roleContext);
    return this.ordersService.sellerHandToSuperAgent(
      id,
      { id: sellerId } as User,
      body,
      scope,
    );
  }

  // ── Seller: Settle a COD balance collected without a Super Agent ─────────
  // Same-city/boda shipments never involve a Super Agent, so the delivery
  // Super Agent normally confirms COD collection through has nobody to do
  // it — this lets the seller mark it settled themselves. Rejects if a
  // Super Agent actually is assigned to this shipment (see service method).
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Patch(':id/collect-cod-balance')
  async sellerCollectCodBalance(
    @Param('id', ParseIntPipe) id: number,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    const sellerId = await this.sellerScope.resolve(
      req.user,
      'canCreateOrders',
    );
    const scope = await this.sellerScope.resolveScope(sellerId, req.user, roleContext);
    return this.ordersService.sellerCollectCodBalance(id, { id: sellerId } as User, scope);
  }

  // ── Super Agent: Look up order before receiving ───────────────────────────
  // Auto-fills destination city, recipient name & phone in the agent's UI.
  // Accepts either the bare numeric id or the full "KTX-ORD-{id}" tracking
  // number printed on every receipt/SMS/tracking link — a Super Agent
  // naturally types or scans the number they were actually shown, not the
  // raw database id, and ParseIntPipe here used to 400 on anything but a
  // plain integer.
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_AGENT, UserRole.ADMIN)
  @Get(':id/agent-lookup')
  async lookupForAgent(@Param('id') id: string) {
    return this.ordersService.lookupForAgent(await this.ordersService.resolveOrderRef(id));
  }

  // ── Super Agent: Scan & receive order ─────────────────────────────────────
  // Super agent enters order ID → system generates tracking number
  // and auto-updates order to IN_TRANSIT
  @UseGuards(JwtAuthGuard, RoleContextGuard, RolesGuard)
  @Roles(UserRole.SUPER_AGENT, UserRole.ADMIN)
  @Patch(':id/super-agent-receive')
  async superAgentReceiveOrder(
    @Param('id') id: string,
    @Request() req,
    @Body()
    body: {
      originCity: string;
      destinationCity: string;
      weightKg?: number;
      parcelPhoto?: string;
      notes?: string;
      actualShippingFee?: number;
    },
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.ordersService.superAgentReceiveOrder(
      await this.ordersService.resolveOrderRef(id),
      req.user,
      body,
      roleContext,
    );
  }

  // Agent last-mile receipt/delivery is intentionally NOT exposed here.
  // Canonical Parcel custody is authoritative and requires the verified
  // Super Agent -> selected Agent handoff + recipient delivery challenge
  // under /super-agents/parcels/:trackingNumber/*.

  // ── Admin ─────────────────────────────────────────────────────────────────

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Get('admin/financial-summary')
  getFinancialSummary() {
    return this.ordersService.getFinancialSummary();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Get()
  findAll() {
    return this.ordersService.findAll();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Patch(':id/status')
  updateStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body('status') status: string,
  ) {
    return this.ordersService.updateStatus(id, status as any);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Patch(':id/resolve-dispute')
  resolveDispute(
    @Param('id', ParseIntPipe) id: number,
    @Request() req,
    @Body() body: { resolution: string; favour: 'buyer' | 'seller' },
  ) {
    return this.ordersService.resolveDispute(id, req.user, body);
  }

  // ── Seller: Generate confirmation link & send to buyer ───────────────────
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Post(':id/send-confirmation')
  generateConfirmationLink(
    @Param('id', ParseIntPipe) id: number,
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.ordersService.generateConfirmationLink(id, req.user, roleContext);
  }

  // ── Public: Get order info by confirmation token (no auth) ────────────────
  @Get('confirm/lookup')
  getByConfirmationToken(@Query('token') token: string) {
    if (!token) throw new BadRequestException('Token inahitajika');
    return this.ordersService.getOrderByConfirmationToken(token);
  }

  // ── Public: Confirm or dispute via token (no auth) ────────────────────────
  @Post('confirm/submit')
  confirmViaToken(
    @Body()
    body: {
      token: string;
      confirmed: boolean;
      rating?: number;
      review?: string;
      reportNote?: string;
      superAgentRating?: number;
      superAgentReview?: string;
      transportRating?: number;
      transportReview?: string;
    },
  ) {
    if (!body.token) throw new BadRequestException('Token inahitajika');
    return this.ordersService.confirmViaToken(body.token, body);
  }
}
