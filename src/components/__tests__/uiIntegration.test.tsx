// @vitest-environment happy-dom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEditorStore } from '../../store/useEditorStore';
import { ToastBanner } from '../ToastBanner';
import { ShortcutsHelpModal } from '../ShortcutsHelpModal';
import { ParametricMatesModal } from '../ParametricMatesModal';
import { CncSimulatorPanel } from '../CncSimulatorPanel';
import { extractBoardDrillingMap } from '../../engine/documentation';
import type { FurniturePart } from '../../types/furniture';

function makeUiPart(overrides: Partial<FurniturePart> & { id: string }): FurniturePart {
  return {
    name: overrides.id,
    kind: 'panel',
    width: 600,
    height: 18,
    depth: 400,
    position: [0, 9, 0],
    rotation: [0, 0, 0],
    materialId: 'oak_natural',
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  useEditorStore.getState().clearToast();
  // Drain any leftover modals
  while (useEditorStore.getState().modalStack.length > 0) {
    useEditorStore.setState({ modalStack: [] });
  }
});

describe('UI & Store Integration Suite', () => {
  it('renders Zustand ToastBanner without parent re-renders and respects suppressed flag', () => {
    const { rerender } = render(<ToastBanner />);
    expect(screen.queryByRole('status')).toBeNull();

    act(() => {
      useEditorStore.getState().showToast('Zapisano zmiany w projekcie', 5000);
    });
    expect(screen.getByRole('status').textContent).toBe('Zapisano zmiany w projekcie');

    rerender(<ToastBanner suppressed />);
    expect(screen.queryByRole('status')).toBeNull();

    rerender(<ToastBanner suppressed={false} />);
    act(() => {
      useEditorStore.getState().clearToast();
    });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('closes nested modals strictly LIFO on Escape via useModalA11y and sets dialog ARIA roles', () => {
    const onCloseOuter = vi.fn();
    const onCloseInner = vi.fn();

    const parts = [
      makeUiPart({ id: 'p1', name: 'Blat', width: 1200, height: 36, depth: 700, position: [0, 738, 0] }),
      makeUiPart({ id: 'p2', name: 'Noga 1', width: 60, height: 720, depth: 60, position: [-500, 360, -250] }),
    ];

    const { rerender } = render(
      <>
        <ShortcutsHelpModal open onClose={onCloseOuter} />
        <ParametricMatesModal
          open
          parts={parts}
          constraints={[]}
          onAddConstraints={vi.fn()}
          onDeleteConstraint={vi.fn()}
          onClose={onCloseInner}
        />
      </>
    );

    const dialogs = screen.getAllByRole('dialog');
    expect(dialogs.length).toBe(2);
    expect(dialogs[0].getAttribute('aria-modal')).toBe('true');
    expect(dialogs[1].getAttribute('aria-modal')).toBe('true');

    // First Escape closes ONLY the topmost modal (ParametricMatesModal)
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCloseInner).toHaveBeenCalledTimes(1);
    expect(onCloseOuter).toHaveBeenCalledTimes(0);

    // Unmount inner modal, then second Escape closes the outer modal
    rerender(<ShortcutsHelpModal open onClose={onCloseOuter} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCloseOuter).toHaveBeenCalledTimes(1);
  });

  it('executes 1-click "Zepnij 4 nogi do blatu" parametric recipe in ParametricMatesModal', () => {
    const onAddConstraints = vi.fn();
    const tabletop = makeUiPart({
      id: 'top',
      name: 'Blat dębowy',
      width: 1400,
      height: 36,
      depth: 800,
      position: [0, 738, 0],
    });
    const legs = [
      makeUiPart({ id: 'l1', name: 'Noga FL', width: 60, height: 720, depth: 60, position: [-620, 360, 320] }),
      makeUiPart({ id: 'l2', name: 'Noga FR', width: 60, height: 720, depth: 60, position: [620, 360, 320] }),
      makeUiPart({ id: 'l3', name: 'Noga BL', width: 60, height: 720, depth: 60, position: [-620, 360, -320] }),
      makeUiPart({ id: 'l4', name: 'Noga BR', width: 60, height: 720, depth: 60, position: [620, 360, -320] }),
    ];

    render(
      <ParametricMatesModal
        open
        parts={[tabletop, ...legs]}
        constraints={[]}
        onAddConstraints={onAddConstraints}
        onDeleteConstraint={vi.fn()}
        onClose={vi.fn()}
      />
    );

    const recipeBtn = screen.getByRole('button', { name: /Zepnij 4 nogi do blatu/i });
    fireEvent.click(recipeBtn);

    expect(onAddConstraints).toHaveBeenCalledTimes(1);
    const created = onAddConstraints.mock.calls[0][0];
    // 4 legs × 2 edge constraints (X and Z) = 8 parametric constraints
    expect(created.length).toBe(8);
    expect(created.every((c: { anchorPartId: string }) => c.anchorPartId === 'top')).toBe(true);
  });

  it('renders CncSimulatorPanel metrics and updates CNC Tool Magazine RPM cleanly', () => {
    const onUpdateMagazine = vi.fn();
    const board = makeUiPart({
      id: 'b_cnc',
      name: 'Bok prawy CNC',
      width: 18,
      height: 720,
      depth: 560,
      position: [0, 360, 0],
      catalogHardwareSku: 'BLUM-71B3550',
      dadoGroove: { enabled: true, edge: 'back', insetMm: 16, widthMm: 4, depthMm: 8 },
    });
    const map = extractBoardDrillingMap(board, [board], []);

    render(<CncSimulatorPanel map={map} onUpdateMagazine={onUpdateMagazine} />);

    expect(screen.getByText(/Symulator wrzeciona CNC 2D/i)).toBeTruthy();
    expect(screen.getByText(/Cykl:/i)).toBeTruthy();

    // Open tool magazine editor
    const magBtn = screen.getByRole('button', { name: /Magazyn narzędzi/i });
    fireEvent.click(magBtn);
    expect(screen.getByText('T01')).toBeTruthy();
    expect(screen.getByText('T07')).toBeTruthy();

    // Edit RPM on the first tool row (second numeric input in T01 row)
    const numInputs = screen.getAllByRole('spinbutton') as HTMLInputElement[];
    const rpmInput = numInputs[1]; // [0]=diameter, [1]=rpm
    fireEvent.change(rpmInput, { target: { value: '15500' } });

    expect(onUpdateMagazine).toHaveBeenCalledTimes(1);
    const nextMag = onUpdateMagazine.mock.calls[0][0];
    expect(nextMag[0].rpm).toBe(15500);
  });
});
