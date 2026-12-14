namespace ArkWei.Core.Updates;

public enum InstallMode { Installed, Portable }

public static class InstallModeDetector
{
    public static InstallMode Detect(string? baseDirectory = null) =>
        File.Exists(Path.Combine(PackageLayout.ResolveRoot(baseDirectory), "installed.json"))
            ? InstallMode.Installed
            : InstallMode.Portable;

    internal static string PackageSuffix(InstallMode mode) => mode == InstallMode.Installed ? "setup.exe" : "win-x64.zip";

    internal static bool IsPackage(string name, InstallMode mode)
    {
        var suffix = PackageSuffix(mode);
        return name.Equals(suffix, StringComparison.OrdinalIgnoreCase)
            || name.EndsWith("-" + suffix, StringComparison.OrdinalIgnoreCase);
    }
}
