namespace Vela.Windows;

/// <summary>Proxy progress and mpv events arrive on different threads. The window can check the
/// deadline even while a call into libmpv is blocked on the decoder.</summary>
internal sealed class FirstFrameWatchdog(Func<long>? clock = null)
{
    internal const string Reason = "hardware-first-frame-timeout";
    internal const long TimeoutMs = 6_000;
    internal const int ReadyBytes = 128 * 1024;
    readonly Func<long> now = clock ?? (() => Environment.TickCount64);
    long readyAt = -1;
    int bytes, resolved;
    internal bool Pending => Volatile.Read(ref resolved) == 0;

    internal void MediaWritten(int count)
    {
        if (Interlocked.Read(ref readyAt) >= 0 || !Pending) return;
        if (Interlocked.Add(ref bytes, count) >= ReadyBytes)
            Interlocked.CompareExchange(ref readyAt, now(), -1);
    }

    internal void Finished() => Interlocked.Exchange(ref resolved, 1);

    internal bool TryFallback()
    {
        long ready = Interlocked.Read(ref readyAt);
        return ready >= 0 && now() - ready >= TimeoutMs && Interlocked.CompareExchange(ref resolved, 1, 0) == 0;
    }
}
