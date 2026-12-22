import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
jest.mock('../../api/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() } }));
jest.mock('../components/BackBar', () => ({ title }) => <div>{title}</div>);

beforeEach(() => {
  api.get.mockReset().mockResolvedValue({ data: { messages: [], remindersEnabled: true } });
  api.post.mockReset();
  api.patch.mockReset();
  api.delete.mockReset();
});

test('loads the saved Ester conversation and asks a question', async () => {
  api.get.mockResolvedValue({ data: { remindersEnabled: true, messages: [{ id: 1, sender: 'ester', content: 'Karibu Kentexa.' }] } });
  api.post.mockResolvedValue({ data: { answered: true, text: 'POS inakusaidia kurekodi mauzo.' } });
  render(<KentexaGuide isLoggedIn onNavigate={() => {}} />);
  expect(await screen.findByText('Karibu Kentexa.')).toBeTruthy();
  fireEvent.change(screen.getByTestId('guide-input'), { target: { value: 'POS ni nini?' } });
  await act(async () => { fireEvent.click(screen.getByTestId('guide-send')); });
  expect(api.post).toHaveBeenCalledWith('/guide/ask', { question: 'POS ni nini?' });
  expect(screen.getByText('POS inakusaidia kurekodi mauzo.')).toBeTruthy();
});

test('shows the fallback when the guide has no approved answer', async () => {
  api.post.mockResolvedValue({ data: { answered: false, text: 'Samahani fallback' } });
  render(<KentexaGuide isLoggedIn onNavigate={() => {}} />);
  fireEvent.change(await screen.findByTestId('guide-input'), { target: { value: 'hali ya hewa' } });
  await act(async () => { fireEvent.click(screen.getByTestId('guide-send')); });
  expect(screen.getByText('Samahani fallback')).toBeTruthy();
});

test('lets the user opt out of proactive reminders', async () => {
  api.patch.mockResolvedValue({ data: { remindersEnabled: false } });
  render(<KentexaGuide isLoggedIn onNavigate={() => {}} />);
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/guide/thread'));
  fireEvent.click(screen.getByTestId('guide-reminder-preference'));
  await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/guide/preferences', { remindersEnabled: false }));
});

test('asks visitors to sign in first', () => {
  render(<KentexaGuide isLoggedIn={false} onNavigate={() => {}} />);
  expect(screen.queryByTestId('guide-input')).toBeNull();
});
 
test('renders a proactive Ester message with a direct action button', async () => {
  api.get.mockResolvedValue({ data: { remindersEnabled: true, messages: [{
    id: 44, sender: 'ester', kind: 'account', title: 'Kamilisha akaunti yako',
    content: 'Ongeza namba ya simu.', actionLabel: 'Ongeza namba ya simu',
    actionPage: 'CustomerProfile', actionParam: 'phone',
  }] } });
  const onNavigate = jest.fn();
  render(<KentexaGuide isLoggedIn onNavigate={onNavigate} />);
  expect(await screen.findByText('Kamilisha akaunti yako')).toBeTruthy();
  fireEvent.click(await screen.findByTestId('guide-action'));
  expect(onNavigate).toHaveBeenCalledWith('CustomerProfile', { editField: 'phone' });
});


test('shows a working action link returned by a new Ester answer', async () => {
  api.post.mockResolvedValue({ data: {
    answered: true,
    text: 'POS inakusaidia kurekodi mauzo.',
    actionLabel: 'Angalia biashara zangu',
    actionPage: 'MyBusinesses',
  } });
  const onNavigate = jest.fn();
  render(<KentexaGuide isLoggedIn onNavigate={onNavigate} />);
  fireEvent.change(await screen.findByTestId('guide-input'), { target: { value: 'POS ni nini?' } });
  await act(async () => { fireEvent.click(screen.getByTestId('guide-send')); });
  const action = await screen.findByTestId('guide-action');
  expect(action.textContent).toBe('Angalia biashara zangu');
  fireEvent.click(action);
  expect(onNavigate).toHaveBeenCalledWith('MyBusinesses');
});

test('renders live listing cards returned by Ester and opens the real listing destination', async () => {
  api.post.mockResolvedValue({ data: {
    answered: true,
    text: 'I found one matching listing.',
    recommendations: [{
      id: 81, type: 'product', title: 'Home security camera', imageUrl: 'https://example.com/camera.jpg',
      price: 85000, sellerName: 'Example Store', sellerDestination: 'CommerceProfile-21', sellerCommerceProfileId: 900, sellerViewLabel: 'Visit Store', location: 'Dar es Salaam',
      why: 'The listing states night vision.', facts: ['Night vision'], destination: 'ProductDetail-81',
      viewLabel: 'View listing',
    }],
  } });
  const onNavigate = jest.fn();
  render(<KentexaGuide isLoggedIn onNavigate={onNavigate} />);
  fireEvent.change(await screen.findByTestId('guide-input'), { target: { value: 'I need to buy a camera' } });
  await act(async () => { fireEvent.click(screen.getByTestId('guide-send')); });
  expect(await screen.findByText('Home security camera')).toBeTruthy();
  expect(screen.getByText('The listing states night vision.')).toBeTruthy();
  const store = screen.getByTestId('guide-recommendation-store');
  expect(store.textContent).toBe('Visit Store');
  fireEvent.click(store);
  expect(onNavigate).toHaveBeenCalledWith('CommerceProfile-21', { commerceProfileId: 900 });
  fireEvent.click(screen.getByTestId('guide-recommendation-open'));
  expect(onNavigate).toHaveBeenCalledWith('ProductDetail-81');
});
test('renders Ester bold Markdown labels as formatted text', async () => {
  api.get.mockResolvedValue({ data: { remindersEnabled: true, messages: [{
    id: 7, sender: 'ester', content: 'Open **My Orders** to continue.',
  }] } });
  render(<KentexaGuide isLoggedIn onNavigate={() => {}} />);
  const boldLabel = await screen.findByText('My Orders');
  expect(boldLabel.tagName).toBe('STRONG');
  expect(screen.queryByText('**My Orders**')).toBeNull();
});
