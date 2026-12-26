import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import api from '../../api/api';
import POS, { payTotals, receiptText, stockStop } from './POS';
import { listQueue, enqueueSale, __resetPosOfflineForTests, saveCatalog, loadCatalog, takeFromCatalog, saveSession, saveSaleLocationOptions, syncQueue, retryFailed } from '../../utils/posOffline';

jest.mock('../../api/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('../components/BackBar', () => ({ title }) => <div>{title}</div>);
jest.mock('../../onboarding/FeatureTour', () => () => null);
jest.mock('../../onboarding/TourTrigger', () => () => null);
jest.mock('../utils/isAppleMobile', () => ({ isAppleMobile: () => true }));

const PRODUCTS = [
  { id: 1, name: 'Sukari 1kg', displayPrice: 3200, stock: 48, isActive: true, availableInStore: true, barcode: '600123' },
  { id: 2, name: 'Maji 1.5L', displayPrice: 1000, stock: 2, isActive: true, availableInStore: true },
];
const CTX = { userId: 70, accountRoleId: 7, roleType: 'seller', displayName: 'BIS Store' };

beforeEach(() => {
  jest.clearAllMocks();
  __resetPosOfflineForTests();
  try { localStorage.clear(); } catch { /* none */ }
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => true });
  api.get.mockImplementation((url) => Promise.resolve(url === '/products/my/products' ? { data: PRODUCTS } : { data: { today: { total: 50000 } } }));
});

test('split payment: change only comes out of cash; WhatsApp receipt text', () => {
  expect(payTotals(13200, [{ method: 'cash', amount: '10000' }, { method: 'mpesa', amount: '3200' }])).toMatchObject({ paid: 13200, left: 0, change: 0 });
  expect(payTotals(13200, [{ method: 'cash', amount: '15000' }])).toMatchObject({ left: 0, change: 1800, overNonCash: false });
  expect(payTotals(13200, [{ method: 'mpesa', amount: '15000' }])).toMatchObject({ overNonCash: true });
  expect(receiptText({ shopName: 'BIS Store', receiptNumber: 'R-1', cashier: 'Asha', items: [{ name: 'Sukari', quantity: 2, unitPrice: 3200 }],
    total: 6400, payments: [{ method: 'mpesa', amount: 6400 }], balanceDue: 0, change: 0 })).toContain('M-Pesa TZS 6,400');
});


test('offline catalogue subtracts every repeated line for the same product', async () => {
  await saveCatalog([{ id: 1, name: 'Sukari 1kg', stock: 10 }]);
  await takeFromCatalog([
    { productId: 1, quantity: 2 },
    { productId: 1, quantity: 3 },
  ]);
  const catalog = await loadCatalog();
  expect(catalog.products[0].stock).toBe(5);
});

test('online: a split payment goes to the server with its own id and both parts', async () => {
  api.post.mockResolvedValue({ data: { id: 9, receiptNumber: 'R-9', balanceDue: 0, items: [] } });
  render(<POS onNavigate={jest.fn()} activeContext={CTX} currentUser={{ name: 'Asha' }} />);
  fireEvent.click(await screen.findByTestId('pos-product-1'));
  fireEvent.click(screen.getByTestId('pos-product-1'));
  fireEvent.click(screen.getByTestId('pos-product-2'));
  expect(screen.getByTestId('pos-total')).toHaveTextContent('TZS 7,400');
  fireEvent.click(screen.getByTestId('pos-pay'));
  fireEvent.change(screen.getByTestId('pos-amount-0'), { target: { value: '5000' } });
  expect(screen.getByTestId('pos-pay-state')).toHaveTextContent('Bado TZS 2,400');
  fireEvent.click(screen.getByTestId('pos-add-method'));
  expect(screen.getByTestId('pos-pay-state')).toHaveTextContent('Imelipwa yote');
  fireEvent.click(screen.getByTestId('pos-confirm'));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/sales', expect.objectContaining({
    channel: 'local_pos', amountPaid: 7400,
    payments: [{ method: 'cash', amount: 5000 }, { method: 'mpesa', amount: 2400 }],
    clientSaleId: expect.stringMatching(/^[0-9a-f-]{36}$/),
  })));
  expect(await screen.findByTestId('pos-receipt')).toHaveTextContent('Risiti R-9');
});

test('location-managed POS product requires cashier location selection and sends it with the sale', async () => {
  api.get.mockImplementation((url) => Promise.resolve(
    url === '/products/my/products' ? { data: PRODUCTS }
      : url === '/sales/pos/stock/location/sale-options'
        ? { data: { locations: [{ id: 7, label: 'Mahali #7' }, { id: 8, label: 'Mahali #8' }], managedProductIds: [1] } }
        : { data: { today: { total: 0 } } },
  ));
  api.post.mockResolvedValue({ data: { id: 12, receiptNumber: 'R-12', balanceDue: 0, items: [] } });
  render(<POS onNavigate={jest.fn()} activeContext={CTX} currentUser={{ name: 'Asha' }} />);
  fireEvent.click(await screen.findByTestId('pos-product-1'));
  fireEvent.click(screen.getByTestId('pos-pay'));
  expect(await screen.findByTestId('pos-stock-location')).toBeInTheDocument();

  fireEvent.click(screen.getByTestId('pos-confirm'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Chagua stoo hai');
  expect(api.post).not.toHaveBeenCalled();

  fireEvent.change(screen.getByTestId('pos-stock-location'), { target: { value: '8' } });
  fireEvent.click(screen.getByTestId('pos-confirm'));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/sales', expect.objectContaining({
    stockLocationId: 8,
    items: [expect.objectContaining({ productId: 1, quantity: 1 })],
  })));
});

test('Deni needs the customer and leaves the rest owed', async () => {
  api.post.mockResolvedValue({ data: { id: 10, receiptNumber: 'R-10', balanceDue: 1200, items: [] } });
  render(<POS onNavigate={jest.fn()} activeContext={CTX} currentUser={{ name: 'Asha' }} />);
  fireEvent.click(await screen.findByTestId('pos-product-1'));
  fireEvent.click(screen.getByTestId('pos-pay'));
  fireEvent.change(screen.getByTestId('pos-amount-0'), { target: { value: '2000' } });
  fireEvent.click(screen.getByTestId('pos-credit'));
  fireEvent.click(screen.getByTestId('pos-confirm'));
  expect(await screen.findByRole('alert')).toHaveTextContent('jina na simu');
  fireEvent.change(screen.getAllByLabelText('Jina la mteja')[0], { target: { value: 'Neema' } });
  fireEvent.change(screen.getAllByLabelText('Jina la mteja')[0], { target: { value: 'Neema' } });
  fireEvent.change(screen.getAllByLabelText('Simu ya mteja')[0], { target: { value: '0712345678' } });
  fireEvent.click(screen.getByTestId('pos-confirm'));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/sales', expect.objectContaining({ credit: true, amountPaid: 2000, customerName: 'Neema' })));
  expect(await screen.findByTestId('pos-receipt')).toHaveTextContent('Deni');
});

test('balance collection records the actual tender selected by the cashier', async () => {
  api.post.mockResolvedValueOnce({ data: {
    id: 18, receiptNumber: 'R-18', balanceDue: 1200, total: 3200, amountPaid: 2000,
    isCod: false, items: [{ productId: 1, productName: 'Sukari 1kg', quantity: 1, unitPrice: 3200 }],
  } });
  render(<POS onNavigate={jest.fn()} activeContext={CTX} currentUser={{ name: 'Asha' }} />);
  fireEvent.click(await screen.findByTestId('pos-product-1'));
  fireEvent.click(screen.getByTestId('pos-pay'));
  fireEvent.change(screen.getByTestId('pos-amount-0'), { target: { value: '2000' } });
  fireEvent.click(screen.getByTestId('pos-credit'));
  fireEvent.change(screen.getAllByLabelText('Jina la mteja')[0], { target: { value: 'Neema' } });
  fireEvent.change(screen.getAllByLabelText('Simu ya mteja')[0], { target: { value: '0712345678' } });
  fireEvent.click(screen.getByTestId('pos-confirm'));
  await screen.findByTestId('pos-receipt');
  fireEvent.change(screen.getByTestId('pos-balance-method'), { target: { value: 'mpesa' } });
  api.post.mockResolvedValueOnce({ data: { id: 18, balanceDue: 0, amountPaid: 3200, payments: [
    { method: 'cash', amount: 2000, reference: null },
    { method: 'mpesa', amount: 1200, reference: null, kind: 'balance_collection' },
  ] } });
  fireEvent.click(screen.getByText('Amelipa salio TZS 1,200'));
  await waitFor(() => expect(api.post).toHaveBeenLastCalledWith('/sales/18/collect-cod-balance', { paymentMethod: 'mpesa' }));
});

test('balance collection retry refreshes the sale after the server already committed it', async () => {
  api.post.mockResolvedValueOnce({ data: {
    id: 19, receiptNumber: 'R-19', balanceDue: 1200, total: 3200, amountPaid: 2000,
    isCod: true, items: [{ productId: 1, productName: 'Sukari 1kg', quantity: 1, unitPrice: 3200 }],
  } });
  render(<POS onNavigate={jest.fn()} activeContext={CTX} currentUser={{ name: 'Asha' }} />);
  fireEvent.click(await screen.findByTestId('pos-product-1'));
  fireEvent.click(screen.getByTestId('pos-pay'));
  fireEvent.change(screen.getByTestId('pos-amount-0'), { target: { value: '2000' } });
  fireEvent.click(screen.getByText('Atalipa akipokea mzigo'));
  fireEvent.change(screen.getAllByLabelText('Jina la mteja')[0], { target: { value: 'Neema' } });
  fireEvent.change(screen.getAllByLabelText('Simu ya mteja')[0], { target: { value: '0712345678' } });
  fireEvent.click(screen.getByTestId('pos-confirm'));
  await screen.findByTestId('pos-receipt');

  api.post.mockRejectedValueOnce({ response: { data: { message: 'No balance is due on this sale' } } });
  api.get.mockImplementation((url) => Promise.resolve(url === '/sales/19'
    ? { data: { id: 19, total: 3200, amountPaid: 3200, balanceDue: 0, payments: [] } }
    : { data: { today: { total: 0 } } }));
  fireEvent.click(screen.getByText('Amelipa salio TZS 1,200'));
  await waitFor(() => expect(screen.getByTestId('pos-receipt')).toBeInTheDocument());
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('without internet: the sale is kept on this computer, then sent once the internet is back', async () => {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => false });
  await saveCatalog([{ id: 1, name: 'Sukari 1kg', price: 3200, stock: 48 }]);
  // This till previously synced the empty location-managed product list.
  // Without a snapshot, offline checkout must fail closed until it reconnects.
  await saveSaleLocationOptions('70:7:0:0:0', { locations: [], managedProductIds: [] });
  render(<POS onNavigate={jest.fn()} activeContext={CTX} currentUser={{ name: 'Asha' }} />);
  expect(await screen.findByTestId('pos-network')).toHaveTextContent('Hakuna mtandao');
  fireEvent.click(await screen.findByTestId('pos-product-1'));
  fireEvent.click(screen.getByTestId('pos-pay'));
  await screen.findByTestId('pos-offline-stock-ready');
  fireEvent.click(screen.getByTestId('pos-confirm'));
  expect(await screen.findByText('Imehifadhiwa kwenye kompyuta hii')).toBeInTheDocument();
  expect(api.post).not.toHaveBeenCalled();
  const q = await listQueue();
  expect(q).toHaveLength(1);
  expect(q[0]).toMatchObject({ userId: 70, accountRoleId: 7, body: expect.objectContaining({ amountPaid: 3200, soldAt: expect.any(String) }) });
  expect(screen.getByTestId('pos-queue')).toHaveTextContent('Mauzo 1 yanasubiri kutumwa');

  api.post.mockResolvedValue({ data: { id: 11, receiptNumber: 'R-11' } });
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => true });
  window.dispatchEvent(new Event('online'));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/sales', expect.objectContaining({ clientSaleId: q[0].clientSaleId })));
  await waitFor(async () => expect(await listQueue()).toHaveLength(0));
});


test('a rejected offline sale can be explicitly retried after the cashier resolves the issue', async () => {
  const clientSaleId = '3f2b8c1e-9a4d-4c6b-8e2f-1a2b3c4d5e6f';
  await enqueueSale({
    clientSaleId, createdAt: new Date().toISOString(),
    body: { clientSaleId, channel: 'local_pos', amountPaid: 3200 },
    userId: CTX.userId, accountRoleId: CTX.accountRoleId, scopeKey: '70:7:0:0:0',
    summary: { total: 3200 },
  });
  api.post
    .mockRejectedValueOnce({ response: { status: 409, data: { message: 'Stoo halina salio la kutosha' } } })
    .mockResolvedValueOnce({ data: { id: 88, receiptNumber: 'R-88' } });

  render(<POS onNavigate={jest.fn()} activeContext={CTX} currentUser={{ name: 'Asha' }} />);
  const retry = await screen.findByRole('button', { name: 'Jaribu tena' });
  expect(screen.getByText(/Stoo halina salio la kutosha/)).toBeInTheDocument();
  fireEvent.click(retry);

  await waitFor(async () => expect(await listQueue()).toHaveLength(0));
  expect(api.post).toHaveBeenCalledTimes(2);
  expect(api.post).toHaveBeenLastCalledWith('/sales', expect.objectContaining({ clientSaleId }));
});

test('a waiting sale of another account or role is never sent from this session', async () => {
  await enqueueSale({ clientSaleId: '3f2b8c1e-9a4d-4c6b-8e2f-1a2b3c4d5e6f', createdAt: new Date().toISOString(), body: { amountPaid: 1, clientSaleId: '3f2b8c1e-9a4d-4c6b-8e2f-1a2b3c4d5e6f' }, userId: 99, accountRoleId: 1, scopeKey: '99:1:0:0:0', summary: { total: 1 } });
  render(<POS onNavigate={jest.fn()} activeContext={CTX} currentUser={{ name: 'Asha' }} />);
  await screen.findByTestId('pos-product-1');
  await new Promise((r) => setTimeout(r, 20));
  expect(api.post).not.toHaveBeenCalled();
});


test('a failed offline sale from another business does not expose its details or retry controls', async () => {
  await enqueueSale({
    clientSaleId: '5f2b8c1e-9a4d-4c6b-8e2f-1a2b3c4d5e6f',
    createdAt: new Date().toISOString(),
    body: { amountPaid: 3200, clientSaleId: '5f2b8c1e-9a4d-4c6b-8e2f-1a2b3c4d5e6f' },
    userId: CTX.userId,
    accountRoleId: CTX.accountRoleId,
    scopeKey: '70:7:0:8:3',
    status: 'failed',
    error: 'PRIVATE SHOP STOCK REJECTION',
    summary: { total: 3200 },
  });
  render(<POS onNavigate={jest.fn()} activeContext={CTX} currentUser={{ name: 'Asha' }} />);
  expect(await screen.findByTestId('pos-queue-blocked')).toHaveTextContent('akaunti au duka jingine');
  expect(screen.queryByText(/PRIVATE SHOP STOCK REJECTION/)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Jaribu tena' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Ondoa' })).not.toBeInTheDocument();
  expect(await listQueue()).toHaveLength(1);
});

test('offline sales from another business are not synced by the same user and role', async () => {
  await enqueueSale({
    clientSaleId: '4f2b8c1e-9a4d-4c6b-8e2f-1a2b3c4d5e6f',
    createdAt: new Date().toISOString(),
    body: { amountPaid: 3200, clientSaleId: '4f2b8c1e-9a4d-4c6b-8e2f-1a2b3c4d5e6f' },
    userId: CTX.userId,
    accountRoleId: CTX.accountRoleId,
    scopeKey: '70:7:0:8:3',
    summary: { total: 3200 },
  });
  render(<POS onNavigate={jest.fn()} activeContext={CTX} currentUser={{ name: 'Asha' }}
    posTeam={{ sellerId: 9, commerceProfileId: 3, businessName: 'BiS' }} />);
  expect(await screen.findByTestId('pos-queue-blocked')).toHaveTextContent('akaunti au duka jingine');
  expect(api.post).not.toHaveBeenCalled();
  expect(await listQueue()).toHaveLength(1);
});

test('opened offline as the installed till: the saved products and the shop name, nothing sent', async () => {
  saveSession({ userId: 70, accountRoleId: 7, shopName: 'BIS Store', cashier: 'Asha' });
  await saveCatalog([{ id: 1, name: 'Sukari 1kg', price: 3200, stock: 48 }]);
  render(<POS onNavigate={jest.fn()} offlineBoot />);
  expect(await screen.findByTestId('pos-product-1')).toHaveTextContent('Sukari 1kg');
  expect(screen.getByText('BIS Store')).toBeInTheDocument();
  expect(api.get).not.toHaveBeenCalled();
});

test('offline installed till restores only its own cached stock locations for a managed POS sale', async () => {
  saveSession({ userId: 70, accountRoleId: 7, shopName: 'BIS Store', cashier: 'Asha' });
  await saveCatalog([{ id: 1, name: 'Sukari 1kg', price: 3200, stock: 48 }]);
  await saveSaleLocationOptions('70:7:0:0:0', {
    locations: [{ id: 17, label: 'Mahali #17' }],
    managedProductIds: [1],
  });
  render(<POS onNavigate={jest.fn()} offlineBoot />);
  fireEvent.click(await screen.findByTestId('pos-product-1'));
  fireEvent.click(screen.getByTestId('pos-pay'));
  expect(await screen.findByTestId('pos-stock-location')).toBeInTheDocument();
  fireEvent.change(screen.getByTestId('pos-stock-location'), { target: { value: '17' } });
  fireEvent.click(screen.getByTestId('pos-confirm'));
  expect(await screen.findByText('Imehifadhiwa kwenye kompyuta hii')).toBeInTheDocument();
  const q = await listQueue();
  expect(q).toHaveLength(1);
  expect(q[0].body).toMatchObject({ stockLocationId: 17, clientSaleId: expect.any(String) });
  expect(api.get).not.toHaveBeenCalled();
});

test('offline installed till refuses checkout when stock-location metadata has never been cached', async () => {
  saveSession({ userId: 70, accountRoleId: 7, shopName: 'BIS Store', cashier: 'Asha' });
  await saveCatalog([{ id: 1, name: 'Sukari 1kg', price: 3200, stock: 48 }]);
  render(<POS onNavigate={jest.fn()} offlineBoot />);
  fireEvent.click(await screen.findByTestId('pos-product-1'));
  fireEvent.click(screen.getByTestId('pos-pay'));
  fireEvent.click(screen.getByTestId('pos-confirm'));
  expect(await screen.findByText(/Unganisha mtandao kwanza ili POS ithibitishe/)).toBeInTheDocument();
  expect(await listQueue()).toHaveLength(0);
  expect(api.post).not.toHaveBeenCalled();
});

test('Weka kando keeps the cart aside and brings it back', async () => {
  render(<POS onNavigate={jest.fn()} activeContext={CTX} currentUser={{ name: 'Asha' }} />);
  fireEvent.click(await screen.findByTestId('pos-product-1'));
  fireEvent.click(screen.getByTestId('pos-park'));
  expect(await screen.findByTestId('pos-parked')).toHaveTextContent('Kando · 1');
  expect(screen.getByTestId('pos-total')).toHaveTextContent('TZS 0');
  fireEvent.click(screen.getByTestId('pos-parked'));
  fireEvent.click(await screen.findByText(/Mteja · vitu 1/));
  await waitFor(() => expect(screen.getByTestId('pos-total')).toHaveTextContent('TZS 3,200'));
});

test('out of stock cannot be sold; quantity stops at the stock left (owner 2026-11-03)', async () => {
  expect(stockStop({ name: 'Bulb', stock: 0 }, 0)).toBe('"Bulb" imeisha. Ongeza idadi kwenye Stoo kwanza.');
  expect(stockStop({ name: 'Bulb', stock: 2 }, 2)).toBe('"Bulb": zimebaki 2 tu.');
  expect(stockStop({ name: 'Bulb', stock: 2 }, 1)).toBe('');
  api.get.mockImplementation((url) => Promise.resolve(url === '/products/my/products'
    ? { data: [...PRODUCTS, { id: 3, name: 'Nondo', displayPrice: 20000, stock: 0, isActive: true, availableInStore: true }] } : { data: { today: { total: 0 } } }));
  render(<POS onNavigate={jest.fn()} activeContext={CTX} currentUser={{ name: 'Asha' }} />);
  fireEvent.click(await screen.findByTestId('pos-product-3'));
  expect(screen.getByRole('alert')).toHaveTextContent('"Nondo" imeisha');
  fireEvent.click(screen.getByTestId('pos-product-2'));
  fireEvent.click(screen.getByTestId('pos-product-2'));
  fireEvent.click(screen.getByTestId('pos-product-2'));
  expect(screen.getByRole('alert')).toHaveTextContent('"Maji 1.5L": zimebaki 2 tu.');
  expect(screen.getByTestId('pos-total')).toHaveTextContent('TZS 2,000');
});

test("a cashier's till reads the products of the profile the server names (owner 2026-11-03)", async () => {
  api.get.mockImplementation((url) => Promise.resolve(url === '/team-invitations/workplaces'
    ? { data: [{ sellerId: 9, commerceProfileId: 3, businessName: 'BiS' }] }
    : url === '/products/my/products' ? { data: PRODUCTS } : { data: { today: { total: 0 } } }));
  render(<POS onNavigate={jest.fn()} activeContext={CTX} currentUser={{ name: 'Dativa' }} posTeam={{ sellerId: 9, commerceProfileId: 8, businessName: 'Bishoo' }} />);
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/products/my/products', { params: { commerceProfileId: 3 } }));
  expect(await screen.findByText('Unauzia BiS')).toBeInTheDocument();
  expect(await screen.findByTestId('pos-product-1')).toBeInTheDocument();
});


test('cashier PIN rejection becomes actionable and refreshes proof only for the original cashier', async () => {
  const clientSaleId = '4a2b8c1e-9a4d-4c6b-8e2f-1a2b3c4d5e6f';
  await enqueueSale({
    clientSaleId, createdAt: new Date().toISOString(),
    body: { clientSaleId, channel: 'local_pos', cashierUserId: 9, cashierPinProof: 'a'.repeat(64) },
    userId: CTX.userId, accountRoleId: CTX.accountRoleId, scopeKey: '70:7:0:0:0',
    summary: { total: 3200 },
  });
  const post = jest.fn().mockRejectedValue({
    response: { status: 403, data: { message: 'PIN ya mhudumu si sahihi au imebadilishwa.' } },
  });
  const result = await syncQueue({ post, isSameTill: () => true });
  expect(result.failed).toBe(1);
  let queued = await listQueue();
  expect(queued[0]).toMatchObject({ status: 'failed', body: { cashierUserId: 9, cashierPinProof: 'a'.repeat(64) } });
  await expect(retryFailed(clientSaleId, { userId: 10, pinProof: 'b'.repeat(64) })).resolves.toBe(false);
  await expect(retryFailed(clientSaleId, { userId: 9, pinProof: 'b'.repeat(64) })).resolves.toBe(true);
  queued = await listQueue();
  expect(queued[0]).toMatchObject({ status: 'waiting', body: { cashierUserId: 9, cashierPinProof: 'b'.repeat(64) } });
});

test('non-PIN 403 remains waiting for permission recovery', async () => {
  const clientSaleId = '5a2b8c1e-9a4d-4c6b-8e2f-1a2b3c4d5e6f';
  await enqueueSale({
    clientSaleId, createdAt: new Date().toISOString(),
    body: { clientSaleId, channel: 'local_pos' },
    userId: CTX.userId, accountRoleId: CTX.accountRoleId, scopeKey: '70:7:0:0:0',
    summary: { total: 3200 },
  });
  const result = await syncQueue({
    post: jest.fn().mockRejectedValue({ response: { status: 403, data: { message: 'POS permission required' } } }),
    isSameTill: () => true,
  });
  expect(result.left).toBe(1);
  expect(result.failed).toBe(0);
  expect((await listQueue())[0].status).toBe('waiting');
});
