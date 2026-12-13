import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import RelatedDiscussions from './RelatedDiscussions';
import api from '../../api/api';

jest.mock('react-i18next', () => {
  const texts = require('../../locales/sw.json');
  return { useTranslation: () => ({ t: (key) => key.split('.').reduce((o, k) => (o ? o[k] : undefined), texts) ?? key }) };
});
jest.mock('../../api/api', () => ({ get: jest.fn() }));
jest.mock('./DiscussionCard', () => ({
  ThreadCard: () => null,
}));

beforeEach(() => api.get.mockReset());

test('a Google visitor always gets useful discovery destinations when no related results exist', async () => {
  api.get.mockResolvedValue({ data: { discussions: [], communities: [], businesses: [] } });
  const onNavigate = jest.fn();
  await act(async () => { render(<RelatedDiscussions postId={42} onNavigate={onNavigate} />); });

  expect(api.get).toHaveBeenCalledWith('/feed/42/related');
  expect(screen.getByTestId('discovery-fallback')).toHaveTextContent('Bado hatujapata mapendekezo');
  fireEvent.click(screen.getByTestId('discover-businesses'));
  expect(onNavigate).toHaveBeenCalledWith('Stores');
  fireEvent.click(screen.getByTestId('discover-communities'));
  expect(onNavigate).toHaveBeenCalledWith('JumuiyaHome');
});

test('discovery destinations remain visible if the related endpoint fails', async () => {
  api.get.mockRejectedValue(new Error('network unavailable'));
  await act(async () => { render(<RelatedDiscussions postId={43} onNavigate={jest.fn()} />); });
  expect(screen.getByTestId('discovery-fallback')).toHaveTextContent('Bado hatujapata mapendekezo');
  expect(screen.getByTestId('discover-home')).toBeInTheDocument();
});

test('matching recommendations are shown alongside the always-available discovery destinations', async () => {
  api.get.mockResolvedValue({ data: { businesses: [{ id: 9, displayName: 'BIS', ownerId: 4, category: 'Usalama' }] } });
  await act(async () => { render(<RelatedDiscussions postId={44} onNavigate={jest.fn()} />); });
  expect(screen.getByTestId('related-business-9')).toHaveTextContent('BIS');
  expect(screen.getByTestId('discovery-fallback')).toHaveTextContent('Chunguza biashara');
});

test('matching ads under the post open the listing; the section is hidden when there are none', async () => {
  api.get.mockResolvedValueOnce({ data: { discussions: [], communities: [], businesses: [], ads: [
    { id: 77, title: 'GPS tracking software kwa lori', price: 150000, displayName: 'Duka la Mfano', images: [] },
  ] } });
  const onNavigate = jest.fn();
  await act(async () => { render(<RelatedDiscussions postId={9} onNavigate={onNavigate} />); });

  expect(screen.getByTestId('related-ads')).toHaveTextContent('Matangazo yanayohusiana');
  fireEvent.click(screen.getByTestId('related-ad-77'));
  expect(onNavigate).toHaveBeenCalledWith('ClassifiedDetail-77');
});

test('no ads means no ads section', async () => {
  api.get.mockResolvedValueOnce({ data: { discussions: [], communities: [], businesses: [], ads: [] } });
  await act(async () => { render(<RelatedDiscussions postId={9} onNavigate={jest.fn()} />); });

  expect(screen.queryByTestId('related-ads')).toBeNull();
});

test('products and services under the post open their pages', async () => {
  api.get.mockResolvedValueOnce({ data: { discussions: [], communities: [], businesses: [], ads: [],
    products: [{ id: 31, title: 'Kifaa cha GPS', price: 85000, displayName: 'Duka Mfano', images: [] }],
    services: [{ id: 12, title: 'Ufungaji wa tracking', price: 20000, displayName: 'Fundi Mfano', images: [] }] } });
  const onNavigate = jest.fn();
  await act(async () => { render(<RelatedDiscussions postId={9} onNavigate={onNavigate} />); });

  expect(screen.getByTestId('related-products')).toHaveTextContent('Bidhaa zinazohusiana');
  expect(screen.getByTestId('related-services')).toHaveTextContent('Huduma zinazohusiana');
  fireEvent.click(screen.getByTestId('related-product-31'));
  expect(onNavigate).toHaveBeenCalledWith('ProductDetail-31');
  fireEvent.click(screen.getByTestId('related-service-12'));
  expect(onNavigate).toHaveBeenCalledWith('ServiceDetail-12');
});

test('renders related classified ads, products and services from the discovery API', async () => {
  api.get.mockResolvedValue({ data: {
    discussions: [], communities: [], businesses: [],
    ads: [{ id: 11, title: 'CCTV Camera Sale', price: 50000, displayName: 'BIS', images: [] }],
    products: [{ id: 12, title: 'IP Security Camera', price: 75000, displayName: 'BIS', images: [] }],
    services: [{ id: 13, title: 'CCTV Installation', price: 30000, displayName: 'BIS', images: [] }],
  } });
  const onNavigate = jest.fn();
  await act(async () => { render(<RelatedDiscussions postId={44} onNavigate={onNavigate} />); });
  expect(screen.getByTestId('related-ad-11')).toHaveTextContent('CCTV Camera Sale');
  expect(screen.getByTestId('related-product-12')).toHaveTextContent('IP Security Camera');
  expect(screen.getByTestId('related-service-13')).toHaveTextContent('CCTV Installation');
  fireEvent.click(screen.getByTestId('related-product-12'));
  expect(onNavigate).toHaveBeenCalledWith('ProductDetail-12');
});

test('the next episodes of the series come first, above other recommendations', async () => {
  api.get.mockResolvedValue({ data: {
    series: { id: 7, title: 'Biashara mtandaoni', number: 1, total: 5, path: '/series/7',
      next: [{ postId: 201, number: 2, title: 'Sehemu ya pili', locked: false, isFree: true, cover: null, intent: 'article' }] },
    discussions: [{ id: 300, title: 'Mjadala mwingine' }],
    businesses: [{ id: 9, displayName: 'BIS', ownerId: 4, category: 'Usalama' }],
  } });
  const onNavigate = jest.fn();
  await act(async () => { render(<RelatedDiscussions postId={200} onNavigate={onNavigate} />); });

  const series = screen.getByTestId('related-series');
  expect(series).toHaveTextContent('Sehemu 1 kati ya 5');
  // The series block comes before the business recommendations in the page order.
  expect(series.compareDocumentPosition(screen.getByTestId('related-business-9')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(screen.getByTestId('related-series-next-201'));
  expect(onNavigate).toHaveBeenCalledWith('PostDetail-201');
  fireEvent.click(screen.getByTestId('related-series-all'));
  expect(onNavigate).toHaveBeenCalledWith('Series-7');
});

test('no series block when the post is the last episode', async () => {
  api.get.mockResolvedValue({ data: { series: { id: 7, title: 'X', number: 5, total: 5, next: [] } } });
  await act(async () => { render(<RelatedDiscussions postId={205} onNavigate={jest.fn()} />); });
  expect(screen.queryByTestId('related-series')).toBeNull();
  expect(screen.getByTestId('discovery-fallback')).toBeInTheDocument();
});
