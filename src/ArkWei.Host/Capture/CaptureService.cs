// Modified for ArkWei-Desktop from LBEILC/StrongholdAssistant. SPDX-License-Identifier: Apache-2.0. See NOTICE.
using ArkWei.Core.Models;
using ArkWei.Host.Interop;
using ArkWei.Recognition.Imaging;

namespace ArkWei.Host.Capture;

internal sealed class CaptureService
{
    private string? loggedWgcFailure;
    private readonly object gate = new();
    private WgcStream? stream;
    private (int Width, int Height) streamSize;

    internal void Stop()
    {
        lock (gate)
        {
            stream?.Stop();
            stream = null;
        }
    }

    private RgbaImage? ReadStream(nint window, CancellationToken token)
    {
        var request = new TaskCompletionSource<RgbaImage?>(TaskCreationOptions.RunContinuationsAsynchronously);
        lock (gate)
        {
            token.ThrowIfCancellationRequested();
            if (Win32Interop.ClientBounds(window) is not { } bounds) return null;
            var size = (bounds.Width, bounds.Height);
            if (stream == null || stream.Window != window || streamSize != size || !stream.Enqueue(request))
            {
                stream?.Stop();
                streamSize = size;
                stream = new WgcStream(window, token, request);
            }
        }
        return request.Task.GetAwaiter().GetResult();
    }

    internal (RgbaImage? Frame, CaptureStatus Status) Capture(nint window, AppSettings settings, bool autoDetected, CancellationToken token)
    {
        // A move between monitors may change both client origin and DPI.
        // Never publish a frame assembled from two different client rectangles.
        for (int attempt = 0; attempt < 2; attempt++)
        {
            token.ThrowIfCancellationRequested();
            if (Win32Interop.ClientBounds(window) is not { } before) break;
            var result = CaptureOnce(window, settings, autoDetected, token);
            if (Win32Interop.ClientBounds(window) == before &&
                (result.Frame == null || (result.Frame.Width == before.Width && result.Frame.Height == before.Height)))
                return result;
            result.Frame?.Dispose();
            if (attempt == 0) token.WaitHandle.WaitOne(60);
        }
        return (null, Describe(window, settings, autoDetected) with { Message = "窗口正在移动或调整大小，已保留上一帧。" });
    }

    private (RgbaImage? Frame, CaptureStatus Status) CaptureOnce(nint window, AppSettings settings, bool autoDetected, CancellationToken token)
    {
        var status = Describe(window, settings, autoDetected);
        if (!status.Connected) return (null, status);

        RgbaImage? frame = null;
        token.ThrowIfCancellationRequested();
        try
        {
            frame = settings.RecognitionMode is "normal" or "fast"
                ? ReadStream(window, token) : WgcScreenCapture.Capture(window, token);
        }
        catch (Exception ex) when (ex is not (OperationCanceledException or OutOfMemoryException))
        {
            string failure = $"{ex.GetType().Name} (0x{ex.HResult:X8})";
            if (loggedWgcFailure != failure) Program.Log($"WGC: {failure}");
            loggedWgcFailure = failure;
        }

        if (frame is not null)
        {
            loggedWgcFailure = null;
            return (frame, status with { Mode = "wgc", LastCapturedAt = DateTimeOffset.UtcNow });
        }

        token.ThrowIfCancellationRequested();
        return (null, status with { Connected = GameWindowLocator.CanCapture(window), Message = "WGC 暂未读到画面，请保持游戏窗口可见。" });
    }

    internal static CaptureStatus Describe(nint window, AppSettings settings, bool autoDetected = true)
    {
        bool connected = GameWindowLocator.CanCapture(window);
        return new CaptureStatus
        {
            Connected = connected,
            Mode = "wgc",
            Hwnd = connected ? GameWindowLocator.FormatHandle(window) : null,
            WindowTitle = connected ? Win32Interop.GetTitle(window) : null,
            AutoDetected = autoDetected,
            Message = connected
                ? (autoDetected ? "已自动锁定明日方舟窗口" : "已手动锁定游戏窗口")
                : "未监测到明日方舟窗口，可等待游戏启动或手动选择"
        };
    }
}
