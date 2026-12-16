import React from 'react';
import { render, waitFor } from '@testing-library/react';
import Activity from './Activity';
import api from '../../api/api';

jest.mock('../../api/api', () => ({ get: jest.fn(), patch: jest.fn() }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));

afterEach(() => {
  window.history.replaceState(null, '', '/');
  jest.clearAllMocks();
});

test('notification tap opens the exact BiS moment and keeps its profile identity', async () => {
  window.history.replaceState(null, '', '/?notificationId=47');
  const onNavigate = jest.fn();
  api.get.mockImplementation((path) => Promise.resolve({ data: path === '/notifications/47'
    ? { id: 47, actionPage: 'CommerceProfile', actionParam: '5-feed-93', actionCommerceProfileId: 26 }
    : { items: [] } }));
  api.patch.mockResolvedValue({});
  render(<Activity onNavigate={onNavigate} isLoggedIn contextEpoch={1} />);
  await waitFor(() => expect(onNavigate).toHaveBeenCalledWith(
    'CommerceProfile-5-feed-93', { commerceProfileId: 26 }));
  expect(window.location.search).toBe('');
  expect(api.patch).toHaveBeenCalledWith('/notifications/47/read');
});

test('unavailable or wrong-role notification does not redirect to a dashboard', async () => {
  window.history.replaceState(null, '', '/?notificationId=48');
  const onNavigate = jest.fn();
  api.get.mockImplementation((path) => path === '/notifications/48'
    ? Promise.reject(new Error('not in current audience'))
    : Promise.resolve({ data: { items: [] } }));
  const { findByRole } = render(<Activity onNavigate={onNavigate} isLoggedIn contextEpoch={1} />);
  expect(await findByRole('alert')).toHaveTextContent(/kazi nyingine ya akaunti yako/i);
  expect(onNavigate).not.toHaveBeenCalled();
});

// Tuma taarifa (owner 2026-11-09): a KenteXa message says where it is from and opens its page.
test('a message from KenteXa is marked and opens the page it links to', async () => {
  const { fireEvent, screen } = require('@testing-library/react');
  const onNavigate = jest.fn();
  api.get.mockResolvedValue({ data: { items: [{ id: 70, type: 'kentexa_message', title: 'POS mpya', body: 'Madeni sasa yapo', actionPage: 'ProductDetail', actionParam: '12', isRead: false, createdAt: new Date().toISOString() }] } });
  api.patch.mockResolvedValue({});
  render(<Activity onNavigate={onNavigate} isLoggedIn contextEpoch={1} />);
  expect(await screen.findByTestId('from-kentexa-70')).toHaveTextContent('Kutoka KenteXa');
  fireEvent.click(screen.getByTestId('activity-70'));
  expect(onNavigate).toHaveBeenCalledWith('ProductDetail-12', undefined);
});


test('business message notification opens the exact seller conversation, not the buyer inbox', async () => {
  const { fireEvent, screen } = require('@testing-library/react');
  const onNavigate = jest.fn();
  api.get.mockResolvedValue({ data: { items: [{
    id: 71, type: 'message', title: 'Mteja', body: 'Habari',
    actionPage: 'SellerInbox', actionParam: '9',
    actionRouteKey: 'inbox.seller.conversation',
    actionParams: { customerId: 9, conversationId: 123 },
    isRead: false, createdAt: new Date().toISOString(),
  }] } });
  api.patch.mockResolvedValue({});
  render(<Activity onNavigate={onNavigate} isLoggedIn contextEpoch={1} />);
  fireEvent.click(await screen.findByTestId('activity-71'));
  expect(onNavigate).toHaveBeenCalledWith('SellerConversation-123');
});

test('buyer message notification opens the exact buyer conversation', async () => {
  const { fireEvent, screen } = require('@testing-library/react');
  const onNavigate = jest.fn();
  api.get.mockResolvedValue({ data: { items: [{
    id: 72, type: 'message', title: 'Biashara', body: 'Karibu',
    actionPage: 'MessageSeller', actionParam: '44',
    actionRouteKey: 'inbox.buyer.conversation',
    actionParams: { sellerId: 44, conversationId: 124 },
    isRead: false, createdAt: new Date().toISOString(),
  }] } });
  api.patch.mockResolvedValue({});
  render(<Activity onNavigate={onNavigate} isLoggedIn contextEpoch={1} />);
  fireEvent.click(await screen.findByTestId('activity-72'));
  expect(onNavigate).toHaveBeenCalledWith('BuyerConversation-124');
});
