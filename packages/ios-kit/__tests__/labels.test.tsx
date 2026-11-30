import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it } from 'vitest';
import { BottomSheet } from '../src/BottomSheet';
import { PhoneFiltersSheet } from '../src/PhoneFiltersSheet';
import { GroupedList } from '../src/GroupedList';
import { PickerCell } from '../src/PickerSheet';
import { KitLabelsProvider } from '../src/labels';
import { installPointerEvent } from './pointer';

beforeAll(installPointerEvent);

const noop = () => {};

function Sheets() {
  return (
    <MemoryRouter>
      <BottomSheet open onOpenChange={noop} title="Folha" detents={['medium', 'large']}>
        corpo
      </BottomSheet>
    </MemoryRouter>
  );
}

function Filters() {
  return (
    <MemoryRouter>
      <PhoneFiltersSheet
        open
        onOpenChange={noop}
        sections={[]}
        activeCount={1}
        onClear={noop}
        resultCount={3}
      />
    </MemoryRouter>
  );
}

function Picker() {
  return (
    <MemoryRouter>
      <GroupedList aria-label="x">
        <PickerCell
          multiple
          label="Cat"
          options={[
            { value: 1, label: <span>A</span> },
            { value: 2, label: <span>B</span> },
          ]}
          value={[1, 2]}
          onChange={noop}
        />
      </GroupedList>
    </MemoryRouter>
  );
}

describe('KitLabelsProvider', () => {
  it('keeps the Portuguese defaults without a provider', () => {
    const a = render(<Sheets />);
    expect(screen.getByRole('button', { name: 'Fechar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Expandir' })).toBeTruthy();
    a.unmount();
    const b = render(<Filters />);
    expect(screen.getByRole('button', { name: 'Limpar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ver 3' })).toBeTruthy();
    b.unmount();
    render(<Picker />);
    expect(screen.getByText('2 selecionados')).toBeTruthy();
  });

  it('overrides only the given labels', () => {
    const labels = { close: 'Close', clear: 'Clear', showResults: (n: number) => `Show ${n}` };
    const a = render(
      <KitLabelsProvider labels={labels}>
        <Sheets />
      </KitLabelsProvider>,
    );
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Expandir' })).toBeTruthy();
    a.unmount();
    const b = render(
      <KitLabelsProvider labels={labels}>
        <Filters />
      </KitLabelsProvider>,
    );
    expect(screen.getByRole('button', { name: 'Clear' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show 3' })).toBeTruthy();
    b.unmount();
    render(
      <KitLabelsProvider labels={{ selectedCount: (n) => `${n} picked` }}>
        <Picker />
      </KitLabelsProvider>,
    );
    expect(screen.getByText('2 picked')).toBeTruthy();
  });

  it('merges nested providers over the parent', () => {
    render(
      <KitLabelsProvider labels={{ close: 'Close' }}>
        <KitLabelsProvider labels={{ expand: 'Expand' }}>
          <Sheets />
        </KitLabelsProvider>
      </KitLabelsProvider>,
    );
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Expand' })).toBeTruthy();
  });
});
