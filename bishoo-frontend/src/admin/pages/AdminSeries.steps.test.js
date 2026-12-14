import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { SeriesEditor } from './AdminSeries';
import api from '../../api/api';

jest.mock('../../api/api', () => ({ get: jest.fn(), post: jest.fn(), patch: jest.fn(), put: jest.fn(), delete: jest.fn() }));
jest.mock('../components/Sidebar', () => () => null);
jest.mock('../../public/components/SeriesProductAccess', () => () => null);

const series = (episodes) => ({
  id: 1, title: 'Mfululizo wa majaribio', description: '', status: 'draft', coverUrl: null, topics: [], communityId: null,
  episodeList: episodes.map((postId) => ({ postId, title: `Sehemu ${postId}`, visible: true })), episodes: [],
});

beforeEach(() => {
  api.get.mockReset();
  api.get.mockImplementation((url) => Promise.resolve({ data: url === '/series/my/posts' ? [] : series(global.__eps || []) }));
});

test('a creator moves through Jina, Jalada, Sehemu and Chapisha', async () => {
  global.__eps = [1];
  await act(async () => { render(<SeriesEditor id={1} topics={[]} mine onBack={() => {}} />); });
  expect(screen.getByTestId('series-steps')).toBeInTheDocument();
  expect(screen.getByTestId('series-edit-title')).toBeInTheDocument();      // step 1 shows the name
  fireEvent.click(screen.getByTestId('series-step-3'));
  expect(screen.getByTestId('series-add')).toBeInTheDocument();             // step 3 shows episodes
  expect(screen.queryByTestId('series-edit-title')).toBeNull();
});

test('Chapisha stays disabled until a series has at least two episodes', async () => {
  global.__eps = [1];
  await act(async () => { render(<SeriesEditor id={1} topics={[]} mine onBack={() => {}} />); });
  fireEvent.click(screen.getByTestId('series-step-4'));
  expect(screen.getByTestId('series-publish')).toBeDisabled();
  expect(screen.getByText('Ongeza sehemu angalau 2 kabla ya kuchapisha.')).toBeInTheDocument();
});

test('Chapisha is enabled with two episodes', async () => {
  global.__eps = [1, 2];
  await act(async () => { render(<SeriesEditor id={1} topics={[]} mine onBack={() => {}} />); });
  fireEvent.click(screen.getByTestId('series-step-4'));
  expect(screen.getByTestId('series-publish')).not.toBeDisabled();
});

test('admins keep the full page with no steps', async () => {
  global.__eps = [1];
  api.get.mockImplementation(() => Promise.resolve({ data: series([1]) }));
  await act(async () => { render(<SeriesEditor id={1} topics={[]} onBack={() => {}} />); });
  expect(screen.queryByTestId('series-steps')).toBeNull();
  expect(screen.getByTestId('series-edit-title')).toBeInTheDocument();
  expect(screen.getByTestId('series-add')).toBeInTheDocument();
  expect(screen.getByTestId('series-publish')).toBeInTheDocument();
});
