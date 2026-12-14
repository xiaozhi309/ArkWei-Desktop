// SPDX-License-Identifier: Apache-2.0
// Adapted from LBEILC/StrongholdAssistant PackageLayout.cs for ArkWei Desktop.
namespace ArkWei.Core;

public static class PackageLayout
{
    public static string ResolveRoot(string? baseDirectory = null)
    {
        string path = Path.TrimEndingDirectorySeparator(Path.GetFullPath(baseDirectory ?? AppContext.BaseDirectory));
        var info = new DirectoryInfo(path);
        return info.Name.Equals("app", StringComparison.OrdinalIgnoreCase) && info.Parent is not null
            ? info.Parent.FullName
            : info.FullName;
    }

    public static string Root => ResolveRoot();
    public static string AppDirectory => Path.Combine(Root, "app");
    public static string DataDirectory => Path.Combine(Root, "data");
    public static string UiDirectory => Path.Combine(Root, "ui");
    public static string LauncherPath => Path.Combine(Root, "ArkWeiDesktop.exe");
}
