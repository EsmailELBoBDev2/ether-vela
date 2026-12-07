/** Fullscreen players and interactive apps keep control of the remote and Back. */
export function allowsTvRemoteSearch(pathname: string): boolean {
  const section = pathname.split('/')[1];
  return section !== 'watch' && section !== 'disc' && section !== 'multiview' && section !== 'play';
}
