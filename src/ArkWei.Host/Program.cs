using System.IO;
using System.Reflection;
using System.Windows;
using ArkWei.Core.Storage;

namespace ArkWei.Host;

internal static class Program
{
    internal static string Version { get; } = typeof(Program).Assembly
        .GetCustomAttribute<AssemblyInformationalVersionAttribute>()!.InformationalVersion.Split('+', 2)[0];

    private static readonly AppDataPaths Paths = new();
    private static readonly object LogGate = new();

    [STAThread]
    private static int Main()
    {
        // Keep the instance guard alive during installer startup, when the
        // Inno AppMutex must already be absent.
        using var instance = new Mutex(false, @"Local\ArkWeiDesktop.HostInstance", out bool firstInstance);
        if (!firstInstance) return 0;
        const string installerMutex = @"Local\ArkWeiDesktop";
        Mutex? installerGuard = new Mutex(false, installerMutex, out bool available);
        if (!available)
        {
            installerGuard.Dispose();
            return 0;
        }

        void SetInstallerGuard(bool enabled)
        {
            if (enabled) installerGuard ??= new Mutex(false, installerMutex);
            else
            {
                installerGuard?.Dispose();
                installerGuard = null;
            }
        }

        AppDomain.CurrentDomain.UnhandledException += (_, e) => Log(e.ExceptionObject.ToString() ?? "Unhandled exception");
        TaskScheduler.UnobservedTaskException += (_, e) =>
        {
            Log(e.Exception.ToString());
            e.SetObserved();
        };

        try
        {
            var app = new Application();
            app.DispatcherUnhandledException += (_, e) =>
            {
                Log(e.Exception.ToString());
                e.Handled = true;
                app.Shutdown(1);
            };
            using var window = new MainWindow(new WorkspaceStore(Paths), SetInstallerGuard);
            return app.Run(window);
        }
        catch (Exception ex)
        {
            Log(ex.ToString());
            MessageBox.Show("ArkWei Desktop 启动失败，请查看日志。", "ArkWei Desktop", MessageBoxButton.OK, MessageBoxImage.Error);
            return 1;
        }
        finally { installerGuard?.Dispose(); }
    }

    internal static void Log(string message)
    {
        lock (LogGate)
        {
            try
            {
                Directory.CreateDirectory(Paths.LogsDirectory);
                File.AppendAllText(Path.Combine(Paths.LogsDirectory, "host.log"),
                    $"{DateTimeOffset.Now:O} {message}{Environment.NewLine}");
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }
}
