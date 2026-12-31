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

  it('marks the batch arrived only after every parcel is received', async () => {
    const service = build();

    const result = await service.receiveShehena(user, 91, { code: '123456' }, roleContext);

    expect(result.complete).toBe(true);
    expect(result.skipped).toEqual([]);
    expect(service.shehenaCodes.markArrived).toHaveBeenCalledWith(91, null);
  });
});
