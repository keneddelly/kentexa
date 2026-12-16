import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import api from '../../api/api';
import LiveDiscussionsTray from './LiveDiscussionsTray';

jest.mock('react-i18next', () => {
  const texts = require('../../locales/sw.json');
  return { useTranslation: () => ({ t: (key) => key.split('.').reduce((o, k) => (o ? o[k] : undefined), texts) ?? key }) };
});
jest.mock('../../api/api', () => ({ __esModule: true, default: { get: jest.fn() } }));

const rows = [
  { id: 1, postId: 10, title: 'Simba vs Yanga derby', categorySlug: 'football', status: 'active' },
  { id: 2, postId: 11, title: 'Taifa Stars mechi ijayo', categorySlug: 'football', status: 'upcoming' },
  { id: 3, postId: 12, title: 'Mjadala wa zamani', categorySlug: 'general', status: 'ended' },
];

describe('LiveDiscussionsTray', () => {
  beforeEach(() => api.get.mockReset());

  it('shows active and upcoming discussions, not ended ones', async () => {
    api.get.mockResolvedValue({ data: rows });
    render(<LiveDiscussionsTray onNavigate={() => {}} />);
    expect(await screen.findByTestId('tray-live')).toBeTruthy();
    expect(screen.getByTestId('live-card-1')).toBeTruthy();
    expect(screen.getByTestId('live-card-2')).toBeTruthy();
    expect(screen.queryByTestId('live-card-3')).toBeNull();
    expect(screen.getByText('LIVE')).toBeTruthy();
    expect(screen.getByText('Inakuja')).toBeTruthy();
  });

  it('opens the live discussion on its own page', async () => {
    api.get.mockImplementation((url) => (url === '/feed/10/comments' ? Promise.resolve({ data: [] }) : Promise.resolve({ data: rows })));
    const onNavigate = jest.fn();
    render(<LiveDiscussionsTray onNavigate={onNavigate} />);
    fireEvent.click(await screen.findByTestId('live-join-1'));
    expect(onNavigate).toHaveBeenCalledWith('LiveRoom-1');
  });

  it('shows the start button only to logged-in people', async () => {
    api.get.mockResolvedValue({ data: rows });
    const { queryByTestId, unmount } = render(<LiveDiscussionsTray onNavigate={() => {}} isLoggedIn={false} />);
    await screen.findByTestId('tray-live');
    expect(queryByTestId('live-create-open')).toBeNull();
    unmount();
    render(<LiveDiscussionsTray onNavigate={() => {}} isLoggedIn />);
    expect(await screen.findByTestId('live-create-open')).toBeTruthy();
  });

  it('renders nothing when there is nothing live or upcoming', async () => {
    api.get.mockResolvedValue({ data: [rows[2]] });
    const { container } = render(<LiveDiscussionsTray onNavigate={() => {}} />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(container.querySelector('[data-testid="tray-live"]')).toBeNull();
  });

  it('renders nothing when the request fails, so Home is unaffected', async () => {
    api.get.mockRejectedValue(new Error('500'));
    const { container } = render(<LiveDiscussionsTray onNavigate={() => {}} />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(container.querySelector('[data-testid="tray-live"]')).toBeNull();
  });
});
