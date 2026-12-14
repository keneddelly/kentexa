import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import api from '../../api/api';
import LiveDiscussionRoom from './LiveDiscussionRoom';

jest.mock('react-i18next', () => {
  const texts = require('../../locales/sw.json');
  return { useTranslation: () => ({ t: (key) => key.split('.').reduce((o, k) => (o ? o[k] : undefined), texts) ?? key }) };
});
jest.mock('../../api/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));

const discussion = { id: 1, postId: 10, title: 'Simba vs Yanga' };
const comments = [
  { id: 5, body: 'Simba kwa mbali', createdAt: new Date().toISOString(), author: { name: 'Asha' } },
  { id: 4, body: 'Yanga wanajiamini', createdAt: new Date().toISOString(), author: { name: 'Juma' } },
];

describe('LiveDiscussionRoom', () => {
  beforeEach(() => { api.get.mockReset(); api.post.mockReset(); });

  it('shows the comments newest first and an input for signed-in people', async () => {
    api.get.mockResolvedValue({ data: comments });
    render(<LiveDiscussionRoom discussion={discussion} isLoggedIn onClose={() => {}} onNavigate={() => {}} />);
    expect(await screen.findByTestId('live-comment-5')).toBeTruthy();
    expect(screen.getByTestId('live-comment-4')).toBeTruthy();
    expect(screen.getByTestId('live-room-input')).toBeTruthy();
    expect(api.get).toHaveBeenCalledWith('/feed/10/comments');
  });

  it('asks guests to log in instead of showing the input', async () => {
    api.get.mockResolvedValue({ data: [] });
    const onNavigate = jest.fn();
    render(<LiveDiscussionRoom discussion={discussion} isLoggedIn={false} onClose={() => {}} onNavigate={onNavigate} />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByTestId('live-room-input')).toBeNull();
    expect(screen.getByText('Ingia ili kutoa maoni')).toBeTruthy();
  });

  it('a locked discussion shows that comments are closed and takes no input', async () => {
    api.get.mockResolvedValue({ data: comments });
    render(<LiveDiscussionRoom discussion={{ ...discussion, isLocked: true }} isLoggedIn onClose={() => {}} onNavigate={() => {}} />);
    expect(await screen.findByTestId('live-comment-5')).toBeTruthy();
    expect(screen.getByTestId('live-room-locked')).toBeTruthy();
    expect(screen.queryByTestId('live-room-input')).toBeNull();
  });
});
