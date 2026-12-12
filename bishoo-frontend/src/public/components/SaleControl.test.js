import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SaleControl from './SaleControl';
import api from '../../api/api';

jest.mock('../../api/api', () => ({ __esModule: true, default: { put: jest.fn(), delete: jest.fn() } }));

const product = { id: 9, name: 'Kamera', basePrice: 10000 };

test('saves a sale through the product endpoint', async () => {
  api.put.mockResolvedValueOnce({ data: {} });
  const onChanged = jest.fn();
  render(<SaleControl open kind="product" item={product} onClose={() => {}} onChanged={onChanged} />);
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '8000' } });
  fireEvent.click(screen.getByText('Weka punguzo'));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/products/9/sale', { salePrice: 8000 }));
  expect(onChanged).toHaveBeenCalled();
});

test('shows the server message when the rules refuse the sale', async () => {
  api.put.mockRejectedValueOnce({ response: { data: { message: 'Punguzo lisizidi asilimia 50.' } } });
  render(<SaleControl open kind="product" item={product} onClose={() => {}} />);
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '1000' } });
  fireEvent.click(screen.getByText('Weka punguzo'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Punguzo lisizidi asilimia 50.');
});

test('uses the service endpoint for a service ad', async () => {
  api.put.mockResolvedValueOnce({ data: {} });
  render(<SaleControl open kind="service" item={{ id: 4, title: 'Fundi', price: 20000 }} onClose={() => {}} />);
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '15000' } });
  fireEvent.click(screen.getByText('Weka punguzo'));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/services/my/ads/4/sale', { salePrice: 15000 }));
});
