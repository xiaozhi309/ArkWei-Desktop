using System.Windows.Interop;
using ArkWei.Core.Models;
using ArkWei.Host.Interop;

namespace ArkWei.Host.Hotkeys;

internal sealed class GlobalHotkeyManager : IDisposable
{
    private const int HotkeyMessage = 0x0312;
    private const uint NoRepeat = 0x4000;
    private readonly HwndSource source;
    private readonly Action<string> execute;
    private readonly Dictionary<int, (string Action, Hotkey Key)> registered = [];

    internal GlobalHotkeyManager(HwndSource source, Action<string> execute)
    {
        this.source = source;
        this.execute = execute;
        source.AddHook(OnMessage);
    }

    internal void Register(HotkeySettings settings, bool bestEffort = false)
    {
        (string Action, string Text)[] bindings =
        [
            ("toggleSidebar", settings.ToggleSidebar),
            ("toggleWorkbench", settings.ToggleWorkbench),
            ("recognizeNow", settings.RecognizeNow)
        ];
        var previous = registered.ToArray();
        UnregisterAll();
        try
        {
            for (int i = 0; i < bindings.Length; i++)
            {
                var binding = bindings[i];
                var parsed = HotkeyParser.Parse(binding.Text);
                if (parsed is { } key && RegisterOne(i + 1, binding.Action, key)) continue;
                string message = $"无法注册快捷键 {binding.Text}（{binding.Action}）。";
                if (!bestEffort) throw new ArgumentException(message);
                Program.Log(message);
            }
        }
        catch
        {
            UnregisterAll();
            foreach (var (id, binding) in previous)
                if (!RegisterOne(id, binding.Action, binding.Key)) Program.Log($"无法恢复快捷键 {binding.Action}。");
            throw;
        }
    }

    private bool RegisterOne(int id, string action, Hotkey key)
    {
        if (registered.Values.Any(binding => binding.Key == key) ||
            !Win32Interop.RegisterHotKey(source.Handle, id, key.Modifiers | NoRepeat, key.Key))
            return false;
        registered.Add(id, (action, key));
        return true;
    }

    private nint OnMessage(nint hwnd, int message, nint wParam, nint lParam, ref bool handled)
    {
        if (message != HotkeyMessage || !registered.TryGetValue((int)wParam, out var binding)) return 0;
        handled = true;
        source.Dispatcher.InvokeAsync(() => execute(binding.Action));
        return 0;
    }

    private void UnregisterAll()
    {
        foreach (int id in registered.Keys) Win32Interop.UnregisterHotKey(source.Handle, id);
        registered.Clear();
    }

    public void Dispose()
    {
        UnregisterAll();
        source.RemoveHook(OnMessage);
    }
}
