import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useStudioQueue } from './StudioQueue';

// The real studio draws on a canvas, which jsdom does not have; a stub keeps the queue logic under test.
jest.mock('./ImageStudio', () => {
  const R = require('react');
  return function MockStudio({ position, hasNext, onSave, onClose }) {
    const edited = (next) => onSave({ file: new File(['x'], `edited-${position.index}.jpg`) }, { next });
    return R.createElement('div', { 'data-testid': 'mock-studio' },
      R.createElement('span', null, `${position.index + 1}/${position.total}`),
      hasNext ? R.createElement('i', null, 'hasNext') : null,
      R.createElement('button', { onClick: () => edited(true) }, 'save-next'),
      R.createElement('button', { onClick: () => edited(false) }, 'save-close'),
      R.createElement('button', { onClick: onClose }, 'cancel'));
  };
});

let result = null;
function Harness({ files }) {
  const { pickWithStudio, studioNode } = useStudioQueue();
  return (
    <div>
      <button onClick={async () => { result = (await pickWithStudio(files)).map((f) => f.name); }}>pick</button>
      {studioNode}
    </div>
  );
}
const picked = () => [new File(['a'], 'a.jpg'), new File(['b'], 'b.jpg')];

beforeEach(() => {
  result = null;
  global.URL.createObjectURL = jest.fn(() => 'blob:test');
  global.URL.revokeObjectURL = jest.fn();
});

test('walks through every picked photo and returns the edited ones in order', async () => {
  render(<Harness files={picked()} />);
  fireEvent.click(screen.getByText('pick'));
  expect(screen.getByText('1/2')).toBeInTheDocument();
  expect(screen.getByText('hasNext')).toBeInTheDocument();
  fireEvent.click(screen.getByText('save-next'));
  expect(screen.getByText('2/2')).toBeInTheDocument();
  fireEvent.click(screen.getByText('save-close'));
  await waitFor(() => expect(result).toEqual(['edited-0.jpg', 'edited-1.jpg']));
  expect(screen.queryByTestId('mock-studio')).not.toBeInTheDocument();
});

test('cancelling a photo keeps the original and moves on', async () => {
  render(<Harness files={picked()} />);
  fireEvent.click(screen.getByText('pick'));
  fireEvent.click(screen.getByText('cancel'));
  expect(screen.getByText('2/2')).toBeInTheDocument();
  fireEvent.click(screen.getByText('save-close'));
  await waitFor(() => expect(result).toEqual(['a.jpg', 'edited-1.jpg']));
});

test('closing on a middle photo finishes the batch and keeps the rest as picked', async () => {
  const three = [new File(['a'], 'a.jpg'), new File(['b'], 'b.jpg'), new File(['c'], 'c.jpg')];
  render(<Harness files={three} />);
  fireEvent.click(screen.getByText('pick'));
  fireEvent.click(screen.getByText('save-close'));
  await waitFor(() => expect(result).toEqual(['edited-0.jpg', 'b.jpg', 'c.jpg']));
});
