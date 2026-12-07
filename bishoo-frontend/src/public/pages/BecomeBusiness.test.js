import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import BecomeBusiness from './BecomeBusiness';
import api from '../../api/api';
import sw from '../../locales/sw.json';

jest.mock('react-i18next', () => {
  const texts = require('../../locales/sw.json');
  return { useTranslation: () => ({ t: (key) => key.split('.').reduce((o, k) => (o ? o[k] : undefined), texts) ?? key }) };
});
jest.mock('../../api/api', () => ({ get: jest.fn(), post: jest.fn() }));
jest.mock('../components/BackBar', () => () => null);
jest.mock('../components/LocationPicker', () => () => null);

const T = sw.become_business;
beforeEach(() => { localStorage.clear(); jest.clearAllMocks(); });

// Every business needs a logo (owner 2026-12-07): the upload returns a URL, the create call returns the business.
const created = (id) => api.post.mockImplementation(async (url) => (url === '/upload/images' ? { data: { urls: ['https://cdn.example/logo.png'] } } : { data: { id } }));
const addLogo = async () => {
  await act(async () => { fireEvent.change(document.getElementById('business-logo'), { target: { files: [new File(['x'], 'logo.png', { type: 'image/png' })] } }); });
};

const open = async (props, businesses = []) => {
  api.get.mockImplementation(async (url) => (url === '/business/mine/all' ? { data: businesses } : { data: null }));
  const onNavigate = jest.fn();
  await act(async () => { render(<BecomeBusiness currentUser={{ phone: '255712345678' }} onNavigate={onNavigate} {...props} />); });
  return onNavigate;
};

test('a new business opens on its own capability page, like "Biashara zangu" (owner 2026-11-01)', async () => {
  created(42);
  const onNavigate = await open({ isLoggedIn: true });
  fireEvent.change(screen.getByPlaceholderText(T.legal_name_placeholder), { target: { value: 'Hoteli Bahari' } });
  await addLogo();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: T.submit_button })); });
  expect(api.post).toHaveBeenCalledWith('/business/create', expect.objectContaining({ legalName: 'Hoteli Bahari', logo: 'https://cdn.example/logo.png' }));
  expect(onNavigate).toHaveBeenCalledWith('BusinessHome-42');
  expect(onNavigate).not.toHaveBeenCalledWith('BusinessDashboard');
});

test('someone with businesses picks one or opens another; never the old dashboard', async () => {
  const onNavigate = await open({ isLoggedIn: true }, [{ id: 7, legalName: 'Duka la Neema' }]);
  expect(screen.getByTestId('my-business-list')).toHaveTextContent('Duka la Neema');
  fireEvent.click(screen.getByText('Duka la Neema'));
  expect(onNavigate).toHaveBeenCalledWith('BusinessHome-7');
  fireEvent.click(screen.getByTestId('open-another-business'));
  expect(screen.getByPlaceholderText(T.legal_name_placeholder)).toBeInTheDocument();
});

test('what was typed before login comes back after it', async () => {
  created(42);
  const onNavigate = await open({ isLoggedIn: false });
  fireEvent.change(screen.getByPlaceholderText(T.legal_name_placeholder), { target: { value: 'Usafiri Express' } });
  await addLogo();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: T.submit_button })); });
  expect(onNavigate).toHaveBeenCalledWith('PublicLogin');
  expect(localStorage.getItem('kentexa_after_login')).toBe('BecomeBusiness');
  cleanup();
  await open({ isLoggedIn: true }, [{ id: 7, legalName: 'Duka la Neema' }]);
  expect(screen.getByPlaceholderText(T.legal_name_placeholder)).toHaveValue('Usafiri Express');
  expect(localStorage.getItem('kentexa_business_draft')).toBeNull();
});

test('"Fungua hoteli" opens the form as a hotel, even for someone who already has a business (owner 2026-11-02)', async () => {
  created(50);
  const onNavigate = await open({ isLoggedIn: true, presetCategory: 'food' }, [{ id: 7, legalName: 'Duka la Neema' }]);
  expect(screen.queryByTestId('my-business-list')).toBeNull();
  expect(screen.getByText('Fungua hoteli yako')).toBeInTheDocument();
  expect(screen.getByTestId('category-food')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.change(screen.getByPlaceholderText(T.legal_name_placeholder), { target: { value: 'Hoteli Bahari' } });
  await addLogo();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: T.submit_button })); });
  expect(api.post).toHaveBeenCalledWith('/business/create', expect.objectContaining({ category: 'food' }));
  expect(onNavigate).toHaveBeenCalledWith('BusinessHome-50');
});

test('a business without a logo is not created', async () => {
  created(42);
  await open({ isLoggedIn: true });
  fireEvent.change(screen.getByPlaceholderText(T.legal_name_placeholder), { target: { value: 'Duka Jipya' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: T.submit_button })); });
  expect(api.post).not.toHaveBeenCalledWith('/business/create', expect.anything());
  expect(screen.getByText(T.logo_required)).toBeInTheDocument();
});

test('the hotel choice comes first in the business form', async () => {
  await open({ isLoggedIn: false });
  expect(screen.getAllByTestId(/^category-/)[0]).toHaveTextContent('Hoteli / mgahawa / chakula');
});
