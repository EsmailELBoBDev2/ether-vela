// A designed collection uses the Recommended shelf renderer. The collection route also draws the grid.
import { useLocalSearchParams } from 'expo-router';
import { useVelaState } from '@vela/core/react';
import type { SkinHost } from '@vela/skin';
import { useCollectionPage } from '../../src/browse/collection-page';
import { collectionHost } from '../../src/browse/page-host';
import { useVela } from '../../src/vela';
import { DocumentScreen } from '../../src/screen';
import { PlaylistManager } from '../../src/playlists/playlist-manager';
import { View } from 'react-native';

export default function Collection() {
  const { id = '', playlist, grid, row } = useLocalSearchParams<{ id: string; playlist?: string; grid?: string; row?: string }>();
  const { playlistsAvailable, favoritesAllowed } = useVelaState(state => state.ownerFeatures);
  const blocked = playlist === '1' && !playlistsAvailable;
  const collection = useCollectionPage(blocked ? '' : id, playlist === '1', grid === '1' ? undefined : row);
  const { doc } = useVela();
  if (blocked || playlist === '1' && !favoritesAllowed && collection.page.model?.name === 'Favorites') return null;
  const page = (host: SkinHost) => collectionHost(host, collection);
  return <View style={{ flex: 1 }}><DocumentScreen route="collection" entry={id} page={page} node={collection.page.rowsPage ? doc?.collectionRows : undefined} />
    {playlist === '1' ? <PlaylistManager playlistId={id} /> : null}</View>;
}
