// A second server with IDs absent from the Ether catalogue, for server handoff tests.
const user = { Id: 'jellyfin-viewer', Name: 'Jellyfin Viewer' };
const library = { Id: 'jellyfin-movies', Name: 'Jellyfin Movies', Type: 'CollectionFolder', CollectionType: 'movies' };
const movie = { Id: 'jellyfin-film', Name: 'Jellyfin Fixture Film', Type: 'Movie' };

export async function mockJellyfin(request: Request, url: URL): Promise<Response> {
  const path = url.pathname.slice('/jellyfin/'.length);
  if (path === 'System/Info/Public') return Response.json({
    Id: 'mock-jellyfin', ServerName: 'Mock Jellyfin', ProductName: 'Jellyfin Server', Version: '12.4.0',
  });
  if (request.method === 'POST' && path === 'Users/AuthenticateByName') {
    const { Username, Pw } = await request.json();
    return Username === 'demo' && Pw === 'vela'
      ? Response.json({ AccessToken: 'mock-jellyfin-grant', User: user })
      : new Response(null, { status: 401 });
  }
  if (path === 'QuickConnect/Enabled') return Response.json(false);
  if (path === 'Users/Me') return Response.json(user);
  if (path === 'Sessions/Capabilities/Full' || path === 'Sessions/Logout') return new Response(null, { status: 204 });
  if (path === 'Movies/Recommendations') return Response.json([{ CategoryId: 'fixture', Items: [movie] }]);
  if (path === 'DisplayPreferences/usersettings') return Response.json({ CustomPrefs: {} });
  if (path === 'LiveTv/Info' || path === 'Items/Filters' || path === 'Items/Filters2') return Response.json({});
  const prefix = `Users/${user.Id}`;
  if (path === `${prefix}/Views`) return Response.json({ Items: [library], TotalRecordCount: 1 });
  if (path === `${prefix}/Items/${library.Id}`) return Response.json(library);
  if (path === `${prefix}/Items` || path === `${prefix}/Items/Resume` || path === 'Shows/NextUp') {
    const Items = url.searchParams.get('ParentId') === library.Id ? [movie] : [];
    return Response.json({ Items, TotalRecordCount: Items.length });
  }
  return new Response(null, { status: 404 });
}
