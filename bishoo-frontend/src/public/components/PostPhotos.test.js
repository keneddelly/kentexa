import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import PostPhotos from './PostPhotos';

const photos = (n) => Array.from({ length: n }, (_, i) => ({ url: `${i + 1}.jpg` }));

test('photos sit in a horizontal swipe track, each in a 4:5 frame, with dots and the price', () => {
  render(<PostPhotos photos={photos(3)} price={45000} priceLabel="TZS 45,000" />);
  const track = screen.getByTestId('post-photo-track');
  expect(track).toHaveStyle({ overflowX: 'auto', scrollSnapType: 'x mandatory' });
  const cells = screen.getAllByTestId('post-photo-cell');
  expect(cells).toHaveLength(3);
  expect(cells[0]).toHaveStyle({ aspectRatio: '4 / 5' });
  expect(cells[0].querySelector('img')).toHaveStyle({ objectFit: 'contain' });
  expect(screen.getByTestId('photo-counter')).toHaveTextContent('1/3');
  expect(screen.getByTestId('photo-dots').children).toHaveLength(3);
  expect(screen.getByTestId('photo-price')).toHaveTextContent('TZS 45,000');
});

test('a Moment can hold five photos', () => {
  render(<PostPhotos photos={photos(5)} />);
  expect(screen.getAllByTestId('post-photo-cell')).toHaveLength(5);
  expect(screen.getByTestId('photo-counter')).toHaveTextContent('1/5');
});

test('more than five photos shows only the first five', () => {
  render(<PostPhotos photos={photos(7)} />);
  expect(screen.getAllByTestId('post-photo-cell')).toHaveLength(5);
});

test('a tap opens the viewer at that photo and the arrows move between them', () => {
  render(<PostPhotos photos={photos(4)} />);
  fireEvent.click(screen.getAllByTestId('post-photo-cell')[1]);
  expect(screen.getByTestId('viewer-counter')).toHaveTextContent('2/4');
  fireEvent.click(screen.getByLabelText('Picha inayofuata'));
  expect(screen.getByTestId('viewer-counter')).toHaveTextContent('3/4');
  fireEvent.click(screen.getByLabelText('Funga'));
  expect(screen.queryByTestId('photo-viewer')).toBeNull();
});

test('one photo is not drawn here (PostCard keeps its own frame)', () => {
  const { container } = render(<PostPhotos photos={photos(1)} />);
  expect(container).toBeEmptyDOMElement();
});
