import { SuperAgentsService } from './super-agents.service';

describe('Super Agent Shehena receiving', () => {
  function build(failTrackingNumber?: string) {
    const service: any = Object.create(SuperAgentsService.prototype);
    service.activeOfficeFor = jest.fn().mockResolvedValue({ id: 22, city: 'Mwanza' });
    service.shehenaCodes = {
      checkReceive: jest.fn().mockResolvedValue({
        withCode: true,
        reason: null,
        trackingNumbers: ['KTX-001', 'KTX-002'],
      }),
      markArrived: jest.fn().mockResolvedValue(undefined),
    };
    service.confirmShipmentArrived = jest.fn().mockImplementation(async (_user, trackingNumber) => {
      if (trackingNumber === failTrackingNumber) throw new Error('receipt failed');
      return { trackingNumber };
    });
    return service;
  }

  const user: any = { id: 7 };
  const roleContext: any = { userId: 7, profileId: 22, roleType: 'super_agent' };

  it('keeps the batch dispatched when at least one parcel receipt fails', async () => {
    const service = build('KTX-002');

    const result = await service.receiveShehena(user, 91, { code: '123456' }, roleContext);

    expect(result).toEqual({
      id: 91,
      received: 1,
      skipped: ['KTX-002'],
      complete: false,
      withCode: true,
    });
    expect(service.shehenaCodes.markArrived).not.toHaveBeenCalled();
  });

  it('allows the owning office to recover a missing code for a dispatched batch', async () => {
    const service: any = Object.create(SuperAgentsService.prototype);
    service.activeOfficeFor = jest.fn().mockResolvedValue({ id: 22, city: 'Mwanza' });
    service.bulkRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 91,
        status: 'dispatched',
        superAgent: { id: 22 },
        lastMileSuperAgent: { phone: '+255700000001' },
        shipmentCode: 'SH-91',
      }),
    };
    service.shehenaCodes = { issue: jest.fn().mockResolvedValue('654321') };
    service.smsService = { sendSms: jest.fn().mockResolvedValue(true) };

    await expect(service.recoverShehenaCode(user, 91, roleContext))
      .resolves.toEqual({ id: 91, handoverCode: '654321', receiverNotified: true });
    expect(service.shehenaCodes.issue).toHaveBeenCalledWith(91);
    expect(service.smsService.sendSms).toHaveBeenCalledWith(
      '+255700000001',
      expect.stringContaining('654321'),
    );
  });

  it('does not let another office recover the handover code', async () => {
    const service: any = Object.create(SuperAgentsService.prototype);
    service.activeOfficeFor = jest.fn().mockResolvedValue({ id: 23, city: 'Arusha' });
    service.bulkRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 91,
        status: 'dispatched',
        superAgent: { id: 22 },
      }),
    };
    service.shehenaCodes = { issue: jest.fn() };
    service.smsService = { sendSms: jest.fn() };

    await expect(service.recoverShehenaCode(user, 91, roleContext)).rejects.toThrow();
    expect(service.shehenaCodes.issue).not.toHaveBeenCalled();
  });

  it('retries only parcels still awaiting receipt after a partial batch attempt', async () => {
    const service = build('KTX-002');
    service.shehenaCodes.checkReceive
      .mockResolvedValueOnce({
        withCode: true, reason: null,
        trackingNumbers: ['KTX-001', 'KTX-002'],
        skippedTrackingNumbers: [],
      })
      .mockResolvedValueOnce({
        withCode: true, reason: null,
        trackingNumbers: ['KTX-002'],
        skippedTrackingNumbers: [],
      });
    await expect(service.receiveShehena(user, 91, { code: '123456' }, roleContext))
      .resolves.toMatchObject({ received: 1, skipped: ['KTX-002'], complete: false });
    await expect(service.receiveShehena(user, 91, { code: '123456' }, roleContext))
      .resolves.toMatchObject({ received: 1, skipped: [], complete: true });
    expect(service.confirmShipmentArrived.mock.calls.map((call: any[]) => call[1]))
      .toEqual(['KTX-001', 'KTX-002', 'KTX-002']);
    expect(service.shehenaCodes.markArrived).toHaveBeenCalledTimes(1);
  });

  it('keeps a batch open when a parcel has an unexpected state', async () => {
    const service = build();
    service.shehenaCodes.checkReceive.mockResolvedValue({
      withCode: true,
      reason: null,
      trackingNumbers: ['KTX-001'],
      skippedTrackingNumbers: ['KTX-002'],
    });

    const result = await service.receiveShehena(user, 91, { code: '123456' }, roleContext);

    expect(result).toEqual({
      id: 91,
      received: 1,
      skipped: ['KTX-002'],
      complete: false,
      withCode: true,
    });
    expect(service.shehenaCodes.markArrived).not.toHaveBeenCalled();
  });

  it('marks the batch arrived only after every parcel is received', async () => {
    const service = build();

    const result = await service.receiveShehena(user, 91, { code: '123456' }, roleContext);

    expect(result.complete).toBe(true);
    expect(result.skipped).toEqual([]);
    expect(service.shehenaCodes.markArrived).toHaveBeenCalledWith(91, null);
  });
});
