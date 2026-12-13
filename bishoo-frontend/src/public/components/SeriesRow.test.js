import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { SeriesRow } from './SeriesCard';

jest.mock('react-i18next', () => {
  const texts = require('../../locales/sw.json');
  return { useTranslation: () => ({ t: (key) => key.split('.').reduce((o, k) => (o ? o[k] : undefined), texts) ?? key }) };
});

test('a profile series row shows its title, episode count and opens the series', () => {
  const onNavigate = jest.fn();
  render(<SeriesRow s={{ id: 9, title: 'Fedha za duka', episodes: 5, price: 15000, coverUrl: 'color:#14532d' }} onNavigate={onNavigate} />);
  expect(screen.getByText('Fedha za duka')).toBeInTheDocument();
  expect(screen.getByText('Sehemu 5')).toBeInTheDocument();
  expect(screen.getByTestId('series-row-price')).toHaveTextContent('TZS 15,000');
  fireEvent.click(screen.getByTestId('series-row-9'));
  expect(onNavigate).toHaveBeenCalledWith('Series-9');
});
