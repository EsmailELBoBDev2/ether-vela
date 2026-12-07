function action(caption as string, kind as string, data = invalid as dynamic) as object
    return { label: caption, kind: kind, data: data }
end function

function shelf(caption as string, entries as object, cards as boolean) as object
    return { label: caption, entries: entries, cards: cards, column: 0, offset: 0 }
end function

sub showPage(title as string, summary as string, shelves as object, message = "" as string)
    m.page = { title: title, summary: summary, shelves: shelves, row: 0, offset: 0, status: message }
    renderPage()
end sub

sub setStatus(message as string)
    m.page.status = message
    if m.statusLabel <> invalid then m.statusLabel.text = message
end sub

sub rememberPage()
    if m.page <> invalid then m.stack.Push(m.page)
end sub

sub home(push as boolean)
    if push then rememberPage()
    showPage("Vela", "", [homeNav()], "Loading Home…")
    request("/bootstrap", invalid, "home")
end sub

function homeNav() as object
    return shelf("", [action("Libraries", "libraries"), action("Search", "search"), action("Settings", "settings"), action("Refresh", "home")], false)
end function

sub homeResult(result as object)
    if result.code = 401 or m.tokens = invalid
        clearSession()
        signIn("Your session has expired. Sign in again.")
        return
    end if
    if not success(result)
        setStatus("Home could not load. Select Refresh to try again.")
        return
    end if
    shelves = [homeNav()]
    for each row in itemsOrEmpty(result.data.rows)
        entries = titleActions(row.items, true)
        if entries.Count() > 0
            if row.nextCursor <> invalid then entries.Push(action("See more", "row", row))
            shelves.Push(shelf(row.name, entries, true))
        end if
    end for
    if result.data.nextCursor <> invalid
        nextPage = { title: "More on Home", path: "/rows?placement=home&limit=20&cursor=" + encode(result.data.nextCursor) }
        shelves.Push(shelf("", [action("More on Home", "page", nextPage)], false))
    end if
    showPage("Vela", "", shelves)
end sub

function titleActions(items as dynamic, wrapped as boolean) as object
    entries = []
    for each item in itemsOrEmpty(items)
        title = item
        if wrapped then title = item.title
        if title <> invalid and title.id <> invalid and title.name <> invalid
            if title.media = invalid or title.media.class = invalid or title.media.class = "video"
                entries.Push(action(title.name, "detail", title))
            end if
        end if
    end for
    return entries
end function

sub browseRequest(title as string, path as string, body as dynamic)
    rememberPage()
    m.listRequest = { title: title, path: path, body: body }
    showPage(title, "", [], "Loading…")
    request(path, body, "catalogue")
end sub

sub catalogueResult(result as object)
    info = m.listRequest
    if not success(result)
        showPage(info.title, "", [], "Could not load this page. Press Back to return.")
        return
    end if
    data = result.data
    entries = []
    shelves = []
    columns = 7
    if Left(info.path, 11) = "/libraries?"
        columns = 4
        for each library in itemsOrEmpty(data.items)
            if library.kind <> "live" and (library.media = invalid or library.media = "video")
                entries.Push(action(library.name, "library", library))
            end if
        end for
        cards = false
    else if Left(info.path, 6) = "/rows?"
        for each row in itemsOrEmpty(data.items)
            titles = titleActions(row.items, true)
            if titles.Count() > 0
                if row.nextCursor <> invalid then titles.Push(action("See more", "row", row))
                shelves.Push(shelf(row.name, titles, true))
            end if
        end for
        cards = false
    else
        entries = titleActions(data.items, Left(info.path, 7) <> "/search" and Instr(1, info.path, "/children") = 0)
        cards = true
    end if
    grid = []
    for each entry in entries
        grid.Push(entry)
        if grid.Count() = columns
            shelves.Push(shelf("", grid, cards))
            grid = []
        end if
    end for
    if grid.Count() > 0 then shelves.Push(shelf("", grid, cards))
    if data.nextCursor <> invalid and data.nextCursor <> ""
        path = info.path
        body = info.body
        if body <> invalid
            body = { query: body.query, mode: body.mode, generation: body.generation, limit: body.limit, cursor: data.nextCursor }
        else
            index = Instr(1, path, "&cursor=")
            if index > 0 then path = Left(path, index - 1)
            path = path + "&cursor=" + encode(data.nextCursor)
        end if
        shelves.Push(shelf("", [action("Next page", "page", { title: info.title, path: path, body: body })], false))
    end if
    message = ""
    if shelves.Count() = 0 then message = "No titles found."
    showPage(info.title, "", shelves, message)
end sub

sub openDetail(title as object)
    rememberPage()
    showPage(title.name, "", [], "Loading title…")
    request("/titles/" + encode(title.id), invalid, "detail")
end sub

sub detailResult(result as object)
    if not success(result) or result.data.title = invalid
        setStatus("Could not load this title. Press Back to return.")
        return
    end if
    detail = result.data
    title = detail.title
    shelves = []
    if (title.kind = "episode" or title.kind = "movie") and detail.canPlay <> false
        play = action("Play", "play", { detail: detail, position: 0 })
        position = resumePosition(title)
        if position > 0
            resume = action("Resume " + timeLabel(position), "play", { detail: detail, position: position })
            shelves.Push(shelf("", [resume, action("Start over", "play", play.data)], false))
        else
            shelves.Push(shelf("", [play], false))
        end if
    end if
    if detail.nextUp <> invalid and detail.nextUp.id <> title.id
        shelves.Push(shelf("", [action("Up Next  ·  " + detail.nextUp.name, "detail", detail.nextUp)], false))
    end if
    seasons = titleActions(detail.seasons, false)
    episodes = titleActions(detail.episodes, false)
    if title.kind = "season" and (episodes.Count() >= 50 or episodes.Count() = 0)
        episodes.Push(action("Browse all episodes", "children", title))
    end if
    if title.kind = "show" and seasons.Count() = 0 and episodes.Count() = 0
        seasons.Push(action("Browse seasons", "children", title))
    end if
    if seasons.Count() > 0 then shelves.Push(shelf("Seasons", seasons, true))
    if episodes.Count() > 0 then shelves.Push(shelf("Episodes", episodes, true))
    summary = title.summary
    if summary = invalid then summary = ""
    showPage(title.name, summary, shelves)
end sub

function label(parent as object, text as string, x as integer, y as integer, width as integer, size as integer, color as string) as object
    node = parent.createChild("Label")
    node.translation = [x, y]
    node.width = width
    node.text = text
    node.color = color
    node.font.size = size
    return node
end function

sub rect(parent as object, color as string, x as integer, y as integer, width as integer, height as integer)
    node = parent.createChild("Rectangle")
    node.setFields({ translation: [x, y], width: width, height: height, color: color })
end sub

sub emptyGroup(group as object)
    count = group.getChildCount()
    if count > 0 then group.removeChildrenIndex(count, 0)
end sub

function posterUrl(title as object) as string
    for each artwork in itemsOrEmpty(title.artwork)
        if artwork.kind = "poster" or artwork.kind = "still" or artwork.kind = "thumb"
            best = invalid
            for each size in itemsOrEmpty(artwork.sizes)
                if best = invalid or Abs(size.width - 300) < Abs(best.width - 300) then best = size
            end for
            if best <> invalid then return resourceUrl(m.origin, best.url)
        end if
    end for
    return ""
end function

sub renderPage()
    emptyGroup(m.browse)
    page = m.page
    heading = label(m.browse, page.title, 90, 60, 1740, 60, "0xf5f1e9ff")
    font = CreateObject("roSGNode", "Font")
    font.uri = "pkg:/fonts/InstrumentSerif-Regular.ttf"
    font.size = 66
    heading.font = font
    y = 160
    if page.summary <> ""
        summary = label(m.browse, page.summary, 94, y, 1650, 30, "0xb6b8bbff")
        summary.wrap = true
        summary.maxLines = 3
        y = y + 140
    end if
    for row = page.offset to page.shelves.Count() - 1
        line = page.shelves[row]
        height = 86
        if line.cards then height = 300
        if line.label <> "" then height = height + 46
        if y + height > 956 then exit for
        if line.label <> ""
            label(m.browse, line.label, 94, y, 1650, 34, "0xf5f1e9ff")
            y = y + 46
        end if
        drawShelf(m.browse, line, y, row = page.row)
        y = y + height
        if line.label <> "" then y = y - 46
    end for
    m.statusLabel = label(m.browse, page.status, 94, 988, 1730, 27, "0xdcb998ff")
end sub

sub drawShelf(parent as object, line as object, y as integer, active as boolean)
    width = 402
    count = 4
    height = 65
    if line.cards
        width = 225
        count = 7
        height = 278
    end if
    for column = line.offset to line.entries.Count() - 1
        if column >= line.offset + count then exit for
        entry = line.entries[column]
        x = 94 + (column - line.offset) * (width + 18)
        focused = active and column = line.column
        drawEntry(parent, entry, x, y, width, height, focused, line.cards)
    end for
end sub

sub drawEntry(parent as object, entry as object, x as integer, y as integer, width as integer, height as integer, focused as boolean, cards as boolean)
    background = "0x15191eff"
    ink = "0xf5f1e9ff"
    if focused
        background = "0xdcb998ff"
        ink = "0x111419ff"
    end if
    rect(parent, background, x, y, width, height)
    if cards and entry.kind = "detail"
        url = posterUrl(entry.data)
        if url <> ""
            poster = parent.createChild("Poster")
            poster.setFields({ translation: [x + 4, y + 4], width: width - 8, height: 211, loadDisplayMode: "scaleToZoom", uri: url })
        end if
        title = label(parent, entry.label, x + 12, y + 220, width - 24, 23, ink)
        title.wrap = true
        title.maxLines = 2
    else
        label(parent, entry.label, x + 16, y + 13, width - 32, 27, ink)
    end if
end sub

sub moveBrowse(key as string)
    page = m.page
    if page.shelves.Count() = 0 then return
    line = page.shelves[page.row]
    if key = "up" and page.row > 0
        page.row = page.row - 1
        if page.row < page.offset then page.offset = page.row
    else if key = "down" and page.row + 1 < page.shelves.Count()
        page.row = page.row + 1
        page.offset = page.row
    else if key = "left" and line.column > 0
        line.column = line.column - 1
    else if key = "right" and line.column + 1 < line.entries.Count()
        line.column = line.column + 1
    end if
    line = page.shelves[page.row]
    count = 4
    if line.cards then count = 7
    if line.column < line.offset then line.offset = line.column
    if line.column >= line.offset + count then line.offset = line.column - count + 1
    renderPage()
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if m.playing <> invalid then return playerKey(key)
    if m.task <> invalid then return true
    if key = "back"
        if m.grant <> invalid
            signIn("")
        else if m.stack.Count() > 0
            m.page = m.stack.Pop()
            renderPage()
        else
            return false
        end if
        return true
    end if
    if key = "up" or key = "down" or key = "left" or key = "right"
        moveBrowse(key)
        return true
    end if
    if key = "OK" and m.page.shelves.Count() > 0
        line = m.page.shelves[m.page.row]
        activate(line.entries[line.column])
        return true
    end if
    return false
end function

sub activate(entry as object)
    kind = entry.kind
    data = entry.data
    if kind = "origin"
        keyboard("Ether server address", m.origin, "origin")
    else if kind = "pair" or kind = "user"
        if m.origin = ""
            keyboard("Ether server address", "", "origin")
        else if kind = "pair"
            setStatus("Requesting a pairing code…")
            request("/auth/device", { device: m.device }, "grant", false)
        else
            keyboard("Username", "", "user")
        end if
    else if kind = "cancel"
        signIn("")
    else if kind = "home"
        home(false)
    else if kind = "libraries"
        browseRequest("Libraries", "/libraries?limit=48", invalid)
    else if kind = "library"
        browseRequest(data.name, "/libraries/" + encode(data.id) + "/items?limit=49", invalid)
    else if kind = "row"
        browseRequest(data.name, "/rows/" + encode(data.id) + "?limit=49&cursor=" + encode(data.nextCursor), invalid)
    else if kind = "children"
        browseRequest(data.name, "/titles/" + encode(data.id) + "/children?limit=49", invalid)
    else if kind = "page"
        browseRequest(data.title, data.path, data.body)
    else if kind = "search"
        keyboard("Search Vela", "", "search")
    else if kind = "detail"
        openDetail(data)
    else if kind = "play"
        startPlayer(data.detail, data.position)
    else if kind = "settings"
        rememberPage()
        settings()
    else if kind = "mute"
        m.muted = not m.muted
        value = "false"
        if m.muted then value = "true"
        m.registry.Write("muted", value)
        m.registry.Flush()
        settings()
    else if kind = "signout"
        request("/auth/revoke", { refreshToken: m.tokens.refreshToken }, "signout")
    end if
end sub

sub settings()
    mute = "Mute playback"
    if m.muted then mute = "Unmute playback"
    showPage("Settings", "", [shelf("", [action(mute, "mute"), action("Sign out", "signout")], false)])
end sub
