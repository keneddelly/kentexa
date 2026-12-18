import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import EsterFloatingAssistant from './EsterFloatingAssistant';

jest.mock('../pages/KentexaGuide', () => ({
  __esModule: true,
  default: ({ welcomeMessage, onClose }) => (
    <div data-testid="mock-ester-chat">
      <span>{welcomeMessage}</span>
      <button type="button" onClick={onClose}>close</button>
    </div>
  ),
}));

beforeEach(() => {
  window.localStorage.clear();
});

test('greets a member by first name and opens Ester as a full-screen chat', async () => {
  render(<EsterFloatingAssistant currentUser={{ id: 7, firstName: 'Kened' }} onNavigate={jest.fn()} />);

  expect(screen.getByTestId('ester-welcome-preview').textContent).toContain('Mambo Kened!');
  expect(screen.getAllByRole('img', { name: 'Ester' }).length).toBeGreaterThan(0);
  fireEvent.click(screen.getByTestId('ester-floating-button'));

  const panel = await screen.findByTestId('ester-floating-panel');
  expect(panel.getAttribute('role')).toBe('dialog');
  expect(panel.getAttribute('aria-modal')).toBe('true');
  expect(panel.style.position).toBe('fixed');
  expect(panel.style.width).toBe('100vw');
  expect(panel.style.height).toBe('100vh');
  expect(panel.style.minHeight).toBe('100dvh');
  expect(panel.style.maxHeight).toBe('100dvh');
  // The overlay must escape App/page stacking contexts so the bottom nav cannot cover the composer.
  expect(panel.parentElement).toBe(document.body);
  expect(await screen.findByTestId('mock-ester-chat')).toBeTruthy();
  expect(screen.getByText('Mambo Kened! Mimi naitwa Ester. Naweza kukusaidia kitu?')).toBeTruthy();
  expect(screen.queryByTestId('ester-floating-button')).toBeNull();
  fireEvent.click(screen.getByText('close'));
  await waitFor(() => expect(screen.queryByTestId('ester-floating-panel')).toBeNull());
  expect(screen.getByTestId('ester-floating-button')).toBeTruthy();
});

test('does not repeat the first greeting for a returning member', () => {
  window.localStorage.setItem('kentexa_ester_greeted_8', '1');
  render(<EsterFloatingAssistant currentUser={{ id: 8, name: 'Kened M.' }} onNavigate={jest.fn()} />);
  expect(screen.queryByTestId('ester-welcome-preview')).toBeNull();
});
