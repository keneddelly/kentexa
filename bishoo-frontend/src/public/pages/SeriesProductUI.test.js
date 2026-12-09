import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import SeriesPage from './SeriesPage';
import SeriesProductAccess from '../components/SeriesProductAccess';
import api from '../../api/api';

jest.mock('../../api/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() } }));
jest.mock('../components/GetAppStrip', () => () => null);

// Series linked to a digital product (owner-approved design, 2026-12): reader side and creator side.
const series = {
  id: 7, title: 'Biashara', status: 'published', publisher: 'Amina', episodes: 2, followers: 0, topics: [], path: '/series/7', following: false,
  access: { productId: 9, productTitle: 'Kitabu cha Biashara', freeCount: 1, youHaveAccess: false },
  episodeList: [
    { postId: 1, number: 1, title: 'Utangulizi', summary: 'Sehemu ya kwanza', intent: null, postedAt: null, replies: 0, locked: false },
    { postId: 2, number: 2, title: 'Sehemu ya pili', summary: '', intent: null, postedAt: null, replies: 0, locked: true },
  ],
};

beforeEach(() => jest.clearAllMocks());

test('a locked episode opens the product, a free one opens the post', async () => {
  api.get.mockImplementation((url) => Promise.resolve({ data: url === '/series/7' ? series : [] }));
  const onNavigate = jest.fn();
  await act(async () => { render(<SeriesPage seriesId={7} onNavigate={onNavigate} isLoggedIn />); });
  expect(screen.getByTestId('series-buy')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('series-episode-2'));
  expect(onNavigate).toHaveBeenCalledWith('ProductDetail-9');
  fireEvent.click(screen.getByTestId('series-episode-1'));
  expect(onNavigate).toHaveBeenCalledWith('PostDetail-1');
});

test('a locked episode shows no summary from the post', async () => {
  api.get.mockImplementation((url) => Promise.resolve({ data: url === '/series/7' ? series : [] }));
  await act(async () => { render(<SeriesPage seriesId={7} onNavigate={jest.fn()} isLoggedIn />); });
  expect(screen.getByTestId('series-episode-2')).toHaveAttribute('data-locked', 'true');
  expect(screen.getByTestId('series-episode-2')).toHaveTextContent('Imefungwa');
});

test('a buyer downloads through the server link', async () => {
  const bought = { ...series, access: { ...series.access, youHaveAccess: true } };
  api.get.mockImplementation((url) => Promise.resolve({ data: url === '/series/7' ? bought : url === '/products/9/download' ? { downloadUrl: 'https://files.example/kitabu.pdf', expiresAt: 1 } : [] }));
  window.open = jest.fn();
  await act(async () => { render(<SeriesPage seriesId={7} onNavigate={jest.fn()} isLoggedIn />); });
  await act(async () => { fireEvent.click(screen.getByTestId('series-download')); });
  expect(api.get).toHaveBeenCalledWith('/products/9/download');
  expect(window.open).toHaveBeenCalledWith('https://files.example/kitabu.pdf', '_blank', 'noopener');
});

test('a non-seller sees the steps and the button goes to the seller application', async () => {
  api.get.mockRejectedValue({ response: { status: 403 } });
  const onNavigate = jest.fn();
  await act(async () => { render(<SeriesProductAccess seriesId={7} access={null} onNavigate={onNavigate} />); });
  expect(screen.getByTestId('series-product-steps')).toBeInTheDocument();
  expect(screen.getByTestId('series-product-steps').querySelectorAll('li')).toHaveLength(4);
  fireEvent.click(screen.getByTestId('series-product-cta'));
  expect(onNavigate).toHaveBeenCalledWith('BecomeSeller');
});

test('a seller with no digital product is sent to add one', async () => {
  api.get.mockResolvedValue({ data: [{ id: 4, name: 'Kiatu', productType: 'physical' }] });
  const onNavigate = jest.fn();
  await act(async () => { render(<SeriesProductAccess seriesId={7} access={null} onNavigate={onNavigate} />); });
  fireEvent.click(screen.getByTestId('series-product-cta'));
  expect(onNavigate).toHaveBeenCalledWith('SellerProducts');
});

test('the creator links a digital product and sets free episodes', async () => {
  api.get.mockImplementation((url) => Promise.resolve({ data: url === '/products/my/products'
    ? [{ id: 9, name: 'Kitabu cha Biashara', productType: 'digital' }, { id: 4, name: 'Kiatu', productType: 'physical' }] : [] }));
  api.put.mockResolvedValue({ data: series });
  await act(async () => { render(<SeriesProductAccess seriesId={7} access={null} />); });
  expect(screen.getByTestId('series-product-access')).toBeInTheDocument();
  expect(screen.queryByText('Kiatu')).toBeNull();
  fireEvent.change(screen.getByTestId('series-access-product'), { target: { value: '9' } });
  fireEvent.change(screen.getByTestId('series-access-free'), { target: { value: '2' } });
  await act(async () => { fireEvent.click(screen.getByTestId('series-access-save')); });
  expect(api.put).toHaveBeenCalledWith('/series/my/7/access', { productId: 9, freeCount: 2 });
});
