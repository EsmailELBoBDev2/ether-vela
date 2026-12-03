// Hold the field's text separately so that a late store echo cannot reset characters already typed.
import { useCallback, useEffect, useRef, useState } from 'react';
import { markSearchInput } from '@vela/core';
import { useHost } from '../../host';

export function useQueryText(): { text: string; change(text: string): void } {
  const { env: { query }, setQuery } = useHost();
  const [text, setText] = useState(query);
  const pending = useRef<string[]>([]);

  useEffect(() => {
    const echoed = pending.current.indexOf(query);
    if (echoed >= 0) {
      pending.current = pending.current.slice(echoed + 1);
      return;
    }
    pending.current = [];
    setText(query);
  }, [query]);

  const change = useCallback((next: string) => {
    markSearchInput(next);
    setText(next);
    pending.current.push(next);
    setQuery(next);
  }, [setQuery]);
  return { text, change };
}
