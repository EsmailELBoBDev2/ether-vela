using System.Collections.Concurrent;

namespace Vela.Windows;

/// <summary>Keep synchronous libmpv calls on one worker and out of the window message pump.</summary>
internal sealed class PlaybackLane : IDisposable
{
    readonly BlockingCollection<Action> commands = new(128);
    readonly Func<long> clock;
    long started = -1;
    int tickPending;
    volatile bool stopped;
    volatile bool faulted;
    bool saturated;

    internal PlaybackLane(Action close, Func<long>? clock = null)
    {
        this.clock = clock ?? (() => Environment.TickCount64);
        new Thread(() =>
        {
            try
            {
                foreach (var command in commands.GetConsumingEnumerable())
                {
                    if (stopped) break;
                    Interlocked.Exchange(ref started, this.clock());
                    try { command(); }
                    catch { faulted = true; break; }
                    finally { Interlocked.Exchange(ref started, -1); }
                }
            }
            finally
            {
                try { close(); }
                catch { faulted = true; }
            }
        }) { IsBackground = true, Name = "Vela playback" }.Start();
    }

    internal void Post(Action command)
    {
        if (!stopped && !faulted && !commands.TryAdd(command)) saturated = true;
    }

    internal void Tick(Action poll)
    {
        if (Interlocked.Exchange(ref tickPending, 1) != 0) return;
        Post(() =>
        {
            try { poll(); }
            finally { Interlocked.Exchange(ref tickPending, 0); }
        });
    }

    internal bool Unresponsive(TimeSpan timeout)
    {
        long since = Interlocked.Read(ref started);
        return faulted || saturated || since >= 0 && clock() - since >= timeout.TotalMilliseconds;
    }

    public void Dispose()
    {
        if (stopped) return;
        stopped = true;
        commands.CompleteAdding();
        // Drop closures for abandoned commands even if a native call never completes.
        while (commands.TryTake(out _)) { }
    }
}
