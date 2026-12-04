using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace Vela.Windows;

internal static class MediaScope
{
    internal static bool Contains(Uri origin, string prefix, Uri target)
    {
        if (!target.IsAbsoluteUri || target.Scheme is not ("http" or "https") ||
            target.UserInfo.Length != 0 || target.Scheme != origin.Scheme ||
            target.IdnHost != origin.IdnHost || target.Port != origin.Port) return false;

        string path = Uri.UnescapeDataString(target.AbsolutePath);
        string root = Uri.UnescapeDataString(prefix).TrimEnd('/');
        return !Regex.IsMatch(path, @"[\\\x00-\x1f\x7f]|%(?:00|2e|2f|5c)", RegexOptions.IgnoreCase)
            && !path.Split('/').Any(part => part is "." or "..")
            && (path.Equals(root, StringComparison.Ordinal) || path.StartsWith(root + "/", StringComparison.Ordinal));
    }
}

/// <summary>Stable loopback routes for frequently reloaded playlists, bounded by last use.</summary>
internal sealed class MediaRoutes<T>(int capacity) where T : class
{
    private readonly LinkedList<(string Id, T Resource)> recent = new();
    private readonly Dictionary<string, LinkedListNode<(string Id, T Resource)>> byId = new();
    private readonly Dictionary<T, LinkedListNode<(string Id, T Resource)>> byResource = new();
    private bool closed;

    internal string Register(T resource)
    {
        lock (recent)
        {
            if (closed) throw new ObjectDisposedException(nameof(MediaRoutes<T>));
            if (byResource.TryGetValue(resource, out var existing))
            {
                Touch(existing);
                return existing.Value.Id;
            }
            string id = Convert.ToHexString(RandomNumberGenerator.GetBytes(16));
            var node = recent.AddLast((id, resource));
            byId.Add(id, node);
            byResource.Add(resource, node);
            if (byId.Count > capacity)
            {
                var oldest = recent.First!.Value;
                recent.RemoveFirst();
                byId.Remove(oldest.Id);
                byResource.Remove(oldest.Resource);
            }
            return id;
        }
    }

    internal T? Find(string id)
    {
        lock (recent)
        {
            if (!byId.TryGetValue(id, out var node)) return null;
            Touch(node);
            return node.Value.Resource;
        }
    }

    private void Touch(LinkedListNode<(string Id, T Resource)> node)
    {
        recent.Remove(node);
        recent.AddLast(node);
    }

    internal void Close()
    {
        lock (recent)
        {
            closed = true;
            byId.Clear();
            byResource.Clear();
            recent.Clear();
        }
    }
}
