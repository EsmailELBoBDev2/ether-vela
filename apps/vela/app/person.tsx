import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { backToOrigin } from '../src/router';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Platform } from 'react-native';
import { useVela, useVelaState } from '@vela/core/react';
import { libraryCard, msg, personSectionLabels, type Card, type Load } from '@vela/core';
import type { SkinHost } from '@vela/skin';
import { DetailSystemBars, DocumentScreen } from '../src/screen';
import { closeModal } from '../src/modal-motion';

/** A person's server-provided filmography, drawn by the active skin. */
export default function PersonPage() {
  const params = useLocalSearchParams<{ id?: string; title?: string; name?: string; library?: string }>();
  return <DetailSystemBars><PersonContent key={JSON.stringify(params)} /></DetailSystemBars>;
}

function PersonContent() {
  const { id = '', title = '', name = '', library = '' } = useLocalSearchParams<{ id?: string; title: string; name: string; library?: string }>();
  const store = useVela();
  const detail = useVelaState(state => state.titles[title]);
  const credit = detail?.value && [...detail.value.castPeople, ...detail.value.crewPeople]
    .find(person => id ? person.id === id : person.name === name);
  // Opened from a library (its people tab, a title in it): that library's scope and card shape.
  const libraries = useVelaState(state => state.libraries.load);
  const scope = store.catalogue.libraryScope(library || undefined);
  const card = scope ? libraryCard(scope.presentation?.card) : undefined;
  const headings = personSectionLabels(scope);
  const moviesLabel = msg(headings.movies);
  const tvLabel = msg(headings.tv);
  const person = credit ?? (id ? { id, name, canOpen: true, portrait: '', role: '' } : undefined);
  const [items, setItems] = useState<Card[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [status, setStatus] = useState<Load>('idle');
  const [request, setRequest] = useState<{ cursor?: string } | null>({});
  const loading = request !== null;
  const failed = status === 'failed';
  const [profile, setProfile] = useState<{ name: string; portrait: string; knownFor: string; biography: string; birthday: string }>();
  useEffect(() => { if (title && !detail) void store.catalogue.title(title); }, [store, title, detail]);
  // A direct link waits for the library list, which supplies filmography support and scope.
  const listed = libraries === 'ready' || libraries === 'failed';
  const canRead = Boolean(detail?.value || detail?.load === 'failed' || !title) && (listed || !!title);
  const personId = person?.id;
  const canOpen = person?.canOpen;
  useEffect(() => {
    if (!request || !canRead) return;
    const controller = new AbortController();
    // A suspended request can resume, while completed pages and their cursor stay in state.
    const next = request.cursor;
    void store.catalogue.personTitles(canOpen ? personId : undefined, library || undefined, next, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setItems(previous => next ? [...previous, ...result.items] : result.items);
      setCursor(result.cursor);
      setStatus('ready');
      setRequest(null);
    }).catch(() => {
      if (controller.signal.aborted) return;
      setStatus('failed');
      setRequest(null);
    });
    return () => controller.abort();
  }, [request, canRead, canOpen, personId, library, store]);
  useEffect(() => {
    if (!canOpen || !personId || profile) return;
    let active = true;
    void store.catalogue.personDetails(personId).then(value => { if (active) setProfile(value); }).catch(() => {});
    return () => { active = false; };
  }, [store, personId, canOpen, profile]);
  useFocusEffect(useCallback(() => {
    const back = () => closeModal(backToOrigin);
    if (Platform.OS !== 'web') {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
      return () => subscription.remove();
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) { event.preventDefault(); back(); }
      if (event.key === 'ArrowDown' && !event.defaultPrevented) {
        const current = document.activeElement as HTMLElement | null;
        const id = current?.getAttribute('data-testid');
        if (id !== 'detail-close' && id !== 'detail-summary-more') return;
        const visible = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector)).find(element => !element.closest('[aria-hidden="true"]') && element.getBoundingClientRect().height > 0);
        const next = id === 'detail-close' ? visible('[data-testid="detail-summary-more"]') ?? visible('[data-testid^="title-"]') : visible('[data-testid^="title-"]');
        if (next) { event.preventDefault(); next.focus(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []));
  const page = useCallback((host: SkinHost): SkinHost => ({
    ...host,
    env: { ...host.env, load: failed ? 'failed' : loading && !items.length ? 'loading' : 'ready',
      personPage: { name: profile?.name ?? name, portrait: profile?.portrait || person?.portrait || '', role: profile?.knownFor || person?.role || '', biography: profile?.biography ?? '', birthday: profile?.birthday ?? '', items, more: !!cursor, loading, card, moviesLabel, tvLabel } },
    dispatch: (action, arg) => {
      if (action === 'personMore') { if (cursor && !loading) setRequest({ cursor }); }
      else if (action === 'retry') { setStatus('idle'); setRequest({}); }
      else host.dispatch(action, arg);
    },
  }), [name, person?.portrait, person?.role, profile, items, cursor, loading, failed, card, moviesLabel, tvLabel]);
  return <DocumentScreen route="person" entry={title} library={library} page={page} />;
}
