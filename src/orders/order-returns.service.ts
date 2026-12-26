import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { OrderReturnDisposition, OrderReturnStatus } from './entities/order-return.entity';
import { OrderStatus } from './entities/order.entity';
import { AccountRoleType } from '../role-context/entities/account-role.entity';
import type { RoleContext } from '../role-context/role-context.types';

function queryRows<T = any>(result: any): T[] {
  return Array.isArray(result?.[0]) ? result[0] : result;
}

@Injectable()
export class OrderReturnsService {
  constructor(private readonly dataSource: DataSource) {}

  async getReturnForActor(returnId: number, actorId: number, role?: RoleContext) {
    const [access] = await this.dataSource.query(
      `SELECT r."buyerId",r."sellerId",
              EXISTS (SELECT 1 FROM public.order_return_transport_assignment a
                       WHERE a."returnId"=r.id AND a."providerId"=$2
                         AND a.status NOT IN ('declined','cancelled')) AS "isAssignedCarrier"
         FROM public.order_return r WHERE r.id=$1`, [returnId, Number(role?.profileId) || 0],
    );
    if (!access) throw new NotFoundException('Return not found');
    const isPlatformOperator = role?.roleType === AccountRoleType.ADMIN || role?.roleType === AccountRoleType.MANAGER;
    const isAssignedCarrier = role?.roleType === AccountRoleType.TRANSPORT_PROVIDER && access.isAssignedCarrier === true;
    if (!isPlatformOperator && !isAssignedCarrier &&
        Number(access.buyerId) !== actorId && Number(access.sellerId) !== actorId) {
      throw new ForbiddenException('Access denied.');
    }
    const [result] = await this.dataSource.query(
      `SELECT r.*, COALESCE(json_agg(i.*) FILTER (WHERE i.id IS NOT NULL),'[]'::json) AS items,
        COALESCE((SELECT json_agg(e.* ORDER BY e."recordedAt") FROM public.order_return_custody_event e
          WHERE e."returnId"=r.id),'[]'::json) AS custody,
        COALESCE((SELECT json_agg(a.* ORDER BY a."createdAt",a.id) FROM public.order_return_transport_assignment a
          WHERE a."returnId"=r.id),'[]'::json) AS "reverseAssignments"
       FROM public.order_return r LEFT JOIN public.order_return_item i ON i."returnId"=r.id
       WHERE r.id=$1 GROUP BY r.id`, [returnId],
    );
    return result;
  }

  async requestReturn(
    orderId: number,
    buyerId: number,
    requestKey: string,
    reason: string,
    quantity?: number,
  ) {
    const key = String(requestKey || '').trim();
    const why = String(reason || '').trim().slice(0, 500);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) {
      throw new BadRequestException('A valid UUID requestKey is required.');
    }
    if (why.length < 3) throw new BadRequestException('Return reason must be at least 3 characters.');

    return this.dataSource.transaction(async (manager) => {
      const [order] = await manager.query(
        `SELECT id, "buyerId", "sellerId", "productId", quantity, status::text AS status,
                "paymentStatus"::text AS "paymentStatus", "paymentMethod"::text AS "paymentMethod"
           FROM public."order" WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      if (!order) throw new NotFoundException('Order not found');
      if (Number(order.buyerId) !== buyerId) throw new ForbiddenException('Only the order buyer can request a return.');
      if (!order.sellerId || !order.productId) {
        throw new BadRequestException('This order is not eligible for a product return.');
      }
      if (![OrderStatus.DELIVERED, OrderStatus.COMPLETED].includes(order.status)) {
        throw new BadRequestException('A return can only be requested for a delivered order.');
      }
      const requestedQty = quantity === undefined ? Number(order.quantity) : Number(quantity);
      if (!Number.isInteger(requestedQty) || requestedQty < 1 || requestedQty > Number(order.quantity)) {
        throw new BadRequestException('Return quantity is outside the purchased quantity.');
      }

      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [
        String(buyerId), key,
      ]);
      const existingByKey = await manager.query(
        `SELECT r.id, r."orderId", r.reason, i.quantity
           FROM public.order_return r
           LEFT JOIN public.order_return_item i ON i."returnId"=r.id
          WHERE r."buyerId" = $1 AND r."requestKey" = $2`,
        [buyerId, key],
      );
      if (existingByKey[0]) {
        if (Number(existingByKey[0].orderId) !== orderId) {
          throw new ConflictException('This requestKey was already used for another order.');
        }
        if (existingByKey[0].reason !== why || Number(existingByKey[0].quantity) !== requestedQty) {
          throw new ConflictException('This requestKey was already used with a different return payload.');
        }
        return this.getReturn(manager, Number(existingByKey[0].id));
      }
      const active = await manager.query(
        `SELECT id FROM public.order_return
          WHERE "orderId" = $1 AND status NOT IN ('rejected','closed') FOR UPDATE`,
        [orderId],
      );
      if (active[0]) throw new ConflictException('An active return already exists for this order.');
      const [returned] = await manager.query(
        `SELECT COALESCE(SUM(i.quantity),0)::int AS quantity
           FROM public.order_return_item i
           JOIN public.order_return r ON r.id=i."returnId"
          WHERE r."orderId"=$1 AND r.status NOT IN ('rejected')
            AND (r.status <> 'closed' OR r."reviewApproved" = true)`,
        [orderId],
      );
      if (Number(returned?.quantity || 0) + requestedQty > Number(order.quantity)) {
        throw new ConflictException('Requested quantity exceeds the remaining returnable order quantity.');
      }

      const inserted = queryRows(await manager.query(
        `INSERT INTO public.order_return ("orderId","buyerId","sellerId","requestKey",reason,status)
         VALUES ($1,$2,$3,$4,$5,'requested') RETURNING id`,
        [orderId, buyerId, Number(order.sellerId), key, why],
      ));
      const returnId = Number(inserted[0].id);
      const [allocation] = await manager.query(
        `SELECT "stockLocationId" FROM public.pos_stock_allocation WHERE "orderId" = $1`,
        [orderId],
      );
      const [parcel] = await manager.query(
        `SELECT id FROM public.parcel WHERE "orderId"=$1 ORDER BY id LIMIT 1`,
        [orderId],
      );
      await manager.query(
        `UPDATE public.order_return SET "parcelId"=$2 WHERE id=$1`,
        [returnId, parcel?.id ?? null],
      );
      await manager.query(
        `INSERT INTO public.order_return_item
          ("returnId","productId",quantity,"originalStockLocationId",disposition)
         VALUES ($1,$2,$3,$4,'pending')`,
        [returnId, Number(order.productId), requestedQty, allocation?.stockLocationId ?? null],
      );
      await this.recordEvent(manager, returnId, 'return_requested', `request:${key}`, buyerId, 'buyer', null, null, why);
      return this.getReturn(manager, returnId);
    });
  }

  async reviewReturn(returnId: number, actorId: number, role: RoleContext, approve: boolean, note?: string) {
    this.assertAdmin(role);
    return this.dataSource.transaction(async (manager) => {
      const [item] = await manager.query(
        `SELECT id,status,"orderId" FROM public.order_return WHERE id = $1 FOR UPDATE`, [returnId],
      );
      if (!item) throw new NotFoundException('Return not found');
      if (item.status !== OrderReturnStatus.REQUESTED) {
        if ((approve && item.status === OrderReturnStatus.APPROVED) || (!approve && item.status === OrderReturnStatus.REJECTED)) {
          return this.getReturn(manager, returnId);
        }
        throw new ConflictException('Return is no longer awaiting review.');
      }
      await manager.query(
        `UPDATE public.order_return SET status=$2,"reviewedByUserId"=$3,"reviewedAt"=now(),
          "reviewNote"=$4,"reviewApproved"=$5,"updatedAt"=now() WHERE id=$1`,
        [returnId, approve ? OrderReturnStatus.APPROVED : OrderReturnStatus.REJECTED, actorId, note?.trim() || null, approve],
      );
      await this.recordEvent(manager, returnId, approve ? 'return_approved' : 'return_rejected',
        `review:${returnId}`, actorId, role.roleType, null, null, note || null);
      return this.getReturn(manager, returnId);
    });
  }

  async getMyReverseCarrierAssignments(role: RoleContext, status?: string) {
    if (role?.roleType !== AccountRoleType.TRANSPORT_PROVIDER) throw new ForbiddenException('Active transport-provider role required.');
    const allowed = ['offered', 'accepted', 'declined', 'collected', 'in_transit', 'delivered', 'cancelled'];
    const filter = status?.trim();
    if (filter && !allowed.includes(filter)) throw new BadRequestException('Unknown reverse assignment status.');
    return this.dataSource.query(
      `SELECT a.*, r.status AS "returnStatus", r.reason, r."buyerId", r."sellerId",
              r."orderId", r."parcelId"
         FROM public.order_return_transport_assignment a
         JOIN public.order_return r ON r.id=a."returnId"
        WHERE a."providerId"=$1 AND ($2::varchar IS NULL OR a.status=$2)
        ORDER BY a."createdAt" DESC, a.id DESC`,
      [Number(role.profileId), filter || null],
    );
  }

  async assignReverseCarrier(returnId: number, providerId: number, actorId: number, role: RoleContext, hubId?: number, note?: string) {
    this.assertAdmin(role);
    if (!Number.isSafeInteger(providerId) || providerId < 1) throw new BadRequestException('A valid transport provider is required.');
    return this.dataSource.transaction(async (manager) => {
      const [ret] = await manager.query(`SELECT id,status,"buyerId" FROM public.order_return WHERE id=$1 FOR UPDATE`, [returnId]);
      if (!ret) throw new NotFoundException('Return not found');
      if (ret.status !== OrderReturnStatus.APPROVED) throw new ConflictException('Only an approved return can be assigned to a carrier.');
      const [provider] = await manager.query(
        `SELECT id,status::text AS status FROM public.transport_provider WHERE id=$1 FOR SHARE`, [providerId],
      );
      if (!provider) throw new NotFoundException('Transport provider not found.');
      if (!['verified','active'].includes(provider.status)) throw new ConflictException('Transport provider is not verified and active.');
      if (hubId !== undefined && (!Number.isSafeInteger(hubId) || hubId < 1)) throw new BadRequestException('Invalid hub.');
      if (hubId !== undefined) {
        const [hub] = await manager.query(`SELECT id FROM public.super_agent WHERE id=$1`, [hubId]);
        if (!hub) throw new NotFoundException('Super Agent hub not found.');
      }
      const [existing] = await manager.query(
        `SELECT id,status FROM public.order_return_transport_assignment
          WHERE "returnId"=$1 AND status IN ('offered','accepted','collected','in_transit') FOR UPDATE`, [returnId],
      );
      if (existing) throw new ConflictException('This return already has an active reverse-carrier assignment.');
      const [assignment] = queryRows(await manager.query(
        `INSERT INTO public.order_return_transport_assignment
          ("returnId","providerId","hubId","assignedByUserId",status,note)
         VALUES ($1,$2,$3,$4,'offered',$5) RETURNING id`,
        [returnId, providerId, hubId ?? null, actorId, note?.trim() || null],
      ));
      await this.recordEvent(manager, returnId, 'reverse_carrier_offered', `reverse-offer:${assignment.id}`,
        actorId, role.roleType, 'buyer', 'transport', note?.trim() || null, null, hubId ?? null, Number(assignment.id), providerId, Number(ret.buyerId), providerId);
      return this.getReturn(manager, returnId);
    });
  }

  async cancelReverseCarrierAssignment(assignmentId: number, actorId: number, role: RoleContext, note?: string) {
    this.assertAdmin(role);
    return this.dataSource.transaction(async (manager) => {
      const [assignment] = await manager.query(
        `SELECT id,"returnId",status,"providerId","hubId" FROM public.order_return_transport_assignment
          WHERE id=$1 FOR UPDATE`, [assignmentId],
      );
      if (!assignment) throw new NotFoundException('Reverse assignment not found.');
      const [ret] = await manager.query(
        `SELECT id,status,"buyerId" FROM public.order_return WHERE id=$1 FOR UPDATE`, [Number(assignment.returnId)],
      );
      if (!ret) throw new NotFoundException('Return not found.');
      if (assignment.status === 'cancelled') return this.getReturn(manager, Number(ret.id));
      if (!['offered', 'accepted'].includes(assignment.status) || ret.status !== OrderReturnStatus.APPROVED) {
        throw new ConflictException('Only an offered or accepted assignment can be cancelled before collection.');
      }
      await manager.query(
        `UPDATE public.order_return_transport_assignment SET status='cancelled',
          "cancelledByUserId"=$2,"cancelledAt"=now(),note=COALESCE($3,note),"updatedAt"=now()
          WHERE id=$1`,
        [assignmentId, actorId, note?.trim() || null],
      );
      await this.recordEvent(manager, Number(ret.id), 'reverse_carrier_cancelled', `reverse-cancel:${assignmentId}`,
        actorId, role.roleType, 'buyer', 'transport', note?.trim() || 'Assignment cancelled before collection.',
        null, Number(assignment.hubId) || null, Number(assignment.id), Number(assignment.providerId),
        Number(ret.buyerId), Number(assignment.providerId));
      return this.getReturn(manager, Number(ret.id));
    });
  }

  async respondReverseCarrierAssignment(assignmentId: number, actorId: number, role: RoleContext, accept: boolean, note?: string) {
    if (role?.roleType !== AccountRoleType.TRANSPORT_PROVIDER) throw new ForbiddenException('Active transport-provider role required.');
    return this.dataSource.transaction(async (manager) => {
      const [assignment] = await manager.query(
        `SELECT a.id,a."returnId",a.status,a."providerId",a."hubId",a."collectionEvidenceRef",a."deliveryEvidenceRef",p.status::text AS "providerStatus"
           FROM public.order_return_transport_assignment a
           JOIN public.transport_provider p ON p.id=a."providerId"
          WHERE a.id=$1 FOR UPDATE OF a,p`, [assignmentId],
      );
      if (!assignment) throw new NotFoundException('Reverse assignment not found.');
      if (Number(assignment.providerId) !== Number(role.profileId)) throw new ForbiddenException('This assignment belongs to another transport provider.');
      if (!['verified', 'active'].includes(assignment.providerStatus)) throw new ForbiddenException('This transport provider is no longer active.');
      if (assignment.status === (accept ? 'accepted' : 'declined')) return this.getReturn(manager, Number(assignment.returnId));
      if (assignment.status !== 'offered') throw new ConflictException('This assignment is no longer awaiting a response.');
      await manager.query(
        `UPDATE public.order_return_transport_assignment SET status=$2,
          "acceptedAt"=CASE WHEN $3 THEN now() ELSE "acceptedAt" END,
          note=COALESCE($4,note),"updatedAt"=now() WHERE id=$1`,
        [assignmentId, accept ? 'accepted' : 'declined', accept, note?.trim() || null],
      );
      await this.recordEvent(manager, Number(assignment.returnId), accept ? 'reverse_carrier_accepted' : 'reverse_carrier_declined',
        `reverse-response:${assignmentId}`, actorId, role.roleType, 'buyer', 'transport', note?.trim() || null,
        null, Number(assignment.hubId) || null, Number(assignment.id), Number(assignment.providerId),
        null, Number(assignment.providerId));
      return this.getReturn(manager, Number(assignment.returnId));
    });
  }

  async collectReverseReturn(assignmentId: number, actorId: number, role: RoleContext, evidenceRef: string) {
    if (role?.roleType !== AccountRoleType.TRANSPORT_PROVIDER) throw new ForbiddenException('Active transport-provider role required.');
    this.assertEvidence(evidenceRef);
    return this.dataSource.transaction(async (manager) => {
      const [assignment] = await manager.query(
        `SELECT a.id,a."returnId",a.status,a."providerId",a."hubId",
                a."collectionEvidenceRef",a."deliveryEvidenceRef",p.status::text AS "providerStatus"
           FROM public.order_return_transport_assignment a
           JOIN public.transport_provider p ON p.id=a."providerId"
          WHERE a.id=$1 FOR UPDATE OF a,p`, [assignmentId],
      );
      if (!assignment) throw new NotFoundException('Reverse assignment not found.');
      if (Number(assignment.providerId) !== Number(role.profileId)) throw new ForbiddenException('Only the assigned carrier can collect this return.');
      if (!['verified', 'active'].includes(assignment.providerStatus)) throw new ForbiddenException('This transport provider is no longer active.');
      const [ret] = await manager.query(`SELECT id,status,"buyerId" FROM public.order_return WHERE id=$1 FOR UPDATE`, [Number(assignment.returnId)]);
      if (!ret) throw new NotFoundException('Return not found.');
      if (assignment.status === 'collected' || assignment.status === 'in_transit') {
        if (assignment.collectionEvidenceRef !== evidenceRef.trim()) {
          throw new ConflictException('This collection was already recorded with different evidence.');
        }
        return this.getReturn(manager, Number(ret.id));
      }
      if (assignment.status !== 'accepted' || ret.status !== OrderReturnStatus.APPROVED) {
        throw new ConflictException('Carrier must accept an approved return before collection.');
      }
      await manager.query(
        `UPDATE public.order_return_transport_assignment SET status='collected',
          "collectionEvidenceRef"=$2,"collectedAt"=now(),"updatedAt"=now() WHERE id=$1`,
        [assignmentId, evidenceRef.trim()],
      );
      await manager.query(`UPDATE public.order_return SET status='in_transit',"updatedAt"=now() WHERE id=$1`, [Number(ret.id)]);
      await this.recordEvent(manager, Number(ret.id), 'reverse_carrier_collected', `reverse-collect:${assignmentId}`,
        actorId, role.roleType, 'buyer', 'transport', 'Carrier physically collected return.', evidenceRef.trim(),
        null, assignmentId, Number(assignment.providerId), Number(ret.buyerId), Number(assignment.providerId));
      return this.getReturn(manager, Number(ret.id));
    });
  }

  async deliverReverseReturn(assignmentId: number, actorId: number, role: RoleContext, evidenceRef: string) {
    if (role?.roleType !== AccountRoleType.TRANSPORT_PROVIDER) throw new ForbiddenException('Active transport-provider role required.');
    this.assertEvidence(evidenceRef);
    return this.dataSource.transaction(async (manager) => {
      const [assignment] = await manager.query(
        `SELECT a.id,a."returnId",a.status,a."providerId",a."hubId",
                a."collectionEvidenceRef",a."deliveryEvidenceRef",p.status::text AS "providerStatus"
           FROM public.order_return_transport_assignment a
           JOIN public.transport_provider p ON p.id=a."providerId"
          WHERE a.id=$1 FOR UPDATE OF a,p`, [assignmentId],
      );
      if (!assignment) throw new NotFoundException('Reverse assignment not found.');
      if (Number(assignment.providerId) !== Number(role.profileId)) throw new ForbiddenException('Only the assigned carrier can deliver this return.');
      if (!['verified', 'active'].includes(assignment.providerStatus)) throw new ForbiddenException('This transport provider is no longer active.');
      const [ret] = await manager.query(`SELECT id,status,"sellerId" FROM public.order_return WHERE id=$1 FOR UPDATE`, [Number(assignment.returnId)]);
      if (!ret) throw new NotFoundException('Return not found.');
      if (assignment.status === 'delivered') {
        if (assignment.deliveryEvidenceRef !== evidenceRef.trim()) {
          throw new ConflictException('This delivery was already recorded with different evidence.');
        }
        return this.getReturn(manager, Number(ret.id));
      }
      if (assignment.status !== 'collected' && assignment.status !== 'in_transit') {
        throw new ConflictException('Carrier must collect the return before delivery.');
      }
      if (ret.status !== OrderReturnStatus.IN_TRANSIT) throw new ConflictException('Return is not in transit.');
      await manager.query(
        `UPDATE public.order_return_transport_assignment SET status='delivered',
          "deliveryEvidenceRef"=$2,"deliveredAt"=now(),"updatedAt"=now() WHERE id=$1`,
        [assignmentId, evidenceRef.trim()],
      );
      await this.recordEvent(manager, Number(ret.id), 'reverse_carrier_delivered_to_seller', `reverse-deliver:${assignmentId}`,
        actorId, role.roleType, 'transport', 'seller', 'Carrier reports delivery; seller confirmation is still required.',
        evidenceRef.trim(), Number(assignment.hubId) || null, assignmentId, Number(assignment.providerId), Number(assignment.providerId), Number(ret.sellerId));
      return this.getReturn(manager, Number(ret.id));
    });
  }

  async markInTransit(_returnId: number, _actorId: number, _role: RoleContext, _evidenceRef?: string) {
    // Do not claim a physical dispatch based on a platform role or a caller-
    // supplied evidence string. This transition stays closed until a dedicated
    // reverse assignment can prove the assigned provider's collection event.
    throw new ConflictException(
      'Return dispatch is unavailable until a verified reverse-carrier assignment is recorded.',
    );
  }

  async confirmSellerReceipt(returnId: number, sellerId: number, actorId: number, evidenceRef?: string) {
    if (evidenceRef != null && String(evidenceRef).trim()) this.assertEvidence(evidenceRef);
    return this.dataSource.transaction(async (manager) => {
      const [item] = await manager.query(
        `SELECT id,status,"sellerId" FROM public.order_return WHERE id=$1 FOR UPDATE`, [returnId],
      );
      if (!item) throw new NotFoundException('Return not found');
      if (Number(item.sellerId) !== sellerId) throw new ForbiddenException('Not your return.');
      if (item.status === OrderReturnStatus.RECEIVED || item.status === OrderReturnStatus.INSPECTED ||
          item.status === OrderReturnStatus.CLOSED) return this.getReturn(manager, returnId);
      if (item.status !== OrderReturnStatus.IN_TRANSIT) {
        throw new ConflictException('Return must be in transit before seller receipt can be confirmed.');
      }
      const [assignment] = await manager.query(
        `SELECT id,"providerId","hubId" FROM public.order_return_transport_assignment
          WHERE "returnId"=$1 AND status='delivered' ORDER BY "deliveredAt" DESC LIMIT 1 FOR UPDATE`,
        [returnId],
      );
      if (!assignment) throw new ConflictException('The assigned carrier must record delivery before seller receipt.');

      await manager.query(
        `UPDATE public.order_return SET status='received',"receivedByUserId"=$2,"receivedAt"=now(),"updatedAt"=now() WHERE id=$1`,
        [returnId, actorId],
      );
      await this.recordEvent(manager, returnId, 'seller_physically_received', `seller-receipt:${returnId}`,
        actorId, 'seller', 'transport', 'seller', null, evidenceRef || null, Number(assignment.hubId) || null, Number(assignment.id), Number(assignment.providerId), Number(assignment.providerId), Number(item.sellerId));
      return this.getReturn(manager, returnId);
    });
  }

  async inspectReturn(returnId: number, sellerId: number, actorId: number,
    disposition: OrderReturnDisposition, note?: string) {
    if (!Object.values(OrderReturnDisposition).includes(disposition) ||
        disposition === OrderReturnDisposition.PENDING) {
      throw new BadRequestException('Choose restock, quarantine, or missing.');
    }
    return this.dataSource.transaction(async (manager) => {
      const [returnRow] = await manager.query(
        `SELECT id,status,"sellerId","orderId" FROM public.order_return WHERE id=$1 FOR UPDATE`, [returnId],
      );
      if (!returnRow) throw new NotFoundException('Return not found');
      if (Number(returnRow.sellerId) !== sellerId) throw new ForbiddenException('Not your return.');
      const [item] = await manager.query(
        `SELECT id,"productId",quantity,"originalStockLocationId",disposition,"inventoryMovementId"
           FROM public.order_return_item WHERE "returnId"=$1 FOR UPDATE`, [returnId],
      );
      if (!item) throw new NotFoundException('Return item not found');
      if (returnRow.status === OrderReturnStatus.INSPECTED || returnRow.status === OrderReturnStatus.CLOSED) {
        if (item.disposition === disposition) return this.getReturn(manager, returnId);
        throw new ConflictException('Return inspection has already been recorded.');
      }
      if (returnRow.status !== OrderReturnStatus.RECEIVED) {
        throw new ConflictException('Seller must confirm physical receipt before inspection.');
      }

      let movementId: number | null = null;
      if (disposition === OrderReturnDisposition.RESTOCK) {
        // A delivered return is a NEW inbound movement, never a reversal of
        // the original sale allocation. Both location and compatibility stock
        // totals are updated atomically with its RETURN ledger row.
        const [allocation] = await manager.query(
          `SELECT "productId","stockMode","stockLocationId",quantity
             FROM public.pos_stock_allocation WHERE "orderId"=$1 FOR UPDATE`,
          [Number(returnRow.orderId)],
        );
        if (allocation &&
            (Number(allocation.productId) !== Number(item.productId) ||
             Number(item.quantity) > Number(allocation.quantity))) {
          throw new ConflictException('Return quantity or product does not match the original stock allocation.');
        }

        let locationId: number | null = null;
        let locationBalanceAfter: number | null = null;
        if (allocation) {
          if (allocation.stockMode === 'location_managed' && allocation.stockLocationId != null) {
            locationId = Number(allocation.stockLocationId);
            if (Number(item.originalStockLocationId) !== locationId) {
              throw new ConflictException('Original stock location does not match the order allocation.');
            }
          } else if (allocation.stockMode === 'legacy_shared' && allocation.stockLocationId == null) {
            if (item.originalStockLocationId != null) {
              throw new ConflictException('Legacy stock allocation unexpectedly has a stock location.');
            }
          } else {
            throw new ConflictException('Original stock allocation mode or location is invalid.');
          }
        } else if (item.originalStockLocationId != null) {
          throw new ConflictException('A location-managed return is missing its original stock allocation.');
        }

        const [product] = await manager.query(
          `SELECT id,stock FROM public.product WHERE id=$1 FOR UPDATE`, [Number(item.productId)],
        );
        if (!product) throw new NotFoundException('Product not found during return inspection');
        if (!allocation) {
          const [configuration] = await manager.query(
            `SELECT status FROM public.pos_product_stock_configuration
              WHERE "productId"=$1 FOR UPDATE`, [Number(item.productId)],
          );
          if (configuration?.status === 'active') {
            throw new ConflictException(
              'This legacy order has no original location allocation. Assign and reconcile its return location before restocking.',
            );
          }
        }
        if (locationId != null) {
          const [balance] = await manager.query(
            `SELECT id,quantity FROM public.pos_stock_balance
              WHERE "productId"=$1 AND "stockLocationId"=$2 FOR UPDATE`,
            [Number(item.productId), locationId],
          );
          if (!balance) {
            throw new ConflictException('Original stock-location balance is missing; restock was not posted.');
          }
          const [updatedBalance] = queryRows(await manager.query(
            `UPDATE public.pos_stock_balance SET quantity=quantity+$3,"updatedAt"=now()
              WHERE id=$1 AND "productId"=$2 RETURNING quantity`,
            [Number(balance.id), Number(item.productId), Number(item.quantity)],
          ));
          if (!updatedBalance) throw new ConflictException('Location stock update failed.');
          locationBalanceAfter = Number(updatedBalance.quantity);
        }
        const [updatedProduct] = queryRows(await manager.query(
          `UPDATE public.product SET stock=stock+$2,"updatedAt"=now()
            WHERE id=$1 RETURNING stock`,
          [Number(item.productId), Number(item.quantity)],
        ));
        if (!updatedProduct) throw new ConflictException('Product compatibility stock update failed.');

        const movementParams = [
          Number(item.productId), Number(item.quantity), Number(returnId), locationId,
          locationBalanceAfter, Number(updatedProduct.stock),
          `Return #${returnId} inspected and restocked`, Number(actorId),
        ];
        const requiredMovementIntegers = {
          productId: movementParams[0], quantity: movementParams[1],
          returnId: movementParams[2], balanceAfter: movementParams[5],
          actorId: movementParams[7],
        };
        const invalidMovementFields = Object.entries(requiredMovementIntegers)
          .filter(([, value]) => !Number.isSafeInteger(value)).map(([field]) => field);
        if (invalidMovementFields.length) {
          throw new ConflictException(
            `Return restock ledger data is incomplete (${invalidMovementFields.join(', ')}); no stock movement was posted.`,
          );
        }
        const [movement] = queryRows(await manager.query(
          `INSERT INTO public.inventory_movement
            ("productId",delta,reason,"referenceType","referenceId","stockLocationId",
             "locationBalanceAfter","balanceAfter",note,"createdByUserId")
           VALUES ($1,$2,'return','order_return',$3,$4,$5,$6,$7,$8)
           RETURNING id`,
          movementParams,
        ));
        if (!movement?.id) throw new ConflictException('Return inventory movement was not recorded.');
        movementId = Number(movement.id);
      }

      await manager.query(
        `UPDATE public.order_return_item SET disposition=$2,"inspectionNote"=$3,
          "inventoryMovementId"=$4,"updatedAt"=now() WHERE id=$1`,
        [Number(item.id), disposition, note?.trim() || null, movementId],
      );
      await manager.query(
        `UPDATE public.order_return SET status='inspected',"inspectedByUserId"=$2,
          "inspectedAt"=now(),"inspectionNote"=$3,"updatedAt"=now() WHERE id=$1`,
        [returnId, actorId, note?.trim() || null],
      );
      await this.recordEvent(manager, returnId, 'return_inspected', `inspection:${returnId}`,
        actorId, 'seller', 'seller', 'seller', note?.trim() || disposition);
      return this.getReturn(manager, returnId);
    });
  }

  async closeReturn(returnId: number, actorId: number, role: RoleContext, note?: string) {
    this.assertAdmin(role);
    return this.dataSource.transaction(async (manager) => {
      const [item] = await manager.query(
        `SELECT id,status FROM public.order_return WHERE id=$1 FOR UPDATE`, [returnId],
      );
      if (!item) throw new NotFoundException('Return not found');
      if (item.status === OrderReturnStatus.CLOSED) return this.getReturn(manager, returnId);
      if (item.status !== OrderReturnStatus.INSPECTED && item.status !== OrderReturnStatus.REJECTED) {
        throw new ConflictException('Only inspected or rejected returns can be closed.');
      }
      await manager.query(
        `UPDATE public.order_return SET status='closed',"closedByUserId"=$2,"closedAt"=now(),
          "updatedAt"=now() WHERE id=$1`, [returnId, actorId],
      );
      await this.recordEvent(manager, returnId, 'return_closed', `close:${returnId}`,
        actorId, role.roleType, null, null, note || null);
      return this.getReturn(manager, returnId);
    });
  }

  private assertEvidence(evidenceRef?: string) {
    const value = String(evidenceRef || '').trim();
    if (value.length > 2048) {
      throw new BadRequestException('Custody evidence must be an uploaded Kentexa image URL.');
    }
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      throw new BadRequestException('Custody evidence must be an uploaded Kentexa image URL.');
    }
    // /upload/images returns Cloudinary secure_url values. Do not accept free
    // text, arbitrary external URLs, private payment-proof IDs, or caller paths.
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com' ||
        parsed.username || parsed.password || parsed.port ||
        !/^\/[a-zA-Z0-9_-]+\/image\/upload\//.test(parsed.pathname) ||
        !/\.(?:jpe?g|png|webp|heic|heif)$/i.test(parsed.pathname)) {
      throw new BadRequestException('Custody evidence must be an uploaded Kentexa image URL.');
    }
  }

  private assertAdmin(role: RoleContext) {
    if (role?.roleType !== AccountRoleType.ADMIN && role?.roleType !== AccountRoleType.MANAGER) {
      throw new ForbiddenException('Admin or manager role required.');
    }
  }

  private async transition(returnId: number, actorId: number, actorRole: string,
    from: OrderReturnStatus, to: OrderReturnStatus, event: string, evidenceRef?: string) {
    return this.dataSource.transaction(async (manager) => {
      const [item] = await manager.query(`SELECT id,status FROM public.order_return WHERE id=$1 FOR UPDATE`, [returnId]);
      if (!item) throw new NotFoundException('Return not found');
      if (item.status === to) return this.getReturn(manager, returnId);
      if (item.status !== from) throw new ConflictException('Invalid return lifecycle transition.');
      await manager.query(`UPDATE public.order_return SET status=$2,"updatedAt"=now() WHERE id=$1`, [returnId, to]);
      await this.recordEvent(manager, returnId, event, `${event}:${returnId}`, actorId, actorRole,
        'seller', 'transport', null, evidenceRef || null);
      return this.getReturn(manager, returnId);
    });
  }

  private async recordEvent(manager: any, returnId: number, event: string, key: string,
    actorId: number, role: string, fromType: string | null, toType: string | null, note: string | null, evidenceRef: string | null = null, hubId: number | null = null, returnAssignmentId: number | null = null, providerId: number | null = null, fromId: number | null = null, toId: number | null = null) {
    await manager.query(
      `INSERT INTO public.order_return_custody_event
       ("returnId","eventKind","operationKey","fromCustodianType","toCustodianType","actorUserId","actorRoleType",note,"evidenceRef","hubId","returnTransportAssignmentId","fromCustodianId","toCustodianId")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT ("returnId","operationKey") DO NOTHING`,
      [returnId, event, key, fromType, toType, actorId, role, note, evidenceRef, hubId, returnAssignmentId, fromId, toId],
    );
  }

  private async getReturn(manager: any, returnId: number) {
    const [result] = await manager.query(
      `SELECT r.*, COALESCE(json_agg(i.*) FILTER (WHERE i.id IS NOT NULL),'[]'::json) AS items,
        COALESCE((SELECT json_agg(e.* ORDER BY e."recordedAt") FROM public.order_return_custody_event e
          WHERE e."returnId"=r.id),'[]'::json) AS custody,
        COALESCE((SELECT json_agg(a.* ORDER BY a."createdAt") FROM public.order_return_transport_assignment a
          WHERE a."returnId"=r.id),'[]'::json) AS "reverseAssignments"
       FROM public.order_return r LEFT JOIN public.order_return_item i ON i."returnId"=r.id
       WHERE r.id=$1 GROUP BY r.id`, [returnId],
    );
    return result;
  }
}
