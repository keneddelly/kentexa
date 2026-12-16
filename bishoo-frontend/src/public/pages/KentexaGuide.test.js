import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import api from '../../api/api';
import KentexaGuide from './KentexaGuide';

jest.mock('react-i18next', () => {
  const texts = require('../../locales/sw.json');
  const t = (key, opts) => {
    const v = key.split('.').reduce((o, k) => (o ? o[k] : undefined), texts) ?? key;
    return typeof v === 'string' && opts ? v.replace(/{{(\w+)}}/g, (_, k) => String(opts[k] ?? '')) : v;
  };
  return { useTranslation: () => ({ t }) };
});
jest.mock('../../api/api', () => ({ __esModule: true, default: { post: jest.fn() } }));
jest.mock('../components/BackBar', () => ({ title }) => <div>{title}</div>);

beforeEach(() => api.post.mockReset());

test('asks a question and shows the approved answer', async () => {
  api.post.mockResolvedValue({ data: { answered: true, text: 'POS inakusaidia kurekodi mauzo.' } });
  render(<KentexaGuide isLoggedIn onNavigate={() => {}} />);
  fireEvent.change(screen.getByTestId('guide-input'), { target: { value: 'POS ni nini?' } });
  await act(async () => { fireEvent.click(screen.getByTestId('guide-send')); });
  expect(api.post).toHaveBeenCalledWith('/guide/ask', { question: 'POS ni nini?' });
  expect(screen.getByText('POS inakusaidia kurekodi mauzo.')).toBeTruthy();
});

test('shows the fallback when the guide has no approved answer', async () => {
  api.post.mockResolvedValue({ data: { answered: false, text: 'Samahani fallback' } });
  render(<KentexaGuide isLoggedIn onNavigate={() => {}} />);
  fireEvent.change(screen.getByTestId('guide-input'), { target: { value: 'hali ya hewa' } });
  await act(async () => { fireEvent.click(screen.getByTestId('guide-send')); });
  expect(screen.getByText('Samahani fallback')).toBeTruthy();
});

test('asks visitors to sign in first', () => {
  render(<KentexaGuide isLoggedIn={false} onNavigate={() => {}} />);
  expect(screen.queryByTestId('guide-input')).toBeNull();
});
