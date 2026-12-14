using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Shell;
using System.Windows.Threading;
using ArkWei.Core;
using ArkWei.Core.Models;
using ArkWei.Core.Storage;
using ArkWei.Host.Bridge;
using ArkWei.Host.Capture;
using ArkWei.Host.Hotkeys;
using ArkWei.Host.Interop;
using ArkWei.Host.Windowing;
using ArkWei.Recognition.Imaging;
using ArkWei.Recognition.Pipeline;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace ArkWei.Host;

internal sealed class MainWindow : Window, IDisposable
{
    private const string LocalHost = "app.arkwei.local";
    private const string EntryUrl = "https://" + LocalHost + "/index.html";

    private readonly WorkspaceStore store;
    private readonly WebView2 web = new();
    private readonly GameWindowLocator locator = new();
    private readonly CaptureService capture = new();
    private readonly DispatcherTimer windowMonitor;
    private readonly DispatcherTimer updateExit;
    private readonly CancellationTokenSource lifetime = new();
    private readonly CancellationToken lifetimeToken;
    private readonly HostBridge bridge;
    private WindowDockController? dock;
    private GlobalHotkeyManager? hotkeys;
    private HwndSource? hwndSource;
    private Task<(LiveBoardState LiveState, CaptureStatus CaptureStatus)>? recognitionTask;
    private Task? recognitionWorker;
    private bool showingScreenshot;
    private CoreWebView2? webCore;
    private nint gameWindow;
    private int captureRevision;
    private bool disposed;
    private bool pageRequestedState;

    internal AppSettings Settings { get; private set; }
    internal RecognitionPipeline Pipeline { get; }
    internal CaptureStatus CaptureStatus { get; private set; }
    internal bool IsMaximizedState => WindowState == WindowState.Maximized;

    internal MainWindow(WorkspaceStore store, Action<bool> setInstallerGuard)
    {
        this.store = store;
        lifetimeToken = lifetime.Token;
        Settings = Normalize(store.LoadSettings());
        locator.PreferredWindowTitlePattern = Settings.PreferredWindowTitlePattern;
        string dataDir = ResolveDirectory("data", Path.Combine("assets", "runtime"), "garrison_board_refs.json");
        Pipeline = new RecognitionPipeline(dataDir, store);
        if (!Pipeline.IsReady) Program.Log(Pipeline.LoadedAssetsSummary);
        gameWindow = locator.Resolve();
        CaptureStatus = CaptureService.Describe(gameWindow, Settings, locator.IsAutoMode);
        bridge = new HostBridge(this, store, setInstallerGuard, lifetimeToken);

        windowMonitor = new DispatcherTimer(DispatcherPriority.Background, Dispatcher)
        {
            Interval = TimeSpan.FromMilliseconds(1000)
        };
        windowMonitor.Tick += OnWindowMonitorTick;
        updateExit = new DispatcherTimer(DispatcherPriority.Normal, Dispatcher) { Interval = TimeSpan.FromMilliseconds(300) };
        updateExit.Tick += (_, _) =>
        {
            updateExit.Stop();
            Application.Current.Shutdown();
        };

        // 采用和高效雅雅一致的无边框专属窗口样式（WindowStyle=None + WindowChrome）。
        Title = "ArkWei Desktop";
        Icon = System.Windows.Media.Imaging.BitmapFrame.Create(
            new Uri("pack://application:,,,/ArkWei.ico", UriKind.Absolute));
        WindowStyle = WindowStyle.None;
        ResizeMode = ResizeMode.CanResize;
        WindowChrome.SetWindowChrome(this, new WindowChrome
        {
            CaptionHeight = 0,
            ResizeBorderThickness = new Thickness(5),
            GlassFrameThickness = new Thickness(0),
            CornerRadius = new CornerRadius(0)
        });
        Width = Settings.SidebarWidth;
        Height = 760;
        MinWidth = WorkbenchGeometry.MinSidebarWidth;
        MinHeight = 480;
        Topmost = Settings.AlwaysOnTop;
        ApplyThemeChrome(Settings.Theme);
        Content = web;
        AllowDrop = false;
        WindowStartupLocation = WindowStartupLocation.Manual;
        SourceInitialized += InitializeNativeWindow;
        Loaded += InitializeWebView;
        StateChanged += OnWindowStateChanged;
    }

    private void ApplyThemeChrome(string? theme)
    {
        bool classic = theme == "classic";
        Background = new SolidColorBrush(classic ? Color.FromRgb(0xED, 0xF1, 0xEB) : Color.FromRgb(0x0B, 0x0C, 0x0D));
        web.DefaultBackgroundColor = classic
            ? System.Drawing.Color.FromArgb(0xED, 0xF1, 0xEB)
            : System.Drawing.Color.FromArgb(0x0B, 0x0C, 0x0D);
    }

    private void InitializeNativeWindow(object? sender, EventArgs e)
    {
        hwndSource = (HwndSource)PresentationSource.FromVisual(this);
        hwndSource.AddHook(WndProc);
        dock = new WindowDockController(this, hwndSource.Handle, ObserveGameWindow, Settings.SidebarWidth) { Free = Settings.FreeSidebar };
        dock.SetMode(Settings.WindowMode);
        hotkeys = new GlobalHotkeyManager(hwndSource, OnHotkey);
        hotkeys.Register(Settings.Hotkeys, bestEffort: true);
    }

    private IntPtr WndProc(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled)
    {
        bool workbenchLike = Settings.WindowMode == "workbench" || (dock?.IsBoardZoomed ?? false);
        // 侧栏模式禁用最大化（双击标题栏或系统命令）。
        if (!workbenchLike && ((msg == 0x0112 && (wParam.ToInt64() & 0xfff0) == 0xf030)
            || (msg == 0x00A3 && wParam.ToInt32() == 2)))
        {
            handled = true;
            return IntPtr.Zero;
        }
        if (msg == 0x0231)
        {
            dock?.SetUserSizing(true);
            return IntPtr.Zero;
        }
        // WM_MOVING is distinct from edge resizing. Detach only on an actual move.
        if (msg == 0x0216 && !workbenchLike && !Settings.FreeSidebar)
        {
            Settings = Settings with { FreeSidebar = true };
            if (dock != null) dock.Free = true;
            PublishWindowState();
        }
        if (msg == 0x0232)
        {
            dock?.SetUserSizing(false);
            if (!workbenchLike && WindowState == WindowState.Normal)
            {
                double scale = Win32Interop.MonitorGeometry(hwnd)?.Scale ?? 1.0;
                int widthDips = Win32Interop.GetWindowRect(hwnd, out var rect)
                    ? (int)Math.Round(rect.Width / Math.Max(0.5, scale))
                    : (int)Math.Round(ActualWidth > 0 ? ActualWidth : Width);
                int clamped = WorkbenchGeometry.ClampSidebarWidth(widthDips);
                dock?.SetSidebarWidth(clamped);
                dock?.RememberPosition();
                if (Settings.SidebarWidth != clamped || Settings.FreeSidebar)
                {
                    Settings = Settings with { SidebarWidth = clamped };
                    try { store.SaveSettings(Settings); } catch { /* keep in-memory width */ }
                }
                PublishWindowState();
                dock?.Refresh();
            }
            return IntPtr.Zero;
        }
        // WM_GETMINMAXINFO：无边框窗口最大化时贴合当前屏幕工作区，避免遮挡任务栏。
        if (msg == 0x0024 && Win32Interop.MonitorGeometry(hwnd) is { } geo)
        {
            var info = Marshal.PtrToStructure<Win32Interop.MinMaxInfo>(lParam);
            info.MaxPosition = new Win32Interop.Point
            {
                X = geo.Work.Left - geo.Monitor.Left,
                Y = geo.Work.Top - geo.Monitor.Top
            };
            info.MaxSize = new Win32Interop.Point { X = geo.Work.Width, Y = geo.Work.Height };
            info.MinTrackSize = new Win32Interop.Point
            {
                X = (int)Math.Ceiling((workbenchLike ? 720 : WorkbenchGeometry.MinSidebarWidth) * geo.Scale),
                Y = (int)Math.Ceiling(480 * geo.Scale)
            };
            if (!workbenchLike)
            {
                info.MaxTrackSize = new Win32Interop.Point
                {
                    X = Math.Min(geo.Work.Width, (int)Math.Ceiling(WorkbenchGeometry.MaxSidebarWidth * geo.Scale)),
                    Y = geo.Work.Height
                };
            }
            Marshal.StructureToPtr(info, lParam, false);
            handled = true;
            return IntPtr.Zero;
        }
        return IntPtr.Zero;
    }

    private void OnWindowStateChanged(object? sender, EventArgs e) => PublishWindowState();

    internal void PublishWindowState() => Push("windowStateChanged", new
    {
        maximized = WindowState == WindowState.Maximized,
        freeSidebar = Settings.FreeSidebar,
        sidebarWidth = Settings.SidebarWidth,
        alwaysOnTop = Topmost
    });

    internal void ExecuteWindowCommand(string command)
    {
        switch (command)
        {
            case "minimize":
                WindowState = WindowState.Minimized;
                break;
            case "maximize":
                if (Settings.WindowMode == "workbench" || (dock?.IsBoardZoomed ?? false))
                    WindowState = WindowState.Maximized;
                break;
            case "restore":
                WindowState = WindowState.Normal;
                break;
            case "close":
                Close();
                break;
            case "togglePin":
                ApplySettings(Settings with { AlwaysOnTop = !Settings.AlwaysOnTop });
                break;
            default:
                throw new ArgumentException("未知窗口命令。");
        }
        PublishWindowState();
    }

    internal void ResizeWindow(string edge)
    {
        if (WindowState != WindowState.Normal) return;
        bool workbenchLike = Settings.WindowMode == "workbench" || (dock?.IsBoardZoomed ?? false);
        if (!workbenchLike && edge is not ("w" or "e")) return;
        int hit = edge switch
        {
            "w" => 10, "e" => 11, "n" => 12, "nw" => 13,
            "ne" => 14, "s" => 15, "sw" => 16, "se" => 17,
            _ => throw new ArgumentException("未知窗口缩放方向。")
        };
        if (hwndSource is null) return;
        Win32Interop.ReleaseCapture();
        Win32Interop.GetCursorPos(out var pt);
        nint pos = (nint)((pt.Y << 16) | (pt.X & 0xffff));
        Win32Interop.SendMessage(hwndSource.Handle, 0x00A1, (nint)hit, pos);
    }

    internal void SetBoardZoom(bool open)
    {
        dock?.SetBoardZoom(open);
        PublishWindowState();
    }

    private async void InitializeWebView(object sender, RoutedEventArgs e)
    {
        Loaded -= InitializeWebView;
        try
        {
            string ui = ResolveDirectory("ui", Path.Combine("src", "ui"), "index.html");
            if (!File.Exists(Path.Combine(ui, "index.html")))
                throw new FileNotFoundException("找不到 UI 入口。", Path.Combine(ui, "index.html"));

            string webData = Path.Combine(store.Paths.RootDirectory, "webview2");
            Directory.CreateDirectory(webData);
            var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: webData);
            if (disposed) return;
            await web.EnsureCoreWebView2Async(environment);
            if (disposed) return;
            webCore = web.CoreWebView2;
            webCore.Settings.AreHostObjectsAllowed = false;
            webCore.Settings.IsStatusBarEnabled = false;
            webCore.Settings.IsNonClientRegionSupportEnabled = true;
            webCore.Settings.IsZoomControlEnabled = false;
            webCore.SetVirtualHostNameToFolderMapping(LocalHost, ui, CoreWebView2HostResourceAccessKind.Deny);
            webCore.NavigationStarting += (_, args) => args.Cancel = !IsEntryPage(args.Uri);
            webCore.NewWindowRequested += (_, args) => args.Handled = true;
            webCore.WebMessageReceived += ReceiveMessage;
            webCore.Navigate(EntryUrl);
            windowMonitor.Start();
        }
        catch (Exception ex)
        {
            if (disposed) return;
            Program.Log(ex.ToString());
            Content = new TextBlock
            {
                Text = "无法加载 ArkWei Desktop 界面。请确认已安装 WebView2 Runtime，并查看 host.log。",
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(24)
            };
        }
    }

    private async void ReceiveMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (disposed || !IsEntryPage(e.Source)) return;
        try
        {
            var response = await bridge.DispatchAsync(e.WebMessageAsJson);
            if (response is not null) Send(response);
        }
        catch (Exception ex)
        {
            if (!disposed) Program.Log(ex.ToString());
        }
    }

    private static bool IsEntryPage(string source) =>
        Uri.TryCreate(source, UriKind.Absolute, out var uri) &&
        uri.Scheme == Uri.UriSchemeHttps && uri.IdnHost == LocalHost && uri.IsDefaultPort &&
        uri.AbsolutePath == "/index.html" && uri.UserInfo.Length == 0;

    internal void MarkPageReady()
    {
        pageRequestedState = true;
        ObserveGameWindow();
    }

    private void Send(object message)
    {
        if (!disposed) webCore?.PostWebMessageAsJson(System.Text.Json.JsonSerializer.Serialize(message, ArkWeiJson.Options));
    }

    internal void Push(string name, object payload)
    {
        if (pageRequestedState) Send(new BridgeEvent(name, payload));
    }

    internal LiveBoardState PublishLive(LiveBoardState state)
    {
        Push("liveStateUpdated", state);
        return state;
    }

    internal string SetMode(string mode)
    {
        if (mode is not ("sidebar" or "workbench")) throw new ArgumentException("未知窗口模式。");
        if (Settings.WindowMode != mode)
        {
            var next = Settings with { WindowMode = mode };
            store.SaveSettings(next);
            Settings = next;
            dock?.SetMode(mode);
            Push("windowModeChanged", new { windowMode = mode });
            PublishWindowState();
        }
        if (!IsVisible) Show();
        if (WindowState == WindowState.Minimized) WindowState = WindowState.Normal;
        return mode;
    }

    internal AppSettings ApplySettings(AppSettings next)
    {
        if (next.CaptureMode is not ("auto" or "wgc")) throw new ArgumentException("未知捕获模式。");
        next = Normalize(next with { WindowMode = Settings.WindowMode });

        bool hotkeysChanged = next.Hotkeys != Settings.Hotkeys;
        if (hotkeysChanged) hotkeys?.Register(next.Hotkeys);
        try { store.SaveSettings(next); }
        catch
        {
            if (hotkeysChanged) hotkeys?.Register(Settings.Hotkeys, bestEffort: true);
            throw;
        }

        bool captureChanged = Settings.CaptureMode != next.CaptureMode ||
            Settings.HideYellowBorder != next.HideYellowBorder ||
            Settings.PreferredWindowTitlePattern != next.PreferredWindowTitlePattern;
        bool themeChanged = Settings.Theme != next.Theme;
        bool pinChanged = Settings.AlwaysOnTop != next.AlwaysOnTop;
        if (dock != null && dock.Free != next.FreeSidebar)
        {
            dock.Free = next.FreeSidebar;
            dock.RememberPosition();
            dock.Refresh();
        }
        if (captureChanged || Settings.RecognitionMode != next.RecognitionMode) capture.Stop();
        Settings = next;
        locator.PreferredWindowTitlePattern = next.PreferredWindowTitlePattern;
        if (themeChanged) ApplyThemeChrome(next.Theme);
        if (pinChanged)
        {
            Topmost = next.AlwaysOnTop;
            PublishWindowState();
        }
        if (captureChanged)
        {
            captureRevision++;
            if (locator.Resolve() == gameWindow) PublishCapture(CaptureService.Describe(gameWindow, Settings, locator.IsAutoMode));
            else ObserveGameWindow();
            if (Settings.WindowMode == "sidebar") dock?.Refresh();
        }
        return Settings;
    }

    private static AppSettings Normalize(AppSettings settings) => settings with
    {
        WindowMode = settings.WindowMode == "workbench" ? "workbench" : "sidebar",
        SidebarWidth = WorkbenchGeometry.ClampSidebarWidth(settings.SidebarWidth),
        RecognitionMode = settings.RecognitionMode is "normal" or "fast" ? settings.RecognitionMode : "manual",
        CaptureMode = "wgc", HideYellowBorder = false,
        Hotkeys = settings.Hotkeys ?? new(),
        UpdateSettings = settings.UpdateSettings ?? new()
    };

    internal IReadOnlyList<CandidateWindowInfo> ListWindows() => locator.ListCandidateWindows();

    internal CaptureStatus SelectWindow(string? hwnd, bool autoDetect)
    {
        locator.Select(hwnd, autoDetect);
        ObserveGameWindow();
        if (Settings.WindowMode == "sidebar") dock?.Refresh();
        return CaptureStatus;
    }

    private nint ObserveGameWindow()
    {
        nint resolved = locator.Resolve();
        if (resolved == gameWindow) return resolved;

        capture.Stop();
        gameWindow = resolved;
        captureRevision++;
        PublishCapture(CaptureService.Describe(gameWindow, Settings, locator.IsAutoMode));
        return gameWindow;
    }

    private int recognitionTicks;
    private async void OnWindowMonitorTick(object? sender, EventArgs e)
    {
        if (disposed || ObserveGameWindow() == 0) return;
        var interval = Settings.RecognitionMode switch { "fast" => 1, "normal" => 2, _ => 0 };
        if (interval == 0 || showingScreenshot || !Pipeline.IsReady || ++recognitionTicks < interval) return;
        recognitionTicks = 0;
        if (recognitionWorker is { IsCompleted: false } || recognitionTask is { IsCompleted: false }) return;
        try { await RecognizeAsync(); }
        catch (OperationCanceledException) when (disposed) { }
        catch (Exception ex) { Program.Log(ex.ToString()); }
    }

    internal async Task<LiveBoardState> RecognizeImageAsync(string base64, bool supplement = false)
    {
        if (recognitionWorker is { IsCompleted: false }) throw new ArgumentException("正在识别，请稍后重试。");
        if (base64.Length > 22_369_624) throw new ArgumentException("请选择 16 MB 以内的截图。");
        var job = Task.Run(() =>
        {
            try
            {
                using var frame = RgbaImage.Decode(Convert.FromBase64String(base64));
                lifetimeToken.ThrowIfCancellationRequested();
                return Pipeline.RecognizeFrame(frame, independent: true);
            }
            catch (Exception ex) when (ex is FormatException or InvalidDataException)
            {
                throw new ArgumentException("无法读取截图，请检查图片格式和尺寸。", ex);
            }
        }, lifetimeToken);
        recognitionWorker = job;
        var snapshot = await job;
        lifetimeToken.ThrowIfCancellationRequested();
        if (supplement && snapshot.MatchPage is null)
            throw new ArgumentException("补录只接受本局信息页，原棋盘已保留。");
        if (supplement && snapshot.CapturedAt < Pipeline.FieldTracker.GetCurrentState().LastRecognizedAt)
            throw new ArgumentException("已有更新的识别结果，请重新补录。");
        var live = supplement ? Pipeline.FieldTracker.Update(snapshot) : Pipeline.FieldTracker.ImportScreenshot(snapshot);
        if (!supplement) { capture.Stop(); showingScreenshot = true; }
        return PublishLive(live);
    }

    internal LiveBoardState StartNewMatch()
    {
        if (recognitionWorker is { IsCompleted: false } || recognitionTask is { IsCompleted: false })
            throw new ArgumentException("正在识别，请稍后再开始新对局。");
        captureRevision++;
        showingScreenshot = false;
        return PublishLive(Pipeline.NewMatch());
    }

    internal Task<(LiveBoardState LiveState, CaptureStatus CaptureStatus)> RecognizeAsync()
    {
        if (recognitionTask is { IsCompleted: false }) return recognitionTask;
        if (recognitionWorker is { IsCompleted: false }) throw new ArgumentException("正在导入截图，请稍后重试。");
        recognitionTask = RunRecognitionAsync();
        return recognitionTask;
    }

    private async Task<(LiveBoardState, CaptureStatus)> RunRecognitionAsync()
    {
        while (!disposed)
        {
            nint window = ObserveGameWindow();
            var settings = Settings;
            bool autoMode = locator.IsAutoMode;
            int revision = captureRevision;
            bool fresh = showingScreenshot;
            if (window == 0) return (Pipeline.FieldTracker.GetCurrentState(), CaptureStatus);

            RecognitionSnapshot snapshot;
            CaptureStatus status;
            try
            {
                var job = Task.Run(() =>
                {
                    var (frame, captureStatus) = capture.Capture(window, settings, autoMode, lifetimeToken);
                    using (frame)
                    {
                        lifetimeToken.ThrowIfCancellationRequested();
                        if (frame is null) return (new RecognitionSnapshot(), captureStatus);
                        var recognized = Pipeline.RecognizeFrame(frame, independent: fresh);
                        if (captureStatus.LastCapturedAt is { } capturedAt) recognized.CapturedAt = capturedAt;
                        return (recognized, captureStatus);
                    }
                }, lifetimeToken);
                recognitionWorker = job;
                (snapshot, status) = await job;
            }
            catch (OperationCanceledException) when (disposed) { break; }
            catch (Exception ex)
            {
                Program.Log(ex.ToString());
                snapshot = new RecognitionSnapshot();
                status = CaptureService.Describe(window, settings, autoMode) with { Message = "识别失败，请查看 host.log。" };
            }

            if (disposed) break;
            ObserveGameWindow();
            if (revision != captureRevision) continue;

            // Boss camera may hide the regular map. Keep the existing board and only refresh evidence.
            if (!fresh && snapshot.Connected && snapshot.MapId == null && snapshot.MatchPage == null &&
                snapshot.DetailPanel == null && (snapshot.Round is 14 or 15 || snapshot.TerminalRoundConfirmed) &&
                Pipeline.FieldTracker.GetCurrentState().Units.Count > 0)
            {
                snapshot = snapshot with { Cells = [], BenchSlots = [],
                    Warnings = ["首领镜头，沿用最近一次棋盘。"] };
                PublishCapture(status);
                return (PublishLive(Pipeline.FieldTracker.Update(snapshot)), status);
            }
            if (!snapshot.Connected || (snapshot.MatchPage is null && snapshot.MapId is null && (fresh || (snapshot.DetailPanel is null && snapshot.StrategyId is null))))
            {
                if (snapshot.Connected) status = status with { Message = snapshot.Warnings.FirstOrDefault() ?? "未识别到常规战场。" };
                PublishCapture(status);
                return (Pipeline.FieldTracker.GetCurrentState(), status);
            }
            LiveBoardState live;
            try
            {
                live = fresh ? Pipeline.FieldTracker.ImportScreenshot(snapshot) : Pipeline.FieldTracker.Update(snapshot, force: true);
                showingScreenshot = false;
            }
            catch (ArgumentException ex)
            {
                status = status with { Message = ex.Message };
                PublishCapture(status);
                return (Pipeline.FieldTracker.GetCurrentState(), status);
            }
            PublishCapture(status);
            PublishLive(live);
            return (live, status);
        }

        return (Pipeline.FieldTracker.GetCurrentState(), CaptureStatus);
    }

    private void PublishCapture(CaptureStatus status)
    {
        if (CaptureStatus == status) return;
        CaptureStatus = status;
        Push("captureStatusChanged", status);
    }

    private async void OnHotkey(string action)
    {
        if (disposed) return;
        try
        {
            switch (action)
            {
                case "toggleSidebar":
                    if (IsVisible && Settings.WindowMode == "sidebar" && WindowState != WindowState.Minimized) Hide();
                    else SetMode("sidebar");
                    break;
                case "toggleWorkbench":
                    SetMode(IsVisible && Settings.WindowMode == "workbench" ? "sidebar" : "workbench");
                    break;
                case "recognizeNow":
                    var before = Pipeline.FieldTracker.GetCurrentState().LastRecognizedAt;
                    var (live, status) = await RecognizeAsync();
                    Push("recognitionFinished", new { success = before != live.LastRecognizedAt, status.Message });
                    break;
            }
            Push("hotkeyTriggered", new { action });
        }
        catch (Exception ex) { Program.Log(ex.ToString()); }
    }

    internal void ScheduleUpdateExit()
    {
        windowMonitor.Stop();
        updateExit.Start();
    }

    private static string ResolveDirectory(string packaged, string development, string marker)
    {
        string rootCandidate = Path.Combine(PackageLayout.Root, packaged);
        if (Directory.Exists(rootCandidate)) return rootCandidate;
        string baseDir = Path.Combine(AppContext.BaseDirectory, packaged);
        if (Directory.Exists(baseDir)) return baseDir;
        for (var current = new DirectoryInfo(AppContext.BaseDirectory); current is not null; current = current.Parent)
        {
            if (!File.Exists(Path.Combine(current.FullName, "ArkWeiDesktop.sln"))) continue;
            string candidate = Path.Combine(current.FullName, development);
            if (File.Exists(Path.Combine(candidate, marker))) return candidate;
        }
        return rootCandidate;
    }

    protected override void OnClosing(CancelEventArgs e)
    {
        base.OnClosing(e);
        if (!e.Cancel) Dispose();
    }

    public void Dispose()
    {
        if (disposed) return;
        disposed = true;
        windowMonitor.Stop();
        updateExit.Stop();
        lifetime.Cancel();
        capture.Stop();
        hwndSource?.RemoveHook(WndProc);
        dock?.Dispose();
        hotkeys?.Dispose();
        if (webCore is not null) webCore.WebMessageReceived -= ReceiveMessage;
        web.Dispose();
        if (recognitionWorker is { IsCompleted: false } task)
        {
            _ = task.ContinueWith(_ => DisposeRecognition(), CancellationToken.None,
                TaskContinuationOptions.ExecuteSynchronously, TaskScheduler.Default);
        }
        else DisposeRecognition();
    }

    private void DisposeRecognition()
    {
        Pipeline.Dispose();
        lifetime.Dispose();
    }
}
