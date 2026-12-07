import { useRef, useState } from 'react';
import { TvKeyboard, type TvKeyboardProps } from '../common/tv-keyboard';

type SearchKeyboardProps = Omit<TvKeyboardProps, 'kind' | 'onChangeText' | 'onDone' | 'onClose'> & {
  onDone(value: string): void;
  onClose(value: string): void;
};

/** Editing the modal's line is local. Publishing a query redraws the results and shell behind
 * the keyboard, so do it after the viewer finishes editing or dismisses the modal. */
export function SearchKeyboard({ value, onDone, onClose, ...props }: SearchKeyboardProps) {
  const [draft, setDraft] = useState(value);
  const latest = useRef(draft);
  return <TvKeyboard {...props} kind="search" value={draft} onChangeText={text => {
    latest.current = text;
    setDraft(text);
  }} onDone={() => onDone(latest.current)} onClose={() => onClose(latest.current)} />;
}
