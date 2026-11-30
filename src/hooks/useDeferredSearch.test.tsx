import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react';
import React, { useState, useCallback } from 'react';
import { useDeferredSearch } from './useDeferredSearch';

interface Item {
  id: number;
  name: string;
}

const ITEMS: Item[] = Array.from({ length: 100 }, (_, i) => ({
  id: i,
  name: `item-${i}`,
}));

function filterFn(item: Item, query: string) {
  if (!query.trim()) return true;
  const q = query.trim().toLowerCase();
  return item.name.toLowerCase().includes(q);
}

function TestComponent({
  items,
  initialQuery,
}: {
  items: Item[];
  initialQuery?: string;
}) {
  const [query, setQuery] = useState(initialQuery ?? '');
  const filterCallback = useCallback(
    (item: Item, q: string) => filterFn(item, q),
    [],
  );
  const { filteredItems, isStale } = useDeferredSearch(items, query, filterCallback);

  return (
    <div>
      <input
        data-testid="search-input"
        value={query}
        onChange={e => setQuery(e.target.value)}
      />
      <span data-testid="is-stale">{isStale ? 'true' : 'false'}</span>
      <span data-testid="count">{filteredItems.length}</span>
      <ul>
        {filteredItems.map(item => (
          <li key={item.id} data-testid={`item-${item.id}`}>
            {item.name}
          </li>
        ))}
      </ul>
    </div>
  );
}

describe('useDeferredSearch', () => {
  beforeEach(() => {
    cleanup();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should return all items when query is empty', () => {
    render(<TestComponent items={ITEMS} />);
    expect(screen.getByTestId('count').textContent).toBe('100');
  });

  it('should filter items based on query', async () => {
    render(<TestComponent items={ITEMS} />);
    const input = screen.getByTestId('search-input');

    await act(async () => {
      fireEvent.change(input, { target: { value: 'item-1' } });
    });

    // After React processes the deferred value, filtered results should update
    await act(async () => {
      vi.runAllTimers();
    });

    const count = screen.getByTestId('count').textContent;
    // "item-1" matches: item-1, item-10..item-19 = 11 items
    expect(Number(count)).toBeGreaterThan(0);
    expect(Number(count)).toBeLessThan(100);
  });

  it('should return isStale as false initially', () => {
    render(<TestComponent items={ITEMS} />);
    expect(screen.getByTestId('is-stale').textContent).toBe('false');
  });

  it('should handle empty items array', () => {
    render(<TestComponent items={[]} />);
    expect(screen.getByTestId('count').textContent).toBe('0');
    expect(screen.getByTestId('is-stale').textContent).toBe('false');
  });

  it('should return all items for non-matching query after settling', async () => {
    const fewItems: Item[] = [
      { id: 1, name: 'alpha' },
      { id: 2, name: 'beta' },
    ];
    render(<TestComponent items={fewItems} />);

    const input = screen.getByTestId('search-input');
    await act(async () => {
      fireEvent.change(input, { target: { value: 'xyz' } });
    });

    await act(async () => {
      vi.runAllTimers();
    });

    expect(screen.getByTestId('count').textContent).toBe('0');
  });

  it('should match partial query after settling', async () => {
    const fewItems: Item[] = [
      { id: 1, name: 'alpha' },
      { id: 2, name: 'beta' },
      { id: 3, name: 'alpha-beta' },
    ];
    render(<TestComponent items={fewItems} />);

    const input = screen.getByTestId('search-input');
    await act(async () => {
      fireEvent.change(input, { target: { value: 'alpha' } });
    });

    await act(async () => {
      vi.runAllTimers();
    });

    expect(screen.getByTestId('count').textContent).toBe('2');
  });

  it('should reset results when query is cleared', async () => {
    const fewItems: Item[] = [
      { id: 1, name: 'alpha' },
      { id: 2, name: 'beta' },
    ];
    render(<TestComponent items={fewItems} />);

    const input = screen.getByTestId('search-input');

    // Type a query
    await act(async () => {
      fireEvent.change(input, { target: { value: 'alpha' } });
    });
    await act(async () => {
      vi.runAllTimers();
    });

    // Clear the query
    await act(async () => {
      fireEvent.change(input, { target: { value: '' } });
    });
    await act(async () => {
      vi.runAllTimers();
    });

    expect(screen.getByTestId('count').textContent).toBe('2');
  });

  it('should handle filterFn that uses both item fields', async () => {
    interface ExtItem {
      id: number;
      title: string;
      desc: string;
    }
    const extItems: ExtItem[] = [
      { id: 1, title: 'hello', desc: 'world' },
      { id: 2, title: 'foo', desc: 'bar' },
    ];

    function ExtTestComponent() {
      const [query, setQuery] = useState('');
      const cb = useCallback(
        (item: ExtItem, q: string) => {
          if (!q.trim()) return true;
          const lower = q.toLowerCase();
          return (
            item.title.toLowerCase().includes(lower) ||
            item.desc.toLowerCase().includes(lower)
          );
        },
        [],
      );
      const { filteredItems } = useDeferredSearch(extItems, query, cb);
      return (
        <div>
          <input
            data-testid="search-input"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          <span data-testid="count">{filteredItems.length}</span>
        </div>
      );
    }

    render(<ExtTestComponent />);
    const input = screen.getByTestId('search-input');

    await act(async () => {
      fireEvent.change(input, { target: { value: 'world' } });
    });
    await act(async () => {
      vi.runAllTimers();
    });

    expect(screen.getByTestId('count').textContent).toBe('1');
  });
});
