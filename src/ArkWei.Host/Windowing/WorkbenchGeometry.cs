// Modified for ArkWei-Desktop from LBEILC/StrongholdAssistant. SPDX-License-Identifier: Apache-2.0. See NOTICE.
using Rect = ArkWei.Host.Interop.Win32Interop.Rect;

namespace ArkWei.Host.Windowing;

internal static class WorkbenchGeometry
{
    internal const int DefaultSidebarWidth = 352;
    internal const int MinSidebarWidth = 300;
    internal const int MaxSidebarWidth = 720;

    internal static int ClampSidebarWidth(int dips) =>
        Math.Clamp(dips <= 0 ? DefaultSidebarWidth : dips, MinSidebarWidth, MaxSidebarWidth);

    internal static Rect Sidebar(Rect work, double scale, Rect? game, int widthDips = DefaultSidebarWidth)
    {
        int width = Math.Min(work.Width, Pixels(ClampSidebarWidth(widthDips), scale));
        int height = Math.Clamp(game?.Height ?? work.Height, Math.Min(work.Height, Pixels(480, scale)), work.Height);
        int left = work.Right - width;
        if (game is { } g)
        {
            if (work.Right - g.Right >= width) left = g.Right;
            else if (g.Left - work.Left >= width) left = g.Left - width;
            else left = g.Right - width;
            left = Math.Clamp(left, work.Left, work.Right - width);
        }
        int top = Math.Clamp(game?.Top ?? work.Top, work.Top, work.Bottom - height);
        return new(left, top, left + width, top + height);
    }

    internal static Rect Workbench(Rect work, double scale)
    {
        int margin = Pixels(64, scale);
        int width = Math.Min(Pixels(1360, scale), Math.Max(1, work.Width - margin));
        int height = Math.Min(Pixels(860, scale), Math.Max(1, work.Height - margin));
        int left = work.Left + (work.Width - width) / 2;
        int top = work.Top + (work.Height - height) / 2;
        return new(left, top, left + width, top + height);
    }

    internal static Rect BoardZoom(Rect work, double scale)
    {
        int margin = Pixels(48, scale);
        int width = Math.Min(Pixels(960, scale), Math.Max(1, work.Width - margin));
        int height = Math.Min(Pixels(700, scale), Math.Max(1, work.Height - margin));
        int left = work.Left + (work.Width - width) / 2;
        int top = work.Top + (work.Height - height) / 2;
        return new(left, top, left + width, top + height);
    }

    private static int Pixels(int dips, double scale) => (int)Math.Round(dips * scale);
}
