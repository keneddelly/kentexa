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
      `SELECT "buyerId","sellerId" FROM public.order_return WHERE id=$1`, [returnId],
    );
    if (!access) throw new NotFoundException('Return not found');
    const isPlatformOperator = role?.roleType === AccountRoleType.ADMIN || role?.roleType === AccountRoleType.MANAGER;
    if (!isPlatformOperator && Number(access.buyerId) !== actorId && Number(access.sellerId) !== actorId) {
      throw new ForbiddenException('Access denied.');
    }
    const [result] = await this.dataSource.query(
      `SELECT r.*, COALESCE(json_agg(i.*) FILTER (WHERE i.id IS NOT NULL),'[]'::json) AS items,
        COALESCE((SELECT json_agg(e.* ORDER BY e."recordedAt") FROM public.order_return_custody_event e
          WHERE e."returnId"=r.id),'[]'::json) AS custody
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

  async markInTransit(returnId: number, actorId: number, role: RoleContext, evidenceRef?: string) {
    this.assertEvidence(evidenceRef);
    // Until reverse-return assignments are linked to a verified provider/hub,
    // only platform operations may advance this transition. A role alone is
    // not proof that the caller has custody of this specific return.
    if (role?.roleType !== AccountRoleType.ADMIN && role?.roleType !== AccountRoleType.MANAGER) {
      throw new ForbiddenException('A verified return-custody assignment is required.');
    }
    return this.transition(returnId, actorId, role.roleType, OrderReturnStatus.APPROVED,
      OrderReturnStatus.IN_TRANSIT, 'return_dispatched', evidenceRef);
  }

  async confirmSellerReceipt(returnId: number, sellerId: number, actorId: number, evidenceRef?: string) {
    this.assertEvidence(evidenceRef);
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
      await manager.query(
        `UPDATE public.order_return SET status='received',"receivedByUserId"=$2,"receivedAt"=now(),"updatedAt"=now() WHERE id=$1`,
        [returnId, actorId],
      );
      await this.recordEvent(manager, returnId, 'seller_physically_received', `seller-receipt:${returnId}`,
        actorId, 'seller', 'transport', null, null, evidenceRef || null);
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
        actorId, 'seller', 'seller', note || disposition, null);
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
    if (value.length < 8 || value.length > 128) {
      throw new BadRequestException('A valid custody evidence reference is required.');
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
        'seller', null, null, evidenceRef || null);
      return this.getReturn(manager, returnId);
    });
  }

  private async recordEvent(manager: any, returnId: number, event: string, key: string,
    actorId: number, role: string, fromType: string | null, toType: string | null, note: string | null, evidenceRef: string | null = null) {
    await manager.query(
      `INSERT INTO public.order_return_custody_event
       ("returnId","eventKind","operationKey","fromCustodianType","toCustodianType","actorUserId","actorRoleType",note,"evidenceRef")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT ("returnId","operationKey") DO NOTHING`,
      [returnId, event, key, fromType, toType, actorId, role, note, evidenceRef],
    );
  }

  private async getReturn(manager: any, returnId: number) {
    const [result] = await manager.query(
      `SELECT r.*, COALESCE(json_agg(i.*) FILTER (WHERE i.id IS NOT NULL),'[]'::json) AS items,
        COALESCE((SELECT json_agg(e.* ORDER BY e."recordedAt") FROM public.order_return_custody_event e
          WHERE e."returnId"=r.id),'[]'::json) AS custody
       FROM public.order_return r LEFT JOIN public.order_return_item i ON i."returnId"=r.id
       WHERE r.id=$1 GROUP BY r.id`, [returnId],
    );
    return result;
  }
}
