using System.Collections.Concurrent;
using ArkWei.Recognition.Imaging;
using Request = System.Threading.Tasks.TaskCompletionSource<ArkWei.Recognition.Imaging.RgbaImage?>;

namespace ArkWei.Host.Capture;

// Keep WinRT creation, capture and teardown on one MTA worker. No CPU-side
// readback between requests. A closed window or idle stream releases the pool.
internal sealed class WgcStream
{
    private readonly BlockingCollection<Request> requests = new();
    internal nint Window { get; }

    internal WgcStream(nint window, CancellationToken token, Request first)
    {
        Window = window;
        requests.Add(first);
        Task.Factory.StartNew(() => Run(token), CancellationToken.None,
            TaskCreationOptions.LongRunning, TaskScheduler.Default);
    }

    internal bool Enqueue(Request request)
    {
        try { return requests.TryAdd(request); }
        catch (InvalidOperationException) { return false; }
    }

    internal void Stop() => requests.CompleteAdding();

    private void Run(CancellationToken token)
    {
        Request? current = null;
        try
        {
            current = requests.Take();
            WgcScreenCapture.Capture(Window, token, image =>
            {
                current!.SetResult(image);
                current = null;
                return requests.TryTake(out current, 6000, token);
            });
        }
        catch (Exception ex)
        {
            current?.TrySetException(ex);
        }
        finally
        {
            Stop();
            current?.TrySetResult(null);
            while (requests.TryTake(out var pending)) pending.TrySetResult(null);
        }
    }
}
