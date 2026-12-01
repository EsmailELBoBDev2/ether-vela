// Capability-backed title mutations shown on every built-in title surface.
import { downloadOfferReason, downloadPercent, isPlayableDownload, msg, type DownloadOffer, type TitleActions as Actions, type WatchRequest } from '@vela/core';
import { useVela, useVelaState } from '@vela/core/react';
import { useCallback, useEffect, useState, type ReactNode, type ComponentRef } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { FocusPressable } from '../focus';
import { HostContext, useHost, type SkinHost } from '../host';
import { useServerSwitch } from './auth/servers';
import Svg, { Circle } from 'react-native-svg';
import { Glyph } from './common/controls';
import { confirmAction } from './common/confirm';
import { SheetModal } from './common/sheet-modal';
import { useLook } from './common/look';
import type { TitleVersions, VersionItem } from '@vela/core';
import { WatchFeedbackToast, useWatchFeedback } from './watch-feedback';
import { selectedVersion, versionAvailability, versionLabel, versionPlayArg, versionSheetFacts, versionSummary } from './versions';

/** Supplies the title document's version bindings and handles its sheet action. */
export function TitleVersionsScope({ id, host, children }: {
  id: string; host: SkinHost; children(host: SkinHost): ReactNode;
}) {
  const vela = useVela();
  const [data, setData] = useState<TitleVersions | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let live = true;
    if (id) void vela.catalogue.titleVersions(id).then(value => { if (live) setData(value); }).catch(() => {});
    return () => { live = false; };
  }, [vela, id]);
  const hasVersions = (data?.versions.length ?? 0) > 1;
  const current = data && (selectedVersion(data.versions, data.selectedVersionId) ?? data.versions[0]);
  const dispatch = useCallback<SkinHost['dispatch']>((action, arg) => {
    if (action === 'openVersions') {
      if (hasVersions) setOpen(true);
    } else host.dispatch(action, arg);
  }, [host.dispatch, hasVersions]);
  const scoped: SkinHost = {
    ...host,
    env: { ...host.env, hasVersions, versionLabel: current ? versionSummary(current) : '' },
    dispatch,
  };
  return <>
    {children(scoped)}
    {data && <HostContext.Provider value={host}>
      <VersionsSheet id={id} data={data} open={open} setOpen={setOpen} setData={setData} />
    </HostContext.Provider>}
  </>;
}

function VersionsSheet({ id, data, open, setOpen, setData }: {
  id: string; data: TitleVersions; open: boolean; setOpen(open: boolean): void; setData(data: TitleVersions): void;
}) {
  const vela = useVela();
  const host = useHost();
  const look = useLook();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { small, tv: roomier } = host.env;
  const menuWidth = data.versions.some(version => version.disc && version.disc.menus !== 'none')
    ? (small ? 66 : 126)
    : undefined;
  const play = (version: VersionItem) => {
    setOpen(false);
    host.dispatch('play', versionPlayArg(id, version));
  };
  const openMenu = (version: VersionItem) => {
    setOpen(false);
    host.dispatch('openDiscMenu', `${id}|${version.id}`);
  };
  const automatic = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try { setData(await vela.catalogue.clearVersionChoice(id)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not clear your choice'); }
    finally { setBusy(false); }
  };
  return (
    <SheetModal open={open} dismissOnBackdrop scrim={look.ui.scrim} still={look.still} onRequestClose={() => setOpen(false)}>
      <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { justifyContent: 'center', alignItems: 'center', padding: 16 }]}>
        <ScrollView testID="versions-sheet" style={{ flexGrow: 0, flexShrink: 1, maxHeight: '92%', width: 800, maxWidth: '100%', backgroundColor: look.ui.page, borderRadius: look.ui.radiusPanel }}
          contentContainerStyle={{ padding: small ? 12 : 20, gap: small ? 6 : 8 }}>
          <Text style={[look.text({ 'font-size': small ? '22px' : '26px', 'font-weight': '700' }), { paddingHorizontal: 4, marginBottom: 4 }]}>Versions</Text>
          {data.rememberedChoice?.scope === 'show' ? <Text style={look.text({ 'font-size': '14px', color: '$ui.inkSecondary' })}>Your choice for this show: {data.rememberedChoice.label}</Text> : null}
          {data.versions.map(version => <VersionRow key={version.id} version={version} selected={version.id === data.selectedVersionId}
            disabled={busy} small={small} roomier={roomier} menuWidth={menuWidth} run={() => play(version)} openMenu={() => openMenu(version)} />)}
          {error ? <Text accessibilityRole="alert" style={look.text({ color: '$ui.live' })}>{error}</Text> : null}
          {data.rememberedChoice ? <VersionButton label="Use automatic" quiet run={() => void automatic()} disabled={busy}
            style={{ alignSelf: 'flex-start', paddingHorizontal: small ? 8 : 12 }} /> : null}
        </ScrollView>
      </View>
    </SheetModal>
  );
}

function VersionRow({ version, selected, disabled, small, roomier, menuWidth, run, openMenu }: {
  version: VersionItem; selected: boolean; disabled: boolean; small: boolean; roomier: boolean; menuWidth?: number;
  run(): void; openMenu(): void;
}) {
  const look = useLook();
  const unavailable = version.availability === 'unavailable';
  const { name, chips } = versionSheetFacts(version);
  const status = unavailable ? 'Unavailable' : version.availability === 'fetch' ? 'Preparing'
    : version.remembered ? 'Your choice' : version.pinned ? 'Pinned' : '';
  const visibleChips = small ? (status ? [] : chips.slice(0, 1)) : chips;
  const disc = version.disc;
  const hasMenu = !!disc && disc.menus !== 'none';
  const actionHeight = roomier || small ? 44 : 38;
  const chipStyle = look.text({ 'font-size': small ? '11px' : '12px', color: '$ui.inkSecondary' });
  return (
    <View testID="version-card" style={{
      height: roomier ? 64 : 56, flexDirection: 'row', alignItems: 'center', gap: small ? 6 : 12,
      paddingHorizontal: small ? 8 : 12, borderRadius: look.ui.radiusCard, borderWidth: 1,
      borderColor: selected ? look.ui.glassEdgeStrong : look.ui.glassEdge, backgroundColor: look.ui.raised,
    }}>
      <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: small ? 4 : 8 }}>
        {selected ? <View accessible={false}><Glyph symbol="checkmark" size={small ? 12 : 15} color={look.ui.accent} /></View> : null}
        <Text numberOfLines={1} style={[look.text({ 'font-size': small ? '13px' : '16px', 'font-weight': '700' }),
          { flexShrink: 1, maxWidth: visibleChips.length && !small ? '58%' : '100%', color: unavailable ? look.ui.inkSecondary : look.ui.ink }]}>{name}</Text>
        {visibleChips.length ? <View style={{ flex: small ? undefined : 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', overflow: 'hidden', height: 22, columnGap: 4 }}>
          {visibleChips.map(chip => <View key={chip} style={{ maxWidth: '100%', height: 22, marginBottom: 2, justifyContent: 'center', paddingHorizontal: small ? 4 : 7, backgroundColor: look.ui.control, borderRadius: look.ui.radiusControl }}>
            <Text numberOfLines={1} style={chipStyle}>{chip}</Text>
          </View>)}
        </View> : null}
        {status ? <Text numberOfLines={1} style={[chipStyle, { backgroundColor: look.ui.control, borderRadius: look.ui.radiusControl,
          maxWidth: '42%', flexShrink: 0, paddingHorizontal: small ? 4 : 7, paddingVertical: 3 }]}>{status}</Text> : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: small ? 4 : 6 }}>
        <VersionButton label="Play" glyph="play-fill" primary selected={selected} accessibilityLabel={`Play ${versionLabel(version)}. ${versionAvailability(version)}`}
          disabled={disabled || unavailable} run={run} style={{ width: small ? 62 : 76, height: actionHeight }} />
        {hasMenu ? <VersionButton label={small ? 'Menu' : disc.format === 'dvd' ? 'DVD menu' : 'Blu-ray menu'}
          accessibilityLabel={disc.format === 'dvd' ? 'DVD menu' : 'Blu-ray menu'} glyph="disc"
          disabled={disabled || unavailable} run={openMenu} style={{ width: menuWidth, height: actionHeight }} />
          : menuWidth ? <View style={{ width: menuWidth }} /> : null}
      </View>
    </View>
  );
}

function VersionButton({ label, accessibilityLabel, glyph, primary, selected, quiet, run, disabled, style }: {
  label: string; accessibilityLabel?: string; glyph?: string; primary?: boolean; selected?: boolean; quiet?: boolean;
  run(): void; disabled?: boolean; style?: ViewStyle;
}) {
  const look = useLook();
  const compact = useHost().env.small;
  const [focused, setFocused] = useState(false);
  const ink = primary && !focused ? look.ui.inkInverse : quiet && !focused ? look.ui.inkSecondary : look.ui.ink;
  return <FocusPressable accessibilityRole={primary ? 'radio' : 'button'} accessibilityLabel={accessibilityLabel ?? label}
    accessibilityState={{ checked: primary ? selected : undefined, disabled: !!disabled }} disabled={disabled}
    onPress={run} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    style={[{
      height: 44, flexDirection: 'row', gap: compact ? 4 : 6, justifyContent: 'center', alignItems: 'center',
      borderRadius: look.ui.radiusControl, borderWidth: 1,
      borderColor: focused ? look.ui.accent : primary || quiet ? 'transparent' : look.ui.glassEdge,
      backgroundColor: focused ? look.ui.focusFill : primary ? look.ui.ink : quiet ? 'transparent' : look.ui.control,
      opacity: disabled ? 0.5 : 1,
    }, style]}>
    {glyph ? <Glyph symbol={glyph} size={compact ? 13 : 15} color={ink} /> : null}
    <Text numberOfLines={1} style={[look.text({ 'font-size': compact ? '12px' : '14px', 'font-weight': quiet ? '600' : '700' }), { color: ink }]}>{label}</Text>
  </FocusPressable>;
}

export function TitleActions() {
  const vela = useVela();
  const host = useHost();
  const look = useLook();
  const title = host.env.detail?.title[0];
  const id = title?.id ?? '';
  const showFeedback = useWatchFeedback();
  const [actions, setActions] = useState<Actions | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => {
    let live = true;
    setActions(null);
    if (id) void vela.catalogue.titleActions(id).then(value => { if (live) setActions(value); }).catch(() => {});
    return () => { live = false; };
  }, [vela, id]);
  const hasWatchActions = !!actions && (actions.watched || actions.favorite || actions.watchlist || actions.notInterested);
  const supportsDownloads = useVelaState(state => state.downloads.supported);
  const downloadTitle = supportsDownloads && (title?.kind === 'movie' || title?.kind === 'episode');
  if (!title || (!hasWatchActions && !host.env.canPlaylists && !downloadTitle)) return null;

  const change = async (value: Omit<WatchRequest, 'idempotencyKey'>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await vela.catalogue.setTitleWatch(id, value);
      if (value.notInterested === true) showFeedback(id, title.name, actions?.watch.thumbsUp === true);
      setActions(await vela.catalogue.titleActions(id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : msg('cardMenu.actionFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ alignItems: 'flex-start', maxWidth: '100%', gap: 4 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: 2 }}>
        {actions?.watched ? <ActionButton testID="detail-watch-played" disabled={busy}
          icon={actions.watch.played ? 'check-circle' : 'checkmark'} active={actions.watch.played}
          label={msg(title?.kind === 'show'
            ? actions.watch.played ? 'cardMenu.markShowUnwatched' : 'cardMenu.markShowWatched'
            : actions.watch.played ? 'cardMenu.markUnwatched' : 'cardMenu.markWatched')}
          run={() => void change({ played: !actions.watch.played })} /> : null}
        {actions?.favorite ? <ActionButton testID="detail-watch-favourite" disabled={busy}
          icon={actions.watch.favorite ? 'heart-fill' : 'heart'} active={actions.watch.favorite}
          label={msg(actions.watch.favorite ? 'cardMenu.removeFavourite' : 'cardMenu.addFavourite')}
          run={() => void change({ favorite: !actions.watch.favorite })} /> : null}
        {actions?.watchlist ? <ActionButton testID="detail-watch-watchlist" disabled={busy}
          icon={actions.watch.watchlisted ? 'bookmark-fill' : 'bookmark'} active={actions.watch.watchlisted}
          label={msg(actions.watch.watchlisted ? 'cardMenu.removeWatchlist' : 'cardMenu.addWatchlist')}
          run={() => void change({ watchlisted: !actions.watch.watchlisted })} /> : null}
        {actions?.notInterested ? <ActionButton testID="detail-not-interested" disabled={busy}
          icon="thumbs-down" active={!!title.notInterested}
          label={msg(title.notInterested ? 'cardMenu.clearNotInterested' : 'cardMenu.notInterested')}
          run={() => void change({ notInterested: !title.notInterested })} /> : null}
        {actions?.notInterested && actions.thumbsUp ? <ActionButton testID="detail-thumbs-up" disabled={busy}
          icon="thumbs-up" active={!!title.thumbsUp}
          label={msg(title.thumbsUp ? 'cardMenu.clearThumbsUp' : 'cardMenu.thumbsUp')}
          run={() => void change({ thumbsUp: !title.thumbsUp })} /> : null}
        {host.env.canPlaylists ? <ActionButton testID="detail-add-playlist" disabled={busy}
          icon="playlist-add" active={false} label={msg('cardMenu.addToPlaylist')}
          run={() => host.dispatch('addToPlaylist', `${id}|${title.kind}`)} /> : null}
        {downloadTitle ? <TitleDownload key={id} id={id} kind={title.kind} name={title.name} onError={setError} onNote={setNote} /> : null}
      </View>
      <WatchFeedbackToast title={id} />
      {error ? <Text accessibilityRole="alert" style={look.text({ 'font-size': '13px', color: '$ui.accent' })}>{error}</Text> : null}
      {note && !error ? <Text testID="detail-download-note" style={[look.text({ 'font-size': '13px', color: '$ui.inkSecondary' }), { maxWidth: '100%', flexShrink: 1 }]}>{note}</Text> : null}
    </View>
  );
}

const SAVE_FILE_NOTE = 'This browser may clear stored videos, so Vela saves the file to your downloads instead.';

function TitleDownload({ id, kind, name, onError, onNote }: { id: string; kind: string; name: string; onError(message: string): void; onNote(message: string): void }) {
  const vela = useVela();
  const host = useHost();
  const switcher = useServerSwitch();
  const look = useLook();
  const revision = useVelaState(state => state.auth.revision);
  const persisted = useVelaState(state => state.downloads.persisted);
  const item = useVelaState(state => state.downloads.items.find(item => item.titleId === id));
  const [offer, setOffer] = useState<DownloadOffer>({ kind: 'none', reason: 'unsupported' });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    let current = true;
    void vela.downloads.offer(kind).then(value => {
      if (current) setOffer(value);
    }).catch(() => {});
    return () => { current = false; };
  }, [vela, revision, kind, persisted]);
  const reason = downloadOfferReason(offer);
  // Why this title saves a file or can't be downloaded here is information, not an error.
  const note = item ? '' : offer.kind === 'save-file' ? SAVE_FILE_NOTE : offer.kind === 'none' && offer.reason === 'browser' ? reason : '';
  useEffect(() => {
    onNote(note);
    return () => onNote('');
  }, [note, onNote]);
  if (offer.kind === 'none' && !item) return null;

  const versionId = async () => (await vela.catalogue.titleVersions(id).catch(() => null))?.selectedVersionId ?? undefined;
  const download = async () => {
    if (busy) return;
    setBusy(true);
    onError('');
    try {
      let started: unknown;
      if (item?.status === 'failed' || item?.status === 'paused') {
        started = await vela.downloads.resume(id);
      } else {
        const version = await versionId();
        if (vela.getState().auth.revision !== revision) return;
        started = await vela.downloads.enqueue(id, { versionId: version });
      }
      // A browser that won't keep its storage turns Download into Save file; the note says why.
      if (!started && vela.getState().downloads.persisted === false && vela.getState().downloads.traits.engine === 'page') {
        vela.downloads.clearError();
        return;
      }
      setFailed(!started);
      if (!started) onError(vela.getState().downloads.error || 'Could not start the download');
    } finally {
      setBusy(false);
    }
  };
  const saveFile = async () => {
    if (busy) return;
    setBusy(true);
    onError('');
    try {
      const version = await versionId();
      if (vela.getState().auth.revision !== revision) return;
      const done = await vela.downloads.saveFile(id, { versionId: version });
      setSaved(done);
      if (!done && vela.getState().downloads.error) onError(vela.getState().downloads.error);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!await confirmAction('Remove download?', name, 'Remove')) return;
    if (vela.getState().auth.revision !== revision) return;
    await vela.downloads.remove(id).catch(() => onError('Could not remove the download'));
  };
  const downloaded = isPlayableDownload(item);
  const status = item?.status;
  const transferring = status === 'queued' || status === 'downloading';
  const retry = status === 'failed' || failed;
  const percent = downloadPercent(item);
  const saving = !item && offer.kind === 'save-file';
  const label = saving ? (busy ? 'Saving file' : saved ? 'Saved' : 'Save file')
    : downloaded ? 'Downloaded' : busy ? 'Preparing download' : status === 'downloading' ? 'Downloading' :
    status === 'queued' ? 'Download queued' : retry ? 'Retry download' : status === 'paused' ? 'Resume download' : 'Download';
  const press = () => {
    if (saving) void saveFile();
    else if (downloaded) {
      // The page has no native action sheet: the Downloads library plays and deletes there.
      if (Platform.OS === 'web') {
        if (switcher?.openDownloads) switcher.openDownloads();
        else host.dispatch('play', id);
        return;
      }
      Alert.alert(name, undefined, [
        { text: 'Play offline', onPress: () => host.dispatch('play', id) },
        { text: 'Remove', style: 'destructive', onPress: () => void remove() },
        { text: 'Cancel', style: 'cancel' },
      ]);
    } else if (transferring) switcher?.openDownloads?.();
    else void download();
  };
  return <ActionButton label={label} icon={saving ? (saved ? 'checkmark' : 'download') : retry && !downloaded ? 'restart' : status === 'queued' && !downloaded ? 'clock' : 'download'}
    testID="detail-download" disabled={busy || (transferring && !downloaded && !switcher?.openDownloads)} round
    active={downloaded} run={press} value={status === 'downloading' && percent !== undefined ? `${percent}%` : undefined}>
    {downloaded ? <View pointerEvents="none" style={{
      // A TV's 3px focus border moves the button's content box inward: keep the badge on the rim.
      position: 'absolute', right: Platform.isTV ? -4 : -1, bottom: Platform.isTV ? -4 : -1, width: 16, height: 16, borderRadius: 8,
      alignItems: 'center', justifyContent: 'center', backgroundColor: look.ui.ink,
    }}><Glyph symbol="checkmark" size={11} color={look.ui.inkInverse} /></View> : null}
    {status === 'downloading' && !downloaded ? (
      <Svg width={44} height={44} viewBox="0 0 44 44" style={StyleSheet.absoluteFill} pointerEvents="none" accessible={false}>
        <Circle cx={22} cy={22} r={20} stroke={look.ui.glassEdgeStrong} strokeWidth={2} fill="none" />
        <Circle cx={22} cy={22} r={20} stroke={look.ui.accent} strokeWidth={2} fill="none"
          strokeDasharray={[2 * Math.PI * 20, 2 * Math.PI * 20]}
          strokeDashoffset={2 * Math.PI * 20 * (1 - (percent ?? 22) / 100)}
          strokeLinecap="round" transform="rotate(-90 22 22)" />
      </Svg>
    ) : null}
  </ActionButton>;
}

function ActionButton({ label, icon, active, testID, run, disabled, round, value, children }: {
  label: string;
  icon: string;
  active: boolean;
  testID: string;
  run(): void;
  disabled: boolean;
  round?: boolean;
  value?: string;
  children?: ReactNode;
}) {
  const look = useLook();
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [pressed, setPressed] = useState(false);
  const lit = hover || focus;
  const tooltip = useCallback((node: ComponentRef<typeof FocusPressable> | null) => {
    if (Platform.OS === 'web') (node as unknown as HTMLElement | null)?.setAttribute('title', label);
  }, [label]);
  return (
    <FocusPressable
      ref={tooltip}
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled, selected: active }}
      // Android keeps the last value when the prop goes undefined: clear it with an empty text.
      accessibilityValue={{ text: value ?? '' }}
      testID={testID}
      disabled={disabled} onPress={run}
      onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)}
      onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
      onPressIn={() => setPressed(true)} onPressOut={() => setPressed(false)}
      style={[
        look.box({
          width: '44px', height: '44px', 'align-items': 'center', 'justify-content': 'center',
          'border-radius': round ? '22px' : '$ui.radiusControl', 'background-color': lit || active ? '$ui.controlHover' : '$ui.control',
          border: focus ? '1px solid $ui.accent' : '1px solid $ui.glassEdge',
          'backdrop-filter': 'blur(16px)',
        }),
        Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as ViewStyle) : null,
        pressed ? { opacity: 0.7, transform: [{ scale: 0.985 }] } : null,
        // Android draws no box shadows and a 1px tan edge reads like an active fill: a TV shows focus
        // as a ring in ink and a lift, as the media pages' round buttons do.
        Platform.isTV ? { borderWidth: 3, borderColor: focus ? look.ui.ink : 'transparent', transform: [{ scale: focus ? 1.1 : 1 }] } : null,
        disabled ? { opacity: 0.5 } : null,
      ]}
    >
      {children}
      <Glyph symbol={icon} size={18} color={look.ui.ink} />
    </FocusPressable>
  );
}
