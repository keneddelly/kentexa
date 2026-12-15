import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import api from '../../api/api';
import AdminLiveDiscussions from './AdminLiveDiscussions';

jest.mock('../components/Sidebar', () => () => null);
jest.mock('../../api/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() } }));

describe('AdminLiveDiscussions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    api.get.mockImplementation((url) => {
      if (url === '/live-discussions/categories') return Promise.resolve({ data: [{ slug: 'football', labelSw: 'Soka' }] });
      return Promise.resolve({ data: [{ id: 7, title: 'Simba vs Yanga', categorySlug: 'football', status: 'upcoming', isLocked: false, postId: 3 }] });
    });
  });

  it('lists discussions and moves an upcoming one to active', async () => {
    api.patch.mockResolvedValue({});
    render(<AdminLiveDiscussions />);
    fireEvent.click(await screen.findByTestId('admin-live-next-7'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/live-discussions/7/status', { status: 'active' }));
  });

  it('approves the account picked from the search, by its own id', async () => {
    api.post.mockResolvedValue({});
    api.get.mockImplementation((url, opts) => {
      if (url === '/live-discussions/creators/search') return Promise.resolve({ data: opts?.params?.q === 'asha' ? [{ id: 42, name: 'Asha', phone: '0712000000' }] : [] });
      if (url === '/live-discussions/categories') return Promise.resolve({ data: [{ slug: 'football', labelSw: 'Soka' }] });
      return Promise.resolve({ data: [] });
    });
    render(<AdminLiveDiscussions />);
    expect(screen.getByTestId('admin-live-approve')).toBeDisabled();
    fireEvent.change(await screen.findByTestId('admin-live-search'), { target: { value: 'asha' } });
    fireEvent.click(await screen.findByTestId('admin-live-pick-42'));
    expect(screen.getByTestId('admin-live-picked').textContent).toContain('Asha');
    fireEvent.click(screen.getByTestId('admin-live-approve'));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/live-discussions/creators/42/approve'));
  });
});
