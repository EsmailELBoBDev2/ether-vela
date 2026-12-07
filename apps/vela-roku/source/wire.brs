function newKey() as string
    return CreateObject("roDeviceInfo").GetRandomUUID()
end function

function encode(value as string) as string
    bytes = CreateObject("roByteArray")
    bytes.FromAsciiString(value)
    hex = "0123456789ABCDEF"
    output = ""
    for each byte in bytes
        char = Chr(byte)
        if (byte >= 65 and byte <= 90) or (byte >= 97 and byte <= 122) or (byte >= 48 and byte <= 57) or char = "-" or char = "_" or char = "." or char = "~"
            output = output + char
        else
            output = output + "%" + Mid(hex, Int(byte / 16) + 1, 1) + Mid(hex, (byte Mod 16) + 1, 1)
        end if
    end for
    return output
end function

function numberOr(value as dynamic, fallback as double) as dynamic
    if value = invalid then return fallback
    return value
end function

function itemsOrEmpty(value as dynamic) as object
    if Type(value) <> "roArray" then return []
    return value
end function

function serverOrigin(input as string) as string
    origin = input.Trim()
    while Right(origin, 1) = "/"
        origin = Left(origin, Len(origin) - 1)
    end while
    pattern = CreateObject("roRegex", "^https?://([a-z0-9][a-z0-9.-]*|\[[0-9a-f:]+\])(:[0-9]{1,5})?$", "i")
    if not pattern.IsMatch(origin) then return ""
    return origin
end function

function resourceUrl(origin as string, url as dynamic) as string
    if url = invalid or url = "" then return ""
    if Left(url, 1) = "/" and Left(url, 2) <> "//" then return origin + url
    if Left(url, Len(origin) + 1) = origin + "/" then return url
    return ""
end function

function resumePosition(title as object) as dynamic
    if title.watch = invalid or title.watch.played = true then return 0
    return numberOr(title.watch.positionSeconds, 0)
end function

function selectedHls(plan as object) as dynamic
    for each path in itemsOrEmpty(plan.paths)
        if path.id = plan.selectedPathId and path.transport = "hls" and path.url <> invalid and path.readiness <> "unavailable"
            return path
        end if
    end for
    return invalid
end function

function markerAt(markers as dynamic, position as double) as dynamic
    for each marker in itemsOrEmpty(markers)
        if (marker.kind = "intro" or marker.kind = "credits") and marker.startSeconds <> invalid and marker.endSeconds <> invalid
            if position >= marker.startSeconds and position < marker.endSeconds then return marker
        end if
    end for
    return invalid
end function

function timeLabel(seconds as double) as string
    total = Int(seconds)
    minutes = Int(total / 60)
    remainder = total Mod 60
    return minutes.ToStr() + ":" + Right("0" + remainder.ToStr(), 2)
end function
