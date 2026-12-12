import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SalesTray from './SalesTray';
import api from '../../api/api';

jest.mock('../../api/api', () => ({ __esModule: true, default: { get: jest.fn() } }));

test('shows live offers in a tray and opens the item page on tap', async () => {
  api.get.mockResolvedValueOnce({ data: { items: [
    { kind: 'product', id: 7, title: 'Kamera', image: 'k.jpg', regularPrice: 10000, salePrice: 8000, endsAt: null, owner: 'BiS' },
  ] } });
  const onNavigate = jest.fn();
  render(<SalesTray onNavigate={onNavigate} />);
  await waitFor(() => expect(screen.getByTestId('sales-tray-card')).toBeInTheDocument());
  expect(screen.getByText('-20%')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('sales-tray-card'));
  expect(onNavigate).toHaveBeenCalledWith('ProductDetail-7');
});

test('hides itself when there are no offers', async () => {
  api.get.mockResolvedValueOnce({ data: { items: [] } });
  const { container } = render(<SalesTray onNavigate={() => {}} />);
  await waitFor(() => expect(api.get).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});
