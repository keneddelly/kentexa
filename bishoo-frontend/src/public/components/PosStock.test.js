import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import PosStock, { findProducts } from './PosStock';
import api from '../../api/api';

jest.mock('../../api/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));

// jsdom does not consistently expose randomUUID; provide the browser's secure UUID API.
beforeEach(() => {
  jest.clearAllMocks();
  window.sessionStorage.clear();
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: {
      randomUUID: jest.fn(() => '123e4567-e89b-42d3-a456-426614174000'),
      getRandomValues: jest.fn((bytes) => bytes),
    },
  });
});
const products = [{ id: 1, name: 'Mafuta ya kupikia 1L', stock: 4, barcode: '6201', costPrice: 4500 }, { id: 2, name: 'Sabuni ya kufulia', stock: 10 }];

test('search by name or barcode', () => {
  expect(findProducts(products, '6201').map((p) => p.id)).toEqual([1]);
  expect(findProducts(products, 'sabuni').map((p) => p.id)).toEqual([2]);
  expect(findProducts(products, '')).toEqual([]);
});

test('Pokea mzigo: items with cost, supplier unpaid, stock goes up (owner approved 2026-11-03)', async () => {
  api.get.mockResolvedValue({ data: { ready: true, low: [], suppliers: [] } });
  api.post.mockResolvedValue({ data: { id: 1 } });
  const changed = jest.fn();
  await act(async () => { render(<PosStock products={products} onClose={jest.fn()} onStockChanged={changed} />); });
  fireEvent.change(screen.getByLabelText('Msambazaji'), { target: { value: 'Bakhresa' } });
  fireEvent.change(screen.getByTestId('stock-search'), { target: { value: '6201' } });
  fireEvent.keyDown(screen.getByTestId('stock-search'), { key: 'Enter' });
  fireEvent.change(screen.getByLabelText('Idadi ya Mafuta ya kupikia 1L'), { target: { value: '12' } });
  expect(screen.getByTestId('stock-total')).toHaveTextContent('TZS 54,000');
  fireEvent.click(screen.getByLabelText(/Bado sijamlipa msambazaji/));
  await act(async () => { fireEvent.click(screen.getByTestId('stock-receive')); });
  expect(api.post).toHaveBeenCalledWith('/sales/pos/stock/receive', expect.objectContaining({
    supplierName: 'Bakhresa', supplierPhone: undefined,
    items: [{ productId: 1, qty: 12, unitCost: 4500 }], unpaid: true,
    operationKey: '123e4567-e89b-42d3-a456-426614174000',
  }));
  expect(changed).toHaveBeenCalledWith([{ productId: 1, delta: 12 }]);
});


test('Maeneo loads the authenticated workspace stock-location overview', async () => {
  api.get.mockImplementation((url) => {
    if (url === '/sales/pos/stock') return Promise.resolve({ data: { ready: true, low: [], suppliers: [] } });
    if (url === '/sales/pos/stock/location/overview') return Promise.resolve({ data: {
      locations: [{ id: 9, name: 'Rafu kuu', code: 'MAIN', type: 'selling_floor', status: 'active', outletName: 'Duka la Kariakoo' }],
      configurations: [{ productId: 1, productName: 'Mafuta ya kupikia 1L', status: 'prepared', productStock: 4,
        onlineFulfilmentLocationId: 9, balances: [{ stockLocationId: 9, quantity: 4 }] }],
    } });
    return Promise.resolve({ data: {} });
  });
  await act(async () => { render(<PosStock products={products} onClose={jest.fn()} />); });
  fireEvent.click(screen.getByRole('tab', { name: 'Maeneo' }));
  await act(async () => {});
  expect(api.get).toHaveBeenCalledWith('/sales/pos/stock/location/overview');
  fireEvent.change(screen.getByLabelText('Bidhaa ya eneo la stoo'), { target: { value: '1' } });
  expect(screen.getByText('Hali ya bidhaa: Imeandaliwa')).toBeInTheDocument();
  expect(screen.getByText('Rafu kuu: 4')).toBeInTheDocument();
});


test('location stock receipt sends the selected location and active product', async () => {
  const overview = { locations: [{ id: 9, name: 'Rafu kuu', code: 'MAIN', status: 'active', outletName: 'Duka' }],
    configurations: [{ productId: 1, productName: 'Mafuta ya kupikia 1L', status: 'active', productStock: 4,
      balances: [{ stockLocationId: 9, quantity: 4 }] }] };
  api.get.mockImplementation((url) => Promise.resolve({ data: url === '/sales/pos/stock/location/overview' ? overview : { ready: true, low: [], suppliers: [] } }));
  api.post.mockResolvedValue({ data: { id: 22 } });
  await act(async () => { render(<PosStock products={products} onClose={jest.fn()} />); });
  fireEvent.click(screen.getByRole('tab', { name: 'Pokea eneo' }));
  await act(async () => {});
  fireEvent.change(screen.getByLabelText('Eneo la kupokea mzigo'), { target: { value: '9' } });
  fireEvent.change(screen.getByLabelText('Bidhaa ya kupokea eneo'), { target: { value: '1' } });
  fireEvent.change(screen.getByLabelText('Idadi ya kupokea eneo'), { target: { value: '5' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Hifadhi mapokezi ya eneo' })); });
  expect(api.post).toHaveBeenCalledWith('/sales/pos/stock/location/receive', expect.objectContaining({
    stockLocationId: 9, items: [{ productId: 1, qty: 5, unitCost: 0 }],
  }));
});

test('location receipt reuses its operation key after a lost response and remount', async () => {
  const overview = { locations: [{ id: 9, name: 'Rafu kuu', code: 'MAIN', status: 'active', outletName: 'Duka' }],
    configurations: [{ productId: 1, productName: 'Mafuta ya kupikia 1L', status: 'active', productStock: 4,
      balances: [{ stockLocationId: 9, quantity: 4 }] }] };
  api.get.mockImplementation((url) => Promise.resolve({ data: url === '/sales/pos/stock/location/overview' ? overview : { ready: true, low: [], suppliers: [] } }));
  globalThis.crypto.randomUUID
    .mockReturnValueOnce('123e4567-e89b-42d3-a456-426614174000')
    .mockReturnValueOnce('123e4567-e89b-42d3-a456-426614174001');
  api.post.mockRejectedValueOnce(new Error('network lost')).mockResolvedValueOnce({ data: { id: 22 } });

  const first = render(<PosStock products={products} onClose={jest.fn()} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Pokea eneo' }));
  await act(async () => {});
  fireEvent.change(screen.getByLabelText('Eneo la kupokea mzigo'), { target: { value: '9' } });
  fireEvent.change(screen.getByLabelText('Bidhaa ya kupokea eneo'), { target: { value: '1' } });
  fireEvent.change(screen.getByLabelText('Idadi ya kupokea eneo'), { target: { value: '5' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Hifadhi mapokezi ya eneo' })); });
  expect(screen.getByLabelText('Idadi ya kupokea eneo')).toHaveValue('5');
  first.unmount();

  render(<PosStock products={products} onClose={jest.fn()} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Pokea eneo' }));
  await act(async () => {});
  fireEvent.change(screen.getByLabelText('Eneo la kupokea mzigo'), { target: { value: '9' } });
  fireEvent.change(screen.getByLabelText('Bidhaa ya kupokea eneo'), { target: { value: '1' } });
  fireEvent.change(screen.getByLabelText('Idadi ya kupokea eneo'), { target: { value: '5' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Hifadhi mapokezi ya eneo' })); });

  const firstKey = api.post.mock.calls[0][1].operationKey;
  const retryKey = api.post.mock.calls[1][1].operationKey;
  expect(firstKey).toBe('123e4567-e89b-42d3-a456-426614174000');
  expect(retryKey).toBe(firstKey);
});

test('location transfer rejects identical source and destination through the UI', async () => {
  const overview = { locations: [
    { id: 9, name: 'Rafu kuu', code: 'MAIN', status: 'active', outletName: 'Duka' },
    { id: 10, name: 'Ghala', code: 'WH', status: 'active', outletName: 'Duka' },
  ], configurations: [{ productId: 1, productName: 'Mafuta ya kupikia 1L', status: 'active', productStock: 4, balances: [] }] };
  api.get.mockImplementation((url) => Promise.resolve({ data: url === '/sales/pos/stock/location/overview' ? overview : { ready: true, low: [], suppliers: [] } }));
  await act(async () => { render(<PosStock products={products} onClose={jest.fn()} />); });
  fireEvent.click(screen.getByRole('tab', { name: 'Hamisha' }));
  await act(async () => {});
  fireEvent.change(screen.getByLabelText('Bidhaa ya kuhamisha'), { target: { value: '1' } });
  fireEvent.change(screen.getByLabelText('Eneo chanzo'), { target: { value: '9' } });
  expect(screen.getByLabelText('Eneo lengwa')).toHaveValue('');
  expect(screen.getByRole('button', { name: 'Thibitisha uhamisho' })).toBeDisabled();
});
