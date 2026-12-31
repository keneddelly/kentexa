import { BadRequestException, ConflictException } from '@nestjs/common';
import { SuperAgentsService } from './super-agents.service';
import { SuperAgent } from './entities/super-agent.entity';
import { Payment } from '../payments/entities/payment.entity';

describe('Super Agent legacy COD cash remittance', () => {
  const setup = (held = 1000) => {
    const calls: Array<{ sql: string; params: any[] }> = [];
    const payment = { id: 77 };
    const agent = { id: 5, phone: '+255700000000', user: { phone: '+255700000000' } };
    const paymentRepo = {\n      create: jest.fn((value) => value),\n      save: jest.fn().mockResolvedValue(payment),\n    };\n    const manager: any = {
      query: jest.fn(async (sql: string, params: any[] = []) => {
        calls.push({ sql, params });
        if (sql.includes('SELECT id, "codCashHeld"')) return [{ id: 5, codCashHeld: held }];
        return [];
      }),
      getRepository: jest.fn((entity: any) => entity === SuperAgent
        ? { findOne: jest.fn().mockResolvedValue(agent) }
        : {
            create: jest.fn((value) => value),
            save: jest.fn().mockResolvedValue(payment),
          }),
    };
    const dataSource: any = {
      transaction: jest.fn(async (work) => work(manager)),
    };
    const auditLog: any = { record: jest.fn().mockResolvedValue(undefined) };
    const service = Object.create(SuperAgentsService.prototype) as any;
    service.dataSource = dataSource;
    service.auditLog = auditLog;
    return { service, dataSource, manager, calls, auditLog, payment, paymentRepo };
  };

  it('locks the office and writes payment plus liability reduction inside one transaction', async () => {
    const x = setup(1000);
    const result = await x.service.recordCodCashRemittance(5, {
      amount: 400, paymentMethod: 'bank_transfer', reference: 'BANK-123', adminUserId: 9,
    });
    expect(x.dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(x.calls[0].sql).toContain('FOR UPDATE');
    expect(x.calls[0].params).toEqual([5]);
    expect(x.calls.some((c) => c.sql.includes('UPDATE public.super_agent SET "codCashHeld" = $1'))).toBe(true);
    expect(x.calls.find((c) => c.sql.includes('UPDATE public.super_agent SET "codCashHeld" = $1'))?.params).toEqual([600, 5]);
    expect(result).toEqual({ superAgentId: 5, amountRemitted: 400, codCashHeld: 600, paymentId: 77 });
    expect(x.auditLog.record).toHaveBeenCalledWith(expect.objectContaining({
      action: 'super_agent.cod_cash_remitted',
      newValue: expect.objectContaining({ codCashHeldBefore: 1000, codCashHeldAfter: 600, paymentId: 77 }),
    }));
  });

  it('rejects an amount above the locked current balance without creating a payment', async () => {
    const x = setup(300);
    await expect(x.service.recordCodCashRemittance(5, {
      amount: 400, paymentMethod: 'cash', adminUserId: 9,
    })).rejects.toBeInstanceOf(ConflictException);
    expect(x.paymentRepo.save).not.toHaveBeenCalled();
    expect(x.calls.some((c) => c.sql.includes('UPDATE public.super_agent SET "codCashHeld" = $1'))).toBe(false);
  });

  it('rejects invalid money amounts before opening a transaction', async () => {
    const x = setup();
    await expect(x.service.recordCodCashRemittance(5, {
      amount: 0, paymentMethod: 'cash', adminUserId: 9,
    })).rejects.toBeInstanceOf(BadRequestException);
    await expect(x.service.recordCodCashRemittance(5, {
      amount: 10.123, paymentMethod: 'cash', adminUserId: 9,
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(x.dataSource.transaction).not.toHaveBeenCalled();
  });
});
