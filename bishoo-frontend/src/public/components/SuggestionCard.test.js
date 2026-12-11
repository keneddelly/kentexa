import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import SuggestionCard from './SuggestionCard';
import api from '../../api/api';

jest.mock('../../api/api', () => ({ get: jest.fn(), post: jest.fn() }));

const suggestion = {
  ruleKey: 'topic_community', scopeId: 'crypto',
  title: 'Unda jumuiya ya Crypto?', body: 'Umeandika kuhusu Crypto mara 3.',
  action: { label: 'Unda jumuiya', page: 'CreateCommunity', params: { topicKey: 'crypto' } },
};

beforeEach(() => jest.clearAllMocks());

test('shows the suggestion and opens its action with the topic', async () => {
  api.get.mockResolvedValue({ data: { suggestion } });
  const onNavigate = jest.fn();
  render(<SuggestionCard onNavigate={onNavigate} />);
  expect(await screen.findByText('Unda jumuiya ya Crypto?')).toBeTruthy();
  fireEvent.click(screen.getByText('Unda jumuiya'));
  expect(onNavigate).toHaveBeenCalledWith('CreateCommunity', { topicKey: 'crypto' });
});

test('dismiss hides the card and tells the server', async () => {
  api.get.mockResolvedValue({ data: { suggestion } });
  api.post.mockResolvedValue({ data: { ok: true } });
  render(<SuggestionCard onNavigate={jest.fn()} />);
  fireEvent.click(await screen.findByText('Sasa hivi'));
  await waitFor(() => expect(screen.queryByTestId('suggestion-card')).toBeNull());
  expect(api.post).toHaveBeenCalledWith('/suggestions/dismiss', { ruleKey: 'topic_community', scopeId: 'crypto' });
});

test('renders nothing when there is no suggestion or the request fails', async () => {
  api.get.mockRejectedValue(new Error('down'));
  render(<SuggestionCard onNavigate={jest.fn()} />);
  await waitFor(() => expect(api.get).toHaveBeenCalled());
  expect(screen.queryByTestId('suggestion-card')).toBeNull();
});
