import React from 'react';
import { act, render, screen } from '@testing-library/react';
import ListingStatsCard from './ListingStatsCard';
import MyListingStats from './MyListingStats';
import api from '../../api/api';

jest.mock('../../api/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() } }));

beforeEach(() => jest.clearAllMocks());

test('the owner sees the numbers for one listing', async () => {
  api.get.mockResolvedValue({ data: { views: 42, uniqueViews: 30, inquiries: 3, messages: 7, daily: [{ day: '2026-12-08', views: 42, uniqueViews: 30 }] } });
  await act(async () => { render(<ListingStatsCard listingType="classified" listingId={5} />); });
  expect(api.get).toHaveBeenCalledWith('/listing-stats/classified/5', { params: { days: 30 } });
  expect(screen.getByTestId('listing-stats')).toHaveTextContent('42');
  expect(screen.getByTestId('listing-stats')).toHaveTextContent('Maswali');
});

test('someone else (server refuses) sees nothing', async () => {
  api.get.mockRejectedValue({ response: { status: 403 } });
  await act(async () => { render(<ListingStatsCard listingType="service" listingId={9} />); });
  expect(screen.queryByTestId('listing-stats')).toBeNull();
});

test('my listings: totals and each listing', async () => {
  api.get.mockResolvedValue({ data: { listingType: 'service', days: 30, items: [
    { id: 1, title: 'Fundi bomba', views: 10, uniqueViews: 8, inquiries: 1, messages: 2 },
    { id: 2, title: 'Usafi wa nyumba', views: 5, uniqueViews: 4, inquiries: 0, messages: 0 },
  ] } });
  await act(async () => { render(<MyListingStats listingType="service" />); });
  expect(screen.getByTestId('my-listing-stats')).toHaveTextContent('15');
  expect(screen.getByTestId('my-listing-row-2')).toHaveTextContent('Usafi wa nyumba');
});
