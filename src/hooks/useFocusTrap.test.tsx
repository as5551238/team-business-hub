import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import React, { useRef } from 'react';
import { useFocusTrap } from './useFocusTrap';

// Test wrapper component
function TestModal({ active, initialFocusSelector }: { active: boolean; initialFocusSelector?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, active, { initialFocusSelector });
  if (!active) return null;
  return (
    <div ref={ref} data-testid="modal">
      <button data-testid="btn-first">First</button>
      <input data-testid="input-middle" type="text" />
      <button data-testid="btn-last">Last</button>
    </div>
  );
}

describe('useFocusTrap', () => {
  beforeEach(() => {
    cleanup();
    document.body.innerHTML = '';
  });

  it('should be defined', () => {
    expect(useFocusTrap).toBeDefined();
  });

  it('renders modal content when active', () => {
    render(<TestModal active={true} />);
    expect(screen.getByTestId('modal')).toBeTruthy();
    expect(screen.getByTestId('btn-first')).toBeTruthy();
    expect(screen.getByTestId('input-middle')).toBeTruthy();
    expect(screen.getByTestId('btn-last')).toBeTruthy();
  });

  it('does not render when inactive', () => {
    render(<TestModal active={false} />);
    expect(screen.queryByTestId('modal')).toBeNull();
  });

  it('auto-focuses the first focusable element when activated', () => {
    render(<TestModal active={true} />);
    // Wait for requestAnimationFrame
    return new Promise<void>(resolve => {
      requestAnimationFrame(() => {
        const first = screen.getByTestId('btn-first');
        expect(document.activeElement).toBe(first);
        resolve();
      });
    });
  });

  it('focuses element matching initialFocusSelector when provided', () => {
    render(<TestModal active={true} initialFocusSelector="input" />);
    return new Promise<void>(resolve => {
      requestAnimationFrame(() => {
        const input = screen.getByTestId('input-middle');
        expect(document.activeElement).toBe(input);
        resolve();
      });
    });
  });

  it('traps Tab key: wraps from last to first on forward Tab', () => {
    const { container } = render(<TestModal active={true} />);
    const modal = container.querySelector('[data-testid="modal"]') as HTMLElement;
    const lastBtn = screen.getByTestId('btn-last');

    // Focus the last element
    lastBtn.focus();
    expect(document.activeElement).toBe(lastBtn);

    // Simulate Tab on the modal
    const tabEvent = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    modal.dispatchEvent(tabEvent);

    // Should have prevented default and focused first element
    const firstBtn = screen.getByTestId('btn-first');
    expect(document.activeElement).toBe(firstBtn);
  });

  it('traps Tab key: wraps from first to last on Shift+Tab', () => {
    const { container } = render(<TestModal active={true} />);
    const modal = container.querySelector('[data-testid="modal"]') as HTMLElement;
    const firstBtn = screen.getByTestId('btn-first');

    // Focus the first element
    firstBtn.focus();
    expect(document.activeElement).toBe(firstBtn);

    // Simulate Shift+Tab on the modal
    const shiftTabEvent = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
    modal.dispatchEvent(shiftTabEvent);

    // Should have focused last element
    const lastBtn = screen.getByTestId('btn-last');
    expect(document.activeElement).toBe(lastBtn);
  });

  it('does not interfere when container is inactive', () => {
    const { container } = render(<TestModal active={false} />);
    // No event listeners should be attached
    expect(container.querySelector('[data-testid="modal"]')).toBeNull();
  });
});
