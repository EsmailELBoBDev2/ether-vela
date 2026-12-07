import { useIsFocused, useLocalSearchParams } from 'expo-router';
import { resolveUi } from '@vela/skin/src/resolve/ui';
import { fontFace } from '@vela/skin/src/fonts';
import { usePlaybackEndFocus } from '../../src/playback-end-focus';
import { backToOrigin } from '../../src/router';
import { startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { TitleChromeLayout } from '@vela/skin/src/blocks/media/viewport';
import { useTitleToastChrome } from '../../src/surfaces';
import { DetailSystemBars, DocumentScreen } from '../../src/screen';
import { useVela } from '../../src/vela';
import { useVelaState } from '@vela/core/react';
import { useRefreshOwnerFeaturesOnOpen } from '@vela/skin/src/owner-features';
import { opensMediaPage } from '@vela/core';
import { MediaTitleScreen } from '../../src/media/screen';
import { ReadTitleScreen } from '../../src/experiences/read-title';
import { GalleryTitleScreen } from '../../src/experiences/gallery-title';
import { ModalRouteFrame, useModalRoute } from '../../src/modal-route';
import { libraryOpenParams } from '../../src/browse/library-query';
import { clientLaunchParentOrigin } from '../../src/data/platform';
import type { SkinHost } from '@vela/skin';
import { adjacentSeasonIds, openingSeasonName, warmSeasons } from '../../src/detail-season';

type TitleParams = { id: string; library?: string; media?: string; galleryFrom?: string; parent?: string };

export default function Title() {
  const params = useLocalSearchParams<TitleParams>();
  return params.parent ? <SeasonTitle key={params.id} {...params} parent={params.parent} /> : <TitleDetail {...params} />;
}

function SeasonTitle({ parent, ...params }: TitleParams & { parent: string }) {
  const { id } = params;
  const { doc } = useVela();
  const focused = useIsFocused();
  const title = useVelaState(state => openingSeasonName(state.titles[parent]?.value?.seasons, id, state.titles[id]?.value?.title[0]));
  const ready = useVelaState(state => state.titles[id]?.load === 'ready');
  const still = useReducedMotion();
  const [painted, setPainted] = useState(false);
  const available = Boolean(title);
  const library = params.library;
  useModalRoute(useCallback(() => backToOrigin(() => ({
    pathname: '/title/[id]', params: { id: parent, library },
  })), [parent, library]));
  useLayoutEffect(() => {
    if (process.env.EXPO_PUBLIC_VELA_GUIDE_DIAGNOSTICS === '1' && focused) {
      console.info('Vela nav profile', 'season route layout effect', Date.now(), available ? 'heading' : 'loading');
    }
  }, [focused, available]);
  useEffect(() => {
    let second = 0;
    // Let the heading reach the compositor before the detail tree can mount.
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => startTransition(() => setPainted(true)));
    });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, []);
  const block = doc?.document.ui;
  const ui = useMemo(() => resolveUi(block), [block]);
  const { width, height } = useWindowDimensions();
  const small = width < 640;
  return (
    <DetailSystemBars>
      <ModalRouteFrame active={focused} still={still} entry={id} ready={painted && ready}>
        {painted ? <TitleDetail {...params} parent={parent} insideModal /> : (
          <View testID="title-loading-skeleton" pointerEvents="none" style={{
            flex: 1, marginHorizontal: small ? 0 : width * .035, marginVertical: small ? 0 : height * .05,
            backgroundColor: ui.page, borderRadius: ui.radiusPanel, paddingHorizontal: width * .07,
            paddingTop: Math.min(240, height * .26), gap: 18,
          }}>
            {title ? <Text accessibilityRole="header" testID="title-opening-heading" style={{
              ...fontFace(ui.fontDisplay, '400', false), fontSize: small ? 36 : 56, color: ui.ink,
            }}>{title}</Text> : <View style={{ width: '55%', height: 44, backgroundColor: ui.skeleton, borderRadius: 8 }} />}
            <View style={{ width: '28%', height: 12, backgroundColor: ui.skeleton, borderRadius: 4 }} />
          </View>
        )}
      </ModalRouteFrame>
    </DetailSystemBars>
  );
}

function TitleDetail({ id, library, media, galleryFrom, parent, insideModal = false }: TitleParams & { insideModal?: boolean }) {
  // A music, book, audiobook, podcast or photo title draws its own page (docs/media-kinds.md):
  // known from the card that opened it, or from the title once read (its card kind: a podcast's
  // show is 'podcast', never video's 'show').
  const kind = useVelaState(state => state.titles[id ?? '']?.value?.title[0]?.kind);
  const revision = useVelaState(state => state.auth.revision);
  const role = kind ?? media ?? '';
  const mediaPage = opensMediaPage(role);
  const { openTitle, store } = useVela();
  const parentId = useVelaState(state => {
    const title = state.titles[id ?? '']?.value?.title[0];
    return title?.kind === 'season' && !title.poster ? parent || title.showId : undefined;
  });
  const parentPoster = useVelaState(state => parentId ? state.titles[parentId]?.value?.title[0]?.poster : undefined);
  const openingSeason = useVelaState(state => parent
    ? state.titles[parent]?.value?.seasons.find(card => card.id === id)?.name
    : undefined);
  const seasons = useVelaState(state => state.titles[parent || id || '']?.value?.seasons);
  useEffect(() => {
    if (parentId && parentId !== id) void store.catalogue.title(parentId);
  }, [parentId, id, store]);
  const withSeasonContext = useCallback((host: SkinHost): SkinHost => {
    const detail = host.env.detail;
    const title = detail?.title[0];
    if (openingSeason && host.env.load === 'loading') {
      return { ...host, env: { ...host.env, openingTitle: openingSeason } };
    }
    return parentPoster && title && !title.poster
      ? { ...host, env: { ...host.env, detail: { ...detail!, title: [{ ...title, poster: parentPoster }] } } }
      : host;
  }, [openingSeason, parentPoster]);
  useEffect(() => (id ? openTitle(id) : undefined), [id, openTitle, revision]);
  const back = useModalRoute(useCallback(() => backToOrigin(() => library
    ? { pathname: '/library/[id]', params: { id: library, ...libraryOpenParams(store, library) } }
    : '/'), [store, library]), !insideModal);
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused || !seasons?.length) return;
    const warm = new AbortController();
    const timer = setTimeout(() => {
      void warmSeasons(adjacentSeasonIds(seasons, parent ? id : undefined), season => store.catalogue.title(season), warm.signal);
    }, 250);
    return () => { clearTimeout(timer); warm.abort(); };
  }, [focused, id, parent, seasons, store]);
  usePlaybackEndFocus(id, focused);
  const launchable = useVelaState(state => {
    const detail = state.titles[id ?? '']?.value;
    return detail?.canPlay && detail.playTarget === `${id}|app`;
  });
  const prepared = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!focused || !id || !launchable) return;
    const visit = JSON.stringify([revision, id]);
    if (prepared.current === visit) return;
    prepared.current = visit;
    let discard: (() => void) | undefined;
    const dwell = setTimeout(() => { discard = store.catalogue.prepareClientApp(id, clientLaunchParentOrigin()); }, 500);
    return () => {
      clearTimeout(dwell);
      discard?.();
    };
  }, [focused, id, launchable, revision, store]);
  useRefreshOwnerFeaturesOnOpen(focused ? id : undefined);
  const reportChrome = useTitleToastChrome(focused);
  const content = role === 'book' || role === 'series'
    ? <ReadTitleScreen page={role} id={id ?? ''} library={library} active={focused} back={back} />
    : role === 'photo'
      ? <GalleryTitleScreen id={id ?? ''} library={library} galleryFrom={galleryFrom} active={focused} back={back} />
      : mediaPage
        ? <MediaTitleScreen id={id ?? ''} library={library} active={focused} back={back} />
        : <DocumentScreen route="title" entry={id ?? ''} library={library} page={withSeasonContext} insideModal={insideModal} />;
  const chrome = <TitleChromeLayout.Provider value={reportChrome}>{content}</TitleChromeLayout.Provider>;
  return insideModal ? chrome : <DetailSystemBars>{chrome}</DetailSystemBars>;
}
