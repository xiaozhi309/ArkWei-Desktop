namespace ArkWei.Core.Storage;

public sealed class AppDataPaths
{
    public AppDataPaths() : this(Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "ArkWeiDesktop")) { }

    public AppDataPaths(string rootDirectory) => RootDirectory = Path.GetFullPath(rootDirectory);

    public string RootDirectory { get; }
    public string SettingsPath => Path.Combine(RootDirectory, "settings.json");
    public string StaticBoardPath => Path.Combine(RootDirectory, "static-board.json");
    public string PresetsPath => Path.Combine(RootDirectory, "presets.json");
    public string ReplaysPath => Path.Combine(RootDirectory, "replays.json");
    public string OperatorMemoryPath => Path.Combine(RootDirectory, "operator-memory.json");
    public string LogsDirectory => Path.Combine(RootDirectory, "logs");
    public string UpdatesDirectory => Path.Combine(RootDirectory, "updates");
}
