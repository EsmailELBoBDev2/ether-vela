import { useIsFocused, useLocalSearchParams, useRoute } from 'expo-router';
import { usePlaybackEndFocus } from '../../src/playback-end-focus';
import { backToOrigin } from '../../src/router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { TitleChromeLayout } from '@vela/skin/src/blocks/media/viewport';
import { useTitleToastChrome } from '../../src/surfaces';
import { DetailSystemBars, DocumentScreen } from '../../src/screen';
import { useVela } from '../../src/vela';
import { useVelaState } from '@vela/core/react';
import { useRefreshOwnerFeaturesOnOpen } from '@vela/skin/src/owner-features';
import { mergeCastPeople } from '@vela/skin/src/widgets/player/paused-cast-model';
import { needsRelatedRows, opensMediaPage } from '@vela/core';
import { MediaTitleScreen } from '../../src/media/screen';
import { ReadTitleScreen } from '../../src/experiences/read-title';
import { GalleryTitleScreen } from '../../src/experiences/gallery-title';
import { useModalRoute } from '../../src/modal-route';
import { libraryOpenParams } from '../../src/browse/library-query';
import { clientLaunchParentOrigin } from '../../src/data/platform';
import type { SkinHost } from '@vela/skin';
import { adjacentSeasonIds, openingSeasonName, warmSeasons } from '../../src/detail-season';

type TitleParams = { id: string; titleKind?: string; library?: string; media?: string; galleryFrom?: string; parent?: string };

export default function Title() {
  const params = useLocalSearchParams<TitleParams>();
  const { key } = useRoute();
  const visit = JSON.stringify([key, params.id]);
  return <TitleDetail key={visit} {...params} />;
}

function TitleDetail({ id, titleKind, library, media, galleryFrom, parent }: TitleParams) {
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
    ? openingSeasonName(state.titles[parent]?.value?.seasons, id, state.titles[id]?.value?.title[0])
    : undefined);
  const seasons = useVelaState(state => state.titles[parent || id || '']?.value?.seasons);
  useEffect(() => {
    if (parentId && parentId !== id) void store.catalogue.title(parentId);
  }, [parentId, id, store]);
  const [opened, setOpened] = useState<{ id: string; revision: typeof revision }>();
  const openingReadPending = opened?.id !== id || opened?.revision !== revision;
  const focused = useIsFocused();
  const episodeShowId = useVelaState(state => {
    const title = state.titles[id ?? '']?.value?.title[0];
    return title?.kind === 'episode' && title.showId !== id ? title.showId : undefined;
  });
  const episodeShow = useVelaState(state => episodeShowId ? state.titles[episodeShowId]?.value : undefined);
  useEffect(() => {
    if (focused && episodeShowId) void store.catalogue.title(episodeShowId);
  }, [focused, episodeShowId, store, revision]);
  const needsRelated = useVelaState(state => needsRelatedRows(state.titles[id ?? '']?.value));
  const fallbackRelated = useVelaState(state => needsRelated ? state.related[id ?? '']?.value : undefined);
  useEffect(() => {
    if (!focused || !id || openingReadPending || mediaPage || !needsRelated) return;
    return store.catalogue.viewRelated(id);
  }, [focused, id, openingReadPending, mediaPage, needsRelated, store]);
  const withDetailContext = useCallback((host: SkinHost): SkinHost => {
    const source = host.env.detail;
    const detail = source && needsRelatedRows(source) && fallbackRelated?.length
      ? { ...source, related: fallbackRelated }
      : source;
    const title = detail?.title[0];
    const seasonDetail = parentPoster && title && !title.poster
      ? { ...detail!, title: [{ ...title, poster: parentPoster }] }
      : detail;
    const castPeople = seasonDetail && mergeCastPeople(seasonDetail, episodeShow, host.env.episodeSpoilers);
    const pageDetail = seasonDetail && castPeople && castPeople !== seasonDetail.castPeople
      ? { ...seasonDetail, castPeople, cast: castPeople.map(({ name, role }) => role ? `${name} (${role})` : name) }
      : seasonDetail;
    return openingSeason || pageDetail !== source
      ? { ...host, env: { ...host.env, openingTitle: openingSeason, detail: pageDetail } }
      : host;
  }, [fallbackRelated, openingSeason, parentPoster, episodeShow]);
  useEffect(() => (id ? openTitle(id, () => setOpened({ id, revision })) : undefined), [id, openTitle, revision]);
  const back = useModalRoute(useCallback(() => backToOrigin(() => parent && parent !== id
    ? { pathname: '/title/[id]', params: { id: parent, library } }
    : library
      ? { pathname: '/library/[id]', params: { id: library, ...libraryOpenParams(store, library) } }
      : '/'), [store, library, parent, id]));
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
        : <DocumentScreen route="title" entry={id ?? ''} library={library} page={withDetailContext}
          openingTitleReadPending={openingReadPending} seriesTitle={!!parent || titleKind === 'show' || titleKind === 'season'} />;
  const chrome = <TitleChromeLayout.Provider value={reportChrome}>{content}</TitleChromeLayout.Provider>;
  return <DetailSystemBars>{chrome}</DetailSystemBars>;
}
