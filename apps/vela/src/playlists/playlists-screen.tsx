import { TextField } from '@vela/skin/src/widgets/common/text-field';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Platform, StyleSheet, Text, View } from 'react-native';
import { router } from '../router';
import { useVelaState } from '@vela/core/react';
import { FocusPressable as Pressable } from '@vela/skin/src/focus';
import { useFocusClaim } from '@vela/skin/src/widgets/common/focus-claim';
import { useVela } from '../vela';
import { openCollection } from '../browse/open';
import { useReducedMotion } from 'react-native-reanimated';
import { Arrive } from '@vela/skin/src/presence';
import { tvInterfaceMultiplier } from '@vela/skin/src/tv-pixel-scale';
import { playlistsLayout } from './layout';

export function PlaylistsScreen() {
  const { store, viewport } = useVela();
  const scale = tvInterfaceMultiplier(viewport.tvInterfaceSize);
  const styles = useMemo(() => playlistStyles(scale), [scale]);
  const list = useVelaState(state => state.playlists.list);
  const available = useVelaState(state => state.ownerFeatures.playlistsAvailable);
  const favoritesAllowed = useVelaState(state => state.ownerFeatures.favoritesAllowed);
  const notice = useVelaState(state => state.playlists.notice);
  const still = useReducedMotion();
  const [name, setName] = useState('');
  const [focused, setFocused] = useState('');
  const focus = (id: string) => ({
    onFocus: () => setFocused(id),
    onBlur: () => setFocused(current => current === id ? '' : current),
  });
  const ring = (id: string) => Platform.OS !== 'web' && focused === id && styles.focused;
  // The Stack pads the screen by the side safe-area insets; lay out in the width between them.
  const { stacked, columns, gutter, card } = playlistsLayout(viewport.width, viewport.tvInterfaceSize !== undefined);
  const backPreferred = useFocusClaim(true);
  useEffect(() => { if (available) void store.playlists.load(); }, [available, store]);
  if (!available) return <View style={styles.page}><Text style={styles.title}>Playlists aren’t available on this server.</Text><Pressable onPress={() => router.back()} style={styles.button}><Text style={styles.buttonText}>Back</Text></Pressable></View>;
  const heading = <><Pressable accessibilityRole="button" accessibilityLabel="Back" hasTVPreferredFocus={backPreferred}
    {...focus('back')} onPress={() => router.back()} style={[styles.round, ring('back')]}><Text style={styles.roundText}>‹</Text></Pressable>
    <View style={{ flex: 1 }}><Text style={styles.eyebrow}>YOUR LIBRARY</Text><Text style={styles.title}>Playlists</Text></View></>;
  const create = <><TextField accessibilityLabel="New playlist name" value={name} onChangeText={setName} placeholder="New playlist" placeholderTextColor="#878d98" style={[styles.input, stacked && styles.field]}
      onSubmitEditing={() => { const value = name; setName(''); void store.playlists.create(value); }} />
    <Pressable accessibilityRole="button" disabled={!name.trim()} {...focus('new')}
      onPress={() => { const value = name; setName(''); void store.playlists.create(value); }}
      style={[styles.button, name.trim() ? ring('new') : { opacity: .45 }]}><Text style={styles.buttonText}>New</Text></Pressable></>;
  return <View style={[styles.page, { paddingHorizontal: gutter * scale }]}>
    {/* One tree at every width, only its styles change: a rotation keeps the name field mounted, with its text and focus. */}
    <View style={stacked ? styles.stack : styles.top}><View style={[styles.row, !stacked && { flex: 1 }]}>{heading}</View><View style={styles.row}>{create}</View></View>
    {notice ? <Arrive key={notice} still={still}><Text accessibilityRole="alert" style={styles.error}>{notice}</Text></Arrive> : null}
    {list.load === 'loading' && !list.value ? <ActivityIndicator color="#d5a676" size="large" /> : null}
    {list.load === 'failed' && !list.value ? <Pressable onPress={() => void store.playlists.load()} style={styles.button}><Text style={styles.buttonText}>Try again</Text></Pressable> : null}
    <FlatList key={columns} data={(list.value ?? []).filter(item => item.name !== 'Favorites' || favoritesAllowed)} keyExtractor={item => item.id} numColumns={columns} contentContainerStyle={styles.grid} columnWrapperStyle={styles.columns}
      ListEmptyComponent={list.load === 'ready' ? <Text style={styles.empty}>Create a playlist to collect films and episodes.</Text> : undefined}
      renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityLabel={`Open ${item.name}`}
        {...focus(`playlist:${item.id}`)} onPress={() => openCollection(item.id, 'playlist')}
        style={[styles.card, card !== null && { minWidth: 0, maxWidth: card }, ring(`playlist:${item.id}`)]}>
        <View style={styles.caption}>
          <Text numberOfLines={1} style={styles.cardName}>{item.name}</Text>
          <Text style={styles.count}>{item.itemCount} {item.itemCount === 1 ? 'item' : 'items'}</Text>
        </View>
        <View style={styles.art}>{item.poster ? <Image source={{ uri: item.poster }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : <Text style={styles.placeholder}>♫</Text>}
          {item.smart ? <Text style={styles.badge}>SMART</Text> : null}</View>
      </Pressable>} />
  </View>;
}

const playlistStyles = (scale: number) => StyleSheet.create({ page: { flex: 1, backgroundColor: '#0d0f13', paddingHorizontal: 30 * scale, paddingTop: 30 * scale }, top: { flexDirection: 'row', alignItems: 'center', gap: 12 * scale, marginBottom: 24 * scale }, stack: { gap: 16 * scale, marginBottom: 24 * scale }, row: { flexDirection: 'row', alignItems: 'center', gap: 12 * scale }, field: { flex: 1, width: 'auto' }, eyebrow: { color: '#b9865f', fontSize: 10 * scale, fontWeight: '800', letterSpacing: 2 * scale }, title: { color: '#f5f0e8', fontSize: 34 * scale, fontWeight: '700' },
  round: { width: 46 * scale, height: 46 * scale, borderRadius: 23 * scale, backgroundColor: '#242830', alignItems: 'center', justifyContent: 'center' }, roundText: { color: '#fff', fontSize: 36 * scale, lineHeight: 38 * scale }, input: { width: 210 * scale, height: 46 * scale, borderWidth: scale, borderColor: '#3d424d', borderRadius: 13 * scale, color: '#fff', paddingHorizontal: 14 * scale }, button: { alignSelf: 'center', minHeight: 44 * scale, backgroundColor: '#915b3b', borderRadius: 12 * scale, justifyContent: 'center', paddingHorizontal: 18 * scale }, buttonText: { color: '#fff', fontWeight: '700' },
  focused: { outlineColor: '#f5f0e8', outlineWidth: 2 * scale, outlineOffset: 3 * scale, outlineStyle: 'solid' },
  grid: { paddingBottom: 40 * scale }, columns: { gap: 20 * scale }, card: { flex: 1, maxWidth: 280 * scale, minWidth: 160 * scale, marginBottom: 26 * scale }, art: { aspectRatio: 2 / 3, borderRadius: 16 * scale, overflow: 'hidden', backgroundColor: '#252a33', alignItems: 'center', justifyContent: 'center' }, placeholder: { color: '#c6956d', fontSize: 45 * scale }, badge: { position: 'absolute', right: 9 * scale, top: 9 * scale, color: '#fff', fontWeight: '800', fontSize: 9 * scale, letterSpacing: scale, backgroundColor: 'rgba(20,22,28,.85)', paddingHorizontal: 8 * scale, paddingVertical: 5 * scale, borderRadius: 8 * scale }, caption: { marginBottom: 10 * scale }, cardName: { color: '#fff', fontSize: 17 * scale, fontWeight: '700' }, count: { fontSize: scale === 1 ? undefined : 14 * scale, color: '#aeb3bd', marginTop: 3 * scale }, empty: { color: '#aeb3bd', fontSize: 17 * scale, marginTop: 50 * scale }, error: { color: '#ffd0c9', backgroundColor: '#512a2a', padding: 10 * scale, borderRadius: 10 * scale, marginBottom: 16 * scale } });
