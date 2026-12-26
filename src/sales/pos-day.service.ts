import { BadRequestException, ConflictException, Injectable, Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DataSource } from 'typeorm';
import { InAppNotificationService } from '../notifications/in-app-notification.service';
import { ownershipFlag } from '../ownership/ownership-feature-flags.service';
import type { SellerScope } from '../business/seller-scope.service';
import { POS_DAY_TEXT, SaleRow, drawer, saleCashForShift, sumByMethod } from './pos-day';
import { PosStockService } from './pos-stock.service';
import { PosCashierService } from './pos-cashier.service';
import { lockPosCashierShift } from './pos-shift-lock';

/**
 * POS part 2 (owner approved 2026-11-03, design "KenteXa POS ya kisasa", board "Zamu"):
 *   Leo        today's POS sales (Tanzania day): total, receipts, by payment method, profit on
 *              goods (cost prices the shop saved), best sellers, expenses.
 *   Matumizi   a shop expense with its reason; cash ones come off the drawer.
 *   Zamu       a cashier opens a shift with starting cash; closing shows what the drawer should
 *              hold, takes the counted cash, keeps the difference and tells the owner in the app.
 * Same seller and workspace rules as the sales themselves. Before migration 1794800000000 the
 * day still shows; shifts and expenses are off.
 */
const DAY = `(now() AT TIME ZONE 'Africa/Dar_es_Salaam')::date`;
const LOCAL_DAY = (col: string) => `((${col}) AT TIME ZONE 'Africa/Dar_es_Salaam')::date`;
const tzs = (v: unknown) => `TZS ${Math.round(Number(v) || 0).toLocaleString('en-US')}`;

@Injectable()
export class PosDayService {
  private ready = false;
  private checkedAt = 0;

  constructor(
    private readonly db: DataSource,
    @Optional() private readonly notifications?: InAppNotificationService,
    @Optional() private readonly stock?: PosStockService,
    @Optional() private readonly cashiers?: PosCashierService,
  ) {}

  /** The column that says which cashier made a sale: the one on duty when known (after migration 1795000000000). */
  private async cashierCol(): Promise<string> {
    return this.cashiers && (await this.cashiers.tablesReady()) ? 'COALESCE(s."cashierUserId", s."createdByUserId")' : 's."createdByUserId"';
  }

  async tablesReady(): Promise<boolean> {
    if (!this.ready && Date.now() - this.checkedAt > 60_000) {
      this.checkedAt = Date.now();
      try {
        const [r] = await this.db.query(`SELECT to_regclass('public.pos_shift') IS NOT NULL AS ok`);
        this.ready = Boolean(r?.ok);
      } catch { this.ready = false; }
    }
    return this.ready;
  }

  /** The same workspace rule as SalesService.saleWs, as SQL on alias `a` (param index next). */
  private ws(scope: SellerScope | undefined, alias: string, params: any[]): string {
    if (!scope || (scope as any).delegated || !ownershipFlag('SALE_WORKSPACE_ENFORCE')) return '';
    if (scope.workspaceId == null) return ` AND ${alias}."workspaceId" IS NULL`;
    params.push(scope.workspaceId);
    return ` AND ${alias}."workspaceId" = $${params.length}::int`;
  }

  private async salesOf(
    sellerId: number, scope: SellerScope | undefined, extra: string, extraParams: any[],
    includeVoided = false,
  ): Promise<Array<SaleRow & { id: number }>> {
    const params: any[] = [sellerId, ...extraParams];
    const w = this.ws(scope, 's', params);
    const statuses = includeVoided ? "s.status IN ('completed', 'voided')" : "s.status = 'completed'";
    return this.db.query(`
      SELECT s.id, s.total, s."paymentMethod", s."amountPaid", s."changeDue", s."balanceDue", s.payments
        FROM public.sale s
       WHERE s."sellerId" = $1::int AND ${statuses} AND s.channel = 'local_pos' ${extra}${w}`, params);
  }

  async today(sellerId: number, userId: number, scope?: SellerScope) {
    const sales = await this.salesOf(sellerId, scope, `AND ${LOCAL_DAY('COALESCE(s."soldAt", s."createdAt")')} = ${DAY}`, []);
    const ids = sales.map((s) => Number(s.id));
    const total = sales.reduce((sum, s) => sum + Number(s.total || 0), 0);
    let profit: number | null = null;
    let top: Array<{ name: string; qty: number }> = [];
    if (ids.length) {
      const [p] = await this.db.query(`
        WITH item_cost AS (
          SELECT i."saleId",
                 COUNT(*)::int AS "itemCount",
                 COUNT(*) FILTER (WHERE i."costPriceSnapshot" IS NOT NULL)::int AS "knownCostCount",
                 COALESCE(SUM(i."lineTotal" - i."costPriceSnapshot" * i.quantity)
                   FILTER (WHERE i."costPriceSnapshot" IS NOT NULL), 0) AS item_profit,
                 COALESCE(SUM(i."lineDiscount"), 0) AS "lineDiscount"
            FROM public.sale_item i
           WHERE i."saleId" = ANY($1::int[])
           GROUP BY i."saleId"
        )
        SELECT SUM(ic."itemCount")::int AS "itemCount",
               SUM(ic."knownCostCount")::int AS "knownCostCount",
               COALESCE(SUM(ic.item_profit - GREATEST(s."discountAmount" - ic."lineDiscount", 0)), 0) AS profit
          FROM item_cost ic
          JOIN public.sale s ON s.id = ic."saleId"`, [ids]);
      // Never present a partial or reconstructed margin as the day's profit.
      // Older rows deliberately remain NULL until a genuine historical cost exists.
      profit = Number(p?.itemCount) > 0 && Number(p.itemCount) === Number(p.knownCostCount)
        ? Math.round(Number(p.profit)) : null;
      top = (await this.db.query(`
        SELECT i."productName" AS name, SUM(i.quantity)::int AS qty FROM public.sale_item i
         WHERE i."saleId" = ANY($1::int[]) GROUP BY i."productName" ORDER BY qty DESC, name ASC LIMIT 5`, [ids]))
        .map((r: any) => ({ name: r.name, qty: Number(r.qty) }));
    }
    // Per cashier (owner 2026-11-03: several cashiers on one till).
    let byCashier: Array<{ userId: number; name: string; total: number; receipts: number }> = [];
    if (ids.length) {
      const col = await this.cashierCol();
      byCashier = (await this.db.query(`
        SELECT ${col} AS "userId", COALESCE(u.name, u.phone) AS name, SUM(s.total) AS total, COUNT(*)::int AS receipts
          FROM public.sale s LEFT JOIN public."user" u ON u.id = ${col}
         WHERE s.id = ANY($1::int[]) GROUP BY 1, 2 ORDER BY total DESC`, [ids]))
        .map((r: any) => ({ userId: Number(r.userId), name: r.name || 'Mhudumu', total: Math.round(Number(r.total)), receipts: Number(r.receipts) }));
    }
    const ready = await this.tablesReady();
    let expenses: any[] = [];
    let shift: any = null;
    if (ready) {
      const params: any[] = [sellerId];
      const w = this.ws(scope, 'e', params);
      expenses = (await this.db.query(`
        SELECT e.id, e.amount, e.reason, e."paidFrom", e."createdAt" FROM public.pos_expense e
         WHERE e."sellerId" = $1::int AND ${LOCAL_DAY('e."createdAt"')} = ${DAY}${w} ORDER BY e.id DESC`, params))
        .map((e: any) => ({ ...e, id: Number(e.id), amount: Number(e.amount) }));
      shift = await this.openShiftView(sellerId, userId, scope);
    }
    return {
      ready,
      receipts: sales.length,
      total: Math.round(total),
      byMethod: sumByMethod(sales),
      profit,
      top,
      byCashier,
      expenses,
      expensesTotal: expenses.reduce((s, e) => s + e.amount, 0),
      shift,
    };
  }

  /** The cashier's open shift with the drawer so far (null when none is open). */
  private async openShiftView(sellerId: number, userId: number, scope?: SellerScope) {
    const params: any[] = [sellerId, userId];
    const w = this.ws(scope, 'sh', params);
    const [sh] = await this.db.query(`SELECT * FROM public.pos_shift sh WHERE sh."sellerId" = $1::int AND sh."openedByUserId" = $2::int AND sh.status = 'open'${w}`, params);
    if (!sh) return null;
    const parts = await this.shiftParts(sellerId, userId, sh, scope);
    return {
      id: Number(sh.id), openedAt: sh.openedAt, openingFloat: Number(sh.openingFloat),
      cashSales: parts.cashSales, cashDebtPayments: parts.cashDebtPayments, cashExpenses: parts.cashExpenses,
      expected: drawer(Number(sh.openingFloat), parts.cashSales, parts.cashDebtPayments, parts.cashExpenses).expected,
    };
  }

  private async shiftParts(sellerId: number, userId: number, sh: any, scope?: SellerScope) {
    const col = await this.cashierCol();
    const sales = await this.salesOf(sellerId, scope,
      `AND ${col} = $2::int AND COALESCE(s."soldAt", s."createdAt") >= $3::timestamptz`, [userId, sh.openedAt], true);
    const cashSales = Math.round(sales.reduce((sum, s) => sum + saleCashForShift(s), 0) * 100) / 100;
    const [ex] = await this.db.query(`SELECT COALESCE(SUM(amount), 0) AS cash FROM public.pos_expense
      WHERE "shiftId" = $1::int AND "paidFrom" = 'cash'`, [sh.id]);
    // POS part 3: customer debts paid in cash come in; cash paid to suppliers goes out.
    const debt = this.stock ? await this.stock.shiftCash(sellerId, userId, sh.openedAt, scope) : { debtIn: 0, supplierOut: 0 };
    return { cashSales, cashDebtPayments: debt.debtIn, cashExpenses: (Number(ex?.cash) || 0) + debt.supplierOut };
  }

  async openShift(sellerId: number, userId: number, openingFloat: unknown, scope?: SellerScope) {
    if (!(await this.tablesReady())) throw new BadRequestException(POS_DAY_TEXT.notReady);
    const float = Number(openingFloat ?? 0);
    if (!Number.isSafeInteger(float) || float < 0 || float > 100_000_000) throw new BadRequestException(POS_DAY_TEXT.badAmount);
    const opened = await this.db.transaction(async (manager) => {
      // Serialize opening with sale creation and shift closing for this cashier.
      await lockPosCashierShift(manager, sellerId, userId);
      const rows = await manager.query(`
        INSERT INTO public.pos_shift ("sellerId", "workspaceId", "openedByUserId", "openingFloat")
        VALUES ($1::int, $2::int, $3::int, $4::numeric) ON CONFLICT DO NOTHING RETURNING id`,
        [sellerId, scope?.workspaceId ?? null, userId, float]);
      if (!rows?.length) throw new BadRequestException(POS_DAY_TEXT.alreadyOpen);
      return rows[0];
    });
    return this.openShiftView(sellerId, userId, scope);
  }

  async addExpense(sellerId: number, userId: number, body: { amount?: unknown; reason?: unknown; paidFrom?: unknown; operationKey?: unknown }, scope?: SellerScope) {
    if (!(await this.tablesReady())) throw new BadRequestException(POS_DAY_TEXT.notReady);
    const amount = Number(body?.amount);
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 100_000_000) throw new BadRequestException(POS_DAY_TEXT.badAmount);
    const reason = String(body?.reason ?? '').trim().slice(0, 120);
    if (reason.length < 3) throw new BadRequestException(POS_DAY_TEXT.badReason);
    const paidFrom = body?.paidFrom === 'mobile' ? 'mobile' : 'cash';
    const operationKey = body?.operationKey == null || body.operationKey === '' ? null : String(body.operationKey).trim();
    if (operationKey && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(operationKey)) {
      throw new BadRequestException('Kitambulisho cha matumizi si sahihi.');
    }
    const payloadHash = operationKey ? createHash('sha256').update(JSON.stringify({
      sellerId, userId, workspaceId: scope?.workspaceId ?? null, amount, reason, paidFrom,
    })).digest('hex') : null;
    return this.db.transaction(async (manager) => {
      if (operationKey) {
        const workspaceId = scope?.workspaceId ?? null;
        await manager.query('SELECT pg_advisory_xact_lock(hashtext($1::text))', [
          `pos-expense:${sellerId}:${workspaceId ?? 'legacy'}:${operationKey}`,
        ]);
        const [prior] = await manager.query(`
          SELECT id,amount,reason,"paidFrom","createdAt","payloadHash"
            FROM public.pos_expense
           WHERE "sellerId"=$1::int AND "workspaceId" IS NOT DISTINCT FROM $2::int
             AND "operationKey"=$3::uuid
           FOR UPDATE
        `, [sellerId, workspaceId, operationKey]);
        if (prior) {
          if (String(prior.payloadHash ?? '').trim() !== payloadHash) {
            throw new ConflictException('This POS expense operation key was already used with a different payload.');
          }
          return { ...prior, id: Number(prior.id), amount: Number(prior.amount), idempotentReplay: true };
        }
      }
      // Expenses affect expected drawer cash, so they share the same
      // transaction-scoped cashier lock as sales, debt payments and shift close.
      await lockPosCashierShift(manager, sellerId, userId);
      const params: any[] = [sellerId, userId];
      const w = this.ws(scope, 'sh', params);
      const [sh] = await manager.query(`SELECT sh.id FROM public.pos_shift sh
        WHERE sh."sellerId" = $1::int AND sh."openedByUserId" = $2::int AND sh.status = 'open'${w}
        FOR UPDATE`, params);
      if (!sh) {
        const latestParams: any[] = [sellerId, userId];
        const latestScope = this.ws(scope, 'sh', latestParams);
        const [latest] = await manager.query(`SELECT sh.status FROM public.pos_shift sh
          WHERE sh."sellerId" = $1::int AND sh."openedByUserId" = $2::int${latestScope}
          ORDER BY sh.id DESC LIMIT 1`, latestParams);
        if (latest?.status === 'closed') {
          throw new BadRequestException('Cashier shift is closed. Open a new shift before recording another POS expense.');
        }
      }
      const [row] = await manager.query(`
        INSERT INTO public.pos_expense
          ("sellerId", "workspaceId", "shiftId", amount, reason, "paidFrom", "createdByUserId", "operationKey", "payloadHash")
        VALUES ($1::int, $2::int, $3::int, $4::numeric, $5::varchar, $6::varchar, $7::int, $8::uuid, $9::char(64))
        RETURNING id, amount, reason, "paidFrom", "createdAt"`,
        [sellerId, scope?.workspaceId ?? null, sh?.id ?? null, amount, reason, paidFrom, userId, operationKey, payloadHash]);
      return { ...row, id: Number(row.id), amount: Number(row.amount), idempotentReplay: false };
    });
  }

  async closeShift(sellerId: number, userId: number, body: { countedCash?: unknown; note?: unknown }, scope?: SellerScope) {
    if (!(await this.tablesReady())) throw new BadRequestException(POS_DAY_TEXT.notReady);
    const counted = Number(body?.countedCash);
    if (!Number.isSafeInteger(counted) || counted < 0 || counted > 1_000_000_000) throw new BadRequestException(POS_DAY_TEXT.badAmount);
    const note = typeof body?.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 200) : null;
    const result = await this.db.transaction(async (manager) => {
      // Use the same transaction-scoped advisory lock as createSale(). This
      // creates a strict boundary: earlier local POS sales commit before the
      // drawer snapshot; later sales start only after the shift is closed.
      await lockPosCashierShift(manager, sellerId, userId);
      const params: any[] = [sellerId, userId];
      const w = this.ws(scope, 'sh', params);
      // Hold the shift row until the drawer snapshot and close status commit.
      // addExpense takes the same lock before attaching a new expense.
      const [sh] = await manager.query(`SELECT sh.* FROM public.pos_shift sh
        WHERE sh."sellerId" = $1::int AND sh."openedByUserId" = $2::int AND sh.status = 'open'${w}
        FOR UPDATE`, params);
      if (!sh) throw new BadRequestException(POS_DAY_TEXT.noShift);
      const parts = await this.shiftParts(sellerId, userId, sh, scope);
      const d = drawer(Number(sh.openingFloat), parts.cashSales, parts.cashDebtPayments, parts.cashExpenses, counted);
      const [closed] = await manager.query(`
        UPDATE public.pos_shift SET status = 'closed', "closedAt" = now(), "closedByUserId" = $2::int,
          "cashSales" = $3::numeric, "cashDebtPayments" = $4::numeric, "cashExpenses" = $5::numeric,
          "expectedCash" = $6::numeric, "countedCash" = $7::numeric, difference = $8::numeric, note = $9::varchar
         WHERE id = $1::int AND status = 'open' RETURNING *`,
        [sh.id, userId, parts.cashSales, parts.cashDebtPayments, parts.cashExpenses, d.expected, counted, d.difference, note]);
      if (!closed) throw new BadRequestException(POS_DAY_TEXT.noShift);
      return { sh, closed, parts, expected: d.expected, difference: d.difference };
    });
    // Notifications are external side effects and must remain outside the DB transaction.
    const [who] = await this.db.query(`SELECT name FROM public."user" WHERE id = $1::int`, [userId]).catch(() => []);
    const diff = Number(result.difference);
    const diffText = diff === 0 ? 'Sawa kabisa' : diff < 0 ? `Pungufu ${tzs(-diff)}` : `Ziada ${tzs(diff)}`;
    await this.notifications?.notify({
      userId: sellerId, type: 'pos_shift_closed', title: 'Zamu imefungwa',
      body: `${who?.name || 'Mhudumu'}: droo ${tzs(result.expected)}, amehesabu ${tzs(counted)}. ${diffText}.${note ? ` ${note}` : ''}`,
      actionPage: 'POS', sourceType: 'pos_shift', sourceId: Number(result.sh.id),
    }).catch(() => undefined);
    return { id: Number(result.closed.id), expected: result.expected, counted, difference: result.difference,
      cashSales: result.parts.cashSales, cashExpenses: result.parts.cashExpenses, openingFloat: Number(result.sh.openingFloat) };
  }

  async shifts(sellerId: number, scope?: SellerScope) {
    if (!(await this.tablesReady())) return [];
    const params: any[] = [sellerId];
    const w = this.ws(scope, 'sh', params);
    const rows: any[] = await this.db.query(`
      SELECT sh.*, u.name AS "cashierName" FROM public.pos_shift sh LEFT JOIN public."user" u ON u.id = sh."openedByUserId"
       WHERE sh."sellerId" = $1::int${w} ORDER BY sh.id DESC LIMIT 30`, params);
    return rows.map((r) => ({
      id: Number(r.id), cashierName: r.cashierName, status: r.status, openedAt: r.openedAt, closedAt: r.closedAt,
      openingFloat: Number(r.openingFloat), expectedCash: r.expectedCash == null ? null : Number(r.expectedCash),
      countedCash: r.countedCash == null ? null : Number(r.countedCash), difference: r.difference == null ? null : Number(r.difference), note: r.note,
    }));
  }
}
