import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary';

function Broken(): never {
  throw new TypeError('x is undefined');
}

afterEach(() => vi.restoreAllMocks());

describe('ErrorBoundary', () => {
  it('shows the children while nothing fails', () => {
    render(
      <ErrorBoundary>
        <p>layar</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText('layar')).toBeInTheDocument();
  });

  it('shows the error and the version instead of an empty page, with MUAT ULANG', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );
    expect(screen.getByText('Aplikasi mengalami kesalahan.')).toBeInTheDocument();
    expect(screen.getByLabelText('Detail kesalahan')).toHaveTextContent(
      'TypeError: x is undefined',
    );
    expect(screen.getByLabelText('Detail kesalahan')).toHaveTextContent(`Versi ${__APP_VERSION__}`);
    expect(screen.getByRole('button', { name: 'MUAT ULANG' })).toBeEnabled();
  });
});
