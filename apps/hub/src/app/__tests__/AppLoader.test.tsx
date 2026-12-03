import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AppLoader } from '../AppLoader';

describe('AppLoader', () => {
  it('is a full-screen status with the four quarters of the mark', () => {
    const { container } = render(<AppLoader />);
    const status = screen.getByRole('status');
    expect(status).toHaveClass('hub-app-loader--screen');
    expect(container.querySelectorAll('svg path')).toHaveLength(4);
  });

  it('takes its own label and an inline size', () => {
    render(<AppLoader inline label="Carregando seus Hubs..." />);
    expect(screen.getByRole('status', { name: 'Carregando seus Hubs...' })).toHaveClass(
      'hub-app-loader--inline',
    );
  });

  it('gives each instance its own gradient id', () => {
    const { container } = render(
      <>
        <AppLoader />
        <AppLoader inline />
      </>,
    );
    const ids = [...container.querySelectorAll('linearGradient')].map((g) => g.id);
    expect(new Set(ids).size).toBe(2);
  });
});
