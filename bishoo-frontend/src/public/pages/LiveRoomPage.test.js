import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import LiveRoomPage from './LiveRoomPage';
import api from '../../api/api';

jest.mock('react-i18next', () => {
  const texts = require('../../locales/sw.json');
  const t = (key, opts) => {
    const v = key.split('.').reduce((o, k) => (o ? o[k] : undefined), texts) ?? key;
    return typeof v === 'string' && opts ? v.replace(/{{(\w+)}}/g, (_, k) => String(opts[k] ?? '')) : v;
  };
  return { useTranslation: () => ({ t }) };
});
jest.mock('../../api/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() } }));
jest.mock('socket.io-client', () => ({ io: () => ({ emit: () => {}, on: () => {}, disconnect: () => {} }) }));

// Owner approved 2026-12-16: a discussion opens on its own page and shows when it has ended.
describe('LiveRoomPage', () => {
  beforeEach(() => api.get.mockReset());

  it('shows an ended discussion as ended, with comments closed', async () => {
    api.get.mockImplementation((url) => (url === '/feed/10/comments'
      ? Promise.resolve({ data: [] })
      : Promise.resolve({ data: { id: 1, postId: 10, title: 'Simba vs Yanga', status: 'ended', eventDetails: {} } })));
    render(<LiveRoomPage discussionId={1} onNavigate={() => {}} isLoggedIn currentUser={{ id: 7 }} />);
    expect(await screen.findByTestId('live-room-ended-badge')).toBeTruthy();
    expect(await screen.findByTestId('live-room-locked')).toBeTruthy();
    expect(screen.queryByTestId('live-room-input')).toBeNull();
  });

  it('offers a way back when the discussion cannot be found', async () => {
    api.get.mockRejectedValue(new Error('not found'));
    const onNavigate = jest.fn();
    render(<LiveRoomPage discussionId={99} onNavigate={onNavigate} />);
    fireEvent.click(await screen.findByText('Rudi Mwanzo'));
    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('Home'));
  });
});
