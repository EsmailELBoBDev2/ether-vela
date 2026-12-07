/** Search must leave fullscreen playback and its Back handling in charge. */
export function allowsTvRemoteSearch(pathname: string): boolean {
  const section = pathname.split('/')[1];
  return section !== 'watch' && section !== 'disc' && section !== 'multiview';
}
