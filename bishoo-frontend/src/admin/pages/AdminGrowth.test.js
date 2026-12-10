import React from 'react';
import { render, screen, act, fireEvent } from '@testing-library/react';
import AdminGrowth from './AdminGrowth';
import api from '../../api/api';

jest.mock('../../api/api', () => ({ get: jest.fn(), post: jest.fn() }));
jest.mock('../components/Sidebar', () => () => null);

beforeEach(() => {
  jest.clearAllMocks();
  api.get.mockImplementation((url) => Promise.resolve({ data:
    url === '/growth/knowledge' ? { approved: false, features: [{ key: 'pos', title: 'POS' }] }
      : url === '/growth/leads' ? [{ id: 4, name: 'Duka la Asha', platform: 'instagram', sourceUrl: 'https://instagram.com/asha', status: 'discovered', score: null }]
        : [] }));
});

test('shows the three tabs and says nothing is sent by the system', async () => {
  await act(async () => { render(<AdminGrowth activePage="AdminGrowth" onNavigate={jest.fn()} onLogout={jest.fn()} />); });
  expect(screen.getByText('Kentexa Growth')).toBeInTheDocument();
  expect(screen.getByText(/Hakuna ujumbe unaotumwa kiotomatiki/)).toBeInTheDocument();
  expect(screen.getByText('Duka la Asha')).toBeInTheDocument();
});

test('drafting is blocked until the knowledge base is approved', async () => {
  await act(async () => { render(<AdminGrowth activePage="AdminGrowth" onNavigate={jest.fn()} onLogout={jest.fn()} />); });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Fungua' })); });
  expect(screen.getByText(/bado haujaidhinishwa/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Tengeneza rasimu' })).toBeDisabled();
});
