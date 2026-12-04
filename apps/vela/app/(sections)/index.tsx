import { useEffect } from 'react';
import { useLiveSurface } from '@vela/skin';
import { DocumentScreen } from '../../src/screen';
import { useVela } from '../../src/vela';
import { useSectionFocus } from '../../src/section-focus';

export default function Home() {
  const vela = useVela();
  const focused = useSectionFocus() ?? false;
  const { store } = vela;
  useEffect(() => {
    if (focused) void store.home.refresh('ambient');
  }, [focused, store]);
  // A live home (`live.home`) holds the preview tile and listings only while home is the
  // visible route without a query.
  const env = vela.host('home', 'home')?.env;
  useLiveSurface('home', focused && env?.canLive === true && !!vela.doc?.document.live?.home && env.query === '');
  return <DocumentScreen route="home" entry="home" sharedShell />;
}
