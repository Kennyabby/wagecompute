import { render, act } from '@testing-library/react';
import { useReopenReceipts } from './PaymentReceiptsModal';

const Host = ({ onReopen }) => { useReopenReceipts(onReopen); return null; };

afterEach(() => window.history.replaceState(null, ''));

test('a page coming Back to a marked entry opens the receipts window', () => {
  window.history.replaceState({ receiptsOpen: { viewType: 'table' } }, '');
  const reopen = jest.fn();
  render(<Host onReopen={reopen} />);
  expect(reopen).toHaveBeenCalledTimes(1);
});

test('a fresh visit without the mark opens nothing', () => {
  const reopen = jest.fn();
  render(<Host onReopen={reopen} />);
  expect(reopen).not.toHaveBeenCalled();
});

test('a page that stays mounted hears it through popstate', () => {
  const reopen = jest.fn();
  render(<Host onReopen={reopen} />);
  window.history.replaceState({ receiptsOpen: {} }, '');
  act(() => { window.dispatchEvent(new PopStateEvent('popstate')); });
  expect(reopen).toHaveBeenCalledTimes(1);
});
