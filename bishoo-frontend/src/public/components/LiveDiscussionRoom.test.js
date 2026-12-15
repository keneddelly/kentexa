import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import api from '../../api/api';
import LiveDiscussionRoom from './LiveDiscussionRoom';

jest.mock('react-i18next', () => {
  const texts = require('../../locales/sw.json');
  const t = (key, opts) => {
    const s = key.split('.').reduce((o, k) => (o ? o[k] : undefined), texts) ?? key;
    return typeof s === 'string' && opts ? s.replace(/{{(\w+)}}/g, (_, k) => String(opts[k])) : s;
  };
  return { useTranslation: () => ({ t }) };
});
jest.mock('../../api/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
const socketHandlers = {};
jest.mock('socket.io-client', () => ({
  io: () => ({
    emit: () => {},
    on: (name, fn) => { socketHandlers[name] = fn; },
    disconnect: () => {},
  }),
}));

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
    expect(api.get).toHaveBeenCalledWith('/feed/10/comments', { params: { limit: 50 } });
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

  it('a reply goes to the comment it answers, and a like toggles on that comment', async () => {
    const withReplies = [{ ...comments[0], replies: [{ id: 9, body: 'Ndiyo', createdAt: new Date().toISOString(), author: { name: 'Neema' } }] }];
    api.get.mockResolvedValue({ data: withReplies });
    api.post.mockImplementation(async (url) => (url.endsWith('/helpful') ? { data: { helpful: true, helpfulCount: 1 } } : { data: {} }));
    render(<LiveDiscussionRoom discussion={discussion} isLoggedIn onClose={() => {}} onNavigate={() => {}} />);
    expect(await screen.findByTestId('live-comment-9')).toBeTruthy();
    fireEvent.click(screen.getByTestId('live-reply-5'));
    expect(screen.getByTestId('live-reply-banner')).toBeTruthy();
    fireEvent.change(screen.getByTestId('live-room-input'), { target: { value: 'Asante' } });
    fireEvent.click(screen.getByTestId('live-room-send'));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/feed/10/comments', { body: 'Asante', parentId: 5 }));
    fireEvent.click(screen.getByTestId('live-like-5'));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/comments/5/helpful'));
    await waitFor(() => expect(screen.getByTestId('live-like-5')).toHaveAttribute('aria-pressed', 'true'));
  });

  it('offers older comments when a full page came back, and loads the next page before the oldest one', async () => {
    const page = Array.from({ length: 50 }, (_, i) => ({ id: 100 - i, body: `c${100 - i}`, createdAt: new Date().toISOString(), author: { name: 'A' } }));
    const older = [{ id: 49, body: 'zamani', createdAt: new Date().toISOString(), author: { name: 'B' } }];
    api.get.mockResolvedValueOnce({ data: page }).mockResolvedValueOnce({ data: older });
    render(<LiveDiscussionRoom discussion={discussion} isLoggedIn onClose={() => {}} onNavigate={() => {}} />);
    fireEvent.click(await screen.findByTestId('live-load-older'));
    await waitFor(() => expect(screen.getByTestId('live-comment-49')).toBeTruthy());
    expect(api.get).toHaveBeenLastCalledWith('/feed/10/comments', { params: { limit: 50, before: 51 } });
  });

  it('shows how many people are watching when the server reports it', async () => {
    api.get.mockResolvedValue({ data: comments });
    render(<LiveDiscussionRoom discussion={discussion} isLoggedIn onClose={() => {}} onNavigate={() => {}} />);
    expect(await screen.findByTestId('live-comment-5')).toBeTruthy();
    expect(screen.queryByTestId('live-room-people')).toBeNull();
    socketHandlers.presence({ postId: 10, count: 3 });
    await waitFor(() => expect(screen.getByTestId('live-room-people')).toBeTruthy());
    expect(screen.getByTestId('live-room-people').textContent).toContain('3');
  });

  it('shows the cover headline, the summary and the score at the top of the room', async () => {
    api.get.mockResolvedValue({ data: comments });
    const details = { summary: 'Simba wanaongoza', score: { homeName: 'Simba', awayName: 'Yanga', home: 1, away: 0, minute: "34'", note: 'Goli: Chama' } };
    render(<LiveDiscussionRoom discussion={{ ...discussion, status: 'active', eventDetails: details }} isLoggedIn onClose={() => {}} onNavigate={() => {}} />);
    expect(await screen.findByTestId('live-room-hero')).toBeTruthy();
    expect(screen.getByTestId('live-room-live')).toBeTruthy();
    expect(screen.getByTestId('live-room-summary').textContent).toBe('Simba wanaongoza');
    expect(screen.getByTestId('live-room-score').textContent).toContain('1');
    expect(await screen.findByTestId('live-comment-5')).toBeTruthy();
  });

  it('only the organiser sees the edit button', async () => {
    api.get.mockResolvedValue({ data: [] });
    const d = { ...discussion, organiserUserId: 42 };
    const { unmount } = render(<LiveDiscussionRoom discussion={d} isLoggedIn currentUser={{ id: 7 }} onClose={() => {}} onNavigate={() => {}} />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByTestId('live-room-edit')).toBeNull();
    unmount();
    render(<LiveDiscussionRoom discussion={d} isLoggedIn currentUser={{ id: 42 }} onClose={() => {}} onNavigate={() => {}} />);
    expect(await screen.findByTestId('live-room-edit')).toBeTruthy();
  });
});
