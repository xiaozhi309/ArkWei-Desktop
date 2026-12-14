// Modified for ArkWei-Desktop from LBEILC/StrongholdAssistant. SPDX-License-Identifier: Apache-2.0. See NOTICE.
using System.Windows;
using System.Windows.Threading;
using ArkWei.Host.Interop;

namespace ArkWei.Host.Windowing;

internal sealed class WindowDockController : IDisposable
{
    private const uint NoZOrderOrActivate = 0x0004 | 0x0010;
    private readonly Window window;
    private readonly nint hwnd;
    private readonly Func<nint> resolveGame;
    private readonly DispatcherTimer timer;
    private string currentMode = "sidebar";
    private bool boardZoomed;
    private bool userSizing;
    private Win32Interop.Rect? freeBounds;
    internal bool Free { get; set; }

    internal void RememberPosition()
    {
        if (Free && currentMode == "sidebar" && !boardZoomed && window.WindowState == WindowState.Normal
            && Win32Interop.GetWindowRect(hwnd, out var rect)) freeBounds = rect;
    }

    private int sidebarWidthDips = WorkbenchGeometry.DefaultSidebarWidth;

    internal bool IsBoardZoomed => boardZoomed;

    internal WindowDockController(Window window, nint hwnd, Func<nint> resolveGame, int sidebarWidthDips = WorkbenchGeometry.DefaultSidebarWidth)
    {
        this.window = window;
        this.hwnd = hwnd;
        this.resolveGame = resolveGame;
        this.sidebarWidthDips = WorkbenchGeometry.ClampSidebarWidth(sidebarWidthDips);
        timer = new DispatcherTimer(DispatcherPriority.Background, window.Dispatcher)
        {
            Interval = TimeSpan.FromMilliseconds(250)
        };
        timer.Tick += OnTick;
    }

    internal void SetSidebarWidth(int widthDips)
    {
        sidebarWidthDips = WorkbenchGeometry.ClampSidebarWidth(widthDips);
    }

    internal void SetUserSizing(bool sizing)
    {
        userSizing = sizing;
    }

    internal void SetMode(string mode)
    {
        if (timer.IsEnabled) RememberPosition();
        currentMode = mode == "workbench" ? "workbench" : "sidebar";
        boardZoomed = false;
        timer.Stop();
        window.WindowState = WindowState.Normal;
        bool sidebar = currentMode == "sidebar";
        window.ResizeMode = ResizeMode.CanResize;
        Move(sidebar ? DockTarget.Sidebar : DockTarget.Workbench);
        if (sidebar) timer.Start();
    }

    internal void SetBoardZoom(bool open)
    {
        if (currentMode != "sidebar")
        {
            boardZoomed = false;
            return;
        }
        if (boardZoomed == open) return;
        RememberPosition();
        boardZoomed = open;
        if (open)
        {
            timer.Stop();
            window.WindowState = WindowState.Normal;
            window.ResizeMode = ResizeMode.CanResize;
            Move(DockTarget.BoardZoom);
        }
        else
        {
            window.WindowState = WindowState.Normal;
            window.ResizeMode = ResizeMode.CanResize;
            Move(DockTarget.Sidebar);
            timer.Start();
        }
    }

    internal void Refresh()
    {
        if (currentMode == "sidebar" && !boardZoomed && !userSizing && !Free)
            Move(DockTarget.Sidebar);
    }

    private void OnTick(object? sender, EventArgs args) => Refresh();

    private enum DockTarget { Sidebar, Workbench, BoardZoom }

    private void Move(DockTarget target)
    {
        if (window.WindowState != WindowState.Normal) return;
        nint game = resolveGame();
        nint reference = game != 0 ? game : target == DockTarget.Sidebar ? 0 : hwnd;
        if (Win32Interop.WorkArea(reference) is not { } work || work.Bounds.Width <= 0 || work.Bounds.Height <= 0)
            return;
        if (target == DockTarget.Sidebar && Free && freeBounds is { } saved)
        {
            Win32Interop.SetWindowPos(hwnd, 0, saved.Left, saved.Top, saved.Width, saved.Height, NoZOrderOrActivate);
            return;
        }
        var bounds = target switch
        {
            DockTarget.Sidebar => WorkbenchGeometry.Sidebar(work.Bounds, work.Scale, game == 0 ? null : Win32Interop.FrameBounds(game), sidebarWidthDips),
            DockTarget.BoardZoom => WorkbenchGeometry.BoardZoom(work.Bounds, work.Scale),
            _ => WorkbenchGeometry.Workbench(work.Bounds, work.Scale),
        };
        if (!Win32Interop.GetWindowRect(hwnd, out var current) || current != bounds)
            Win32Interop.SetWindowPos(hwnd, 0, bounds.Left, bounds.Top, bounds.Width, bounds.Height, NoZOrderOrActivate);
    }

    public void Dispose()
    {
        timer.Stop();
        timer.Tick -= OnTick;
    }
}
