namespace ArkWei.Core.Models;

public sealed record AppSettings
{
    public string WindowMode { get; set; } = "sidebar";
    public bool FreeSidebar { get; set; }
    public int SidebarWidth { get; set; } = 352;
    public string Theme { get; set; } = "night";
    public string RecognitionMode { get; set; } = "normal";
    public string CaptureMode { get; set; } = "wgc";
    public bool HideYellowBorder { get; set; }
    public bool AlwaysOnTop { get; set; }
    public HotkeySettings Hotkeys { get; set; } = new();
    public UpdateSettings UpdateSettings { get; set; } = new();
    public string? PreferredWindowTitlePattern { get; set; }
}

public sealed record HotkeySettings
{
    public string ToggleSidebar { get; set; } = "Alt+Q";
    public string ToggleWorkbench { get; set; } = "Alt+W";
    public string RecognizeNow { get; set; } = "Alt+R";
}

public sealed record UpdateSettings
{
    public string Channel { get; set; } = "github";
    public string? GitHubProxyUrl { get; set; }
    public string? GitHubToken { get; set; }

    /// <summary>Empty until a MirrorChyan resource ID is provisioned. Configure it in settings to enable the channel.</summary>
    public string MirrorChyanRid { get; set; } = "";
    public string? MirrorChyanCdk { get; set; }
}
