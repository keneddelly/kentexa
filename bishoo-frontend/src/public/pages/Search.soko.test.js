import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import Search from './Search';
import api from '../../api/api';

jest.mock('../../api/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k) => k }) }));
jest.mock('../components/WishlistHeart', () => () => null);
jest.mock('../hooks/useAnalytics', () => ({ trackSearch: jest.fn() }));

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{23F3}\u{231B}]/u;

beforeEach(() => {
  api.get.mockImplementation((url) => {
    if (url === '/classifieds') return Promise.resolve({ data: { classifieds: [
      { id: 5, title: 'Samsung A15 mpya', price: 420000, location: 'Kariakoo', images: ['https://example.com/samsung-a15.jpg'], seller: { id: 9, storeName: 'Drone Phonex', isVerified: true } },
    ] } });
    if (url === '/seller/public/all') return Promise.resolve({ data: [{ id: 9, userId: 9, storeName: 'Drone Phonex', businessLocation: 'Kariakoo' }] });
    if (url.startsWith('/services')) return Promise.resolve({ data: { ads: [] } });
    return Promise.resolve({ data: [] });
  });
});

test('Soko: text category chips, businesses, and listings that show who sells them; no emoji', async () => {
  const onNavigate = jest.fn();
  const { container } = render(<Search onNavigate={onNavigate} isLoggedIn />);
  expect(screen.getByRole('heading', { name: 'Soko' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'search.cat_phones' })).toBeInTheDocument();
  expect(await screen.findByText('Samsung A15 mpya')).toBeInTheDocument();
  expect(screen.getByText('TZS 420,000')).toBeInTheDocument();
  expect(screen.getByText('Drone Phonex · Kariakoo')).toBeInTheDocument();
  expect(EMOJI.test(container.textContent)).toBe(false);

  const seeAll = screen.getAllByRole('button', { name: 'search.see_all' });
  // The mixed feed has no See all; the first one belongs to the businesses row.
  fireEvent.click(seeAll[0]);
  expect(onNavigate).toHaveBeenCalledWith('Stores');

  fireEvent.click(screen.getByText('Samsung A15 mpya'));
  expect(onNavigate).toHaveBeenCalledWith('ClassifiedDetail-5');
});


test('Soko search includes communities and matching discussions in All and Jumuiya tabs', async () => {
  api.post.mockResolvedValue({ data: { summary: null, suggestions: [] } });
  api.get.mockImplementation((url) => {
    if (url.startsWith('/classifieds')) return Promise.resolve({ data: { classifieds: [] } });
    if (url === '/seller/public/all') return Promise.resolve({ data: [] });
    if (url.startsWith('/services')) return Promise.resolve({ data: { ads: [] } });
    if (url === '/search/intent') return Promise.resolve({ data: { domain: 'all', keywords: 'business ideas' } });
    if (url === '/profiles/search' || url === '/search/semantic') return Promise.resolve({ data: [] });
    if (url === '/search/communities') return Promise.resolve({ data: {
      communities: [{ id: 4, name: 'Business & Entrepreneurship', purpose: 'Share business ideas', topicKey: 'biashara', memberCount: 12, joinPolicy: 'open', _type: 'community' }],
      discussions: [{ id: 19, title: 'How to grow a small shop', body: 'Share ideas', communityId: 4, communityName: 'Business & Entrepreneurship', _type: 'community_post' }],
    } });
    return Promise.resolve({ data: [] });
  });

  const onNavigate = jest.fn();
  render(<Search onNavigate={onNavigate} isLoggedIn />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'business ideas' } });
  fireEvent.click(screen.getByRole('button', { name: 'search.search_button' }));

  expect((await screen.findAllByText('Business & Entrepreneurship')).length).toBeGreaterThan(0);
  expect(screen.getByText('How to grow a small shop')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: /Jumuiya/ }));
  expect(screen.getAllByText('Business & Entrepreneurship').length).toBeGreaterThan(0);
  expect(screen.getByText('How to grow a small shop')).toBeInTheDocument();
  fireEvent.click(screen.getAllByText('Business & Entrepreneurship')[0]);
  expect(onNavigate).toHaveBeenCalledWith('Community-4');
});

test('Soko: a seller sees all three Start selling options and can open products', () => {
  const onNavigate = jest.fn();
  render(<Search onNavigate={onNavigate} isLoggedIn activeContext={{ roleType: 'seller' }} capabilities={[]} />);
  expect(screen.queryByTestId('soko-sell-menu')).toBeNull();
  fireEvent.click(screen.getByTestId('soko-start-selling'));
  expect(screen.getByTestId('soko-sell-menu')).toBeInTheDocument();
  expect(screen.getByTestId('soko-sell-CreateClassified')).toBeInTheDocument();
  expect(screen.getByTestId('soko-sell-PostService')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('soko-sell-SellerProducts'));
  expect(onNavigate).toHaveBeenCalledWith('SellerProducts');
  expect(screen.queryByTestId('soko-sell-menu')).toBeNull();
});

test('Soko: a buyer sees ad and service options plus the set-up link, but not seller products', () => {
  const onNavigate = jest.fn();
  render(<Search onNavigate={onNavigate} isLoggedIn activeContext={{ roleType: 'buyer' }} capabilities={[]} />);
  fireEvent.click(screen.getByTestId('soko-start-selling'));
  expect(screen.getByTestId('soko-sell-CreateClassified')).toBeInTheDocument();
  expect(screen.getByTestId('soko-sell-PostService')).toBeInTheDocument();
  expect(screen.queryByTestId('soko-sell-SellerProducts')).toBeNull();
  fireEvent.click(screen.getByTestId('soko-sell-setup'));
  expect(onNavigate).toHaveBeenCalledWith('StartSelling');
});

test('Soko: the row under the chips opens the Start selling menu', () => {
  render(<Search onNavigate={jest.fn()} isLoggedIn activeContext={{ roleType: 'seller' }} capabilities={[]} />);
  fireEvent.click(screen.getByTestId('soko-start-selling-row'));
  expect(screen.getByTestId('soko-sell-menu')).toBeInTheDocument();
});
