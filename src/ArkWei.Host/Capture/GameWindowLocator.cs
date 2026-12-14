// Modified for ArkWei-Desktop from LBEILC/StrongholdAssistant. SPDX-License-Identifier: Apache-2.0. See NOTICE.
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.Text.RegularExpressions;
using ArkWei.Core.Models;
using ArkWei.Host.Interop;

namespace ArkWei.Host.Capture;

internal sealed class GameWindowLocator
{
    private nint selected;
    private uint selectedPid;
    private nint detected;
    private string? pattern;
    private Regex? titleRegex;

    internal bool IsAutoMode => selected == 0;

    internal string? PreferredWindowTitlePattern
    {
        set
        {
            if (pattern == value) return;
            pattern = value;
            detected = 0;
            titleRegex = null;
            if (string.IsNullOrWhiteSpace(value)) return;
            try { titleRegex = new Regex(value, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(50)); }
            catch (ArgumentException) { }
        }
    }

    internal static string FormatHandle(nint hwnd) => $"0x{(nuint)hwnd:X}";

    internal nint Resolve()
    {
        if (selected != 0)
        {
            Win32Interop.GetWindowThreadProcessId(selected, out uint pid);
            // Preserve manual selection across minimize, virtual desktop changes and resize.
            if (pid == selectedPid && Win32Interop.IsWindow(selected))
                return CanCapture(selected) ? selected : 0;
            // 手动选择的窗口关闭后自动恢复明日方舟自动监测。
            selected = 0;
            selectedPid = 0;
        }
        if (CanCapture(detected) && MatchRank(detected, Win32Interop.GetTitle(detected)) > 0) return detected;

        int bestRank = 0;
        long largest = 0;
        detected = 0;
        Win32Interop.EnumWindows((hwnd, _) =>
        {
            if (!CanCapture(hwnd) || Win32Interop.ClientBounds(hwnd) is not { } bounds) return true;
            int rank = MatchRank(hwnd, Win32Interop.GetTitle(hwnd));
            if (rank <= 0) return true;
            long area = (long)bounds.Width * bounds.Height;
            if (rank > bestRank || (rank == bestRank && area > largest))
            {
                bestRank = rank;
                largest = area;
                detected = hwnd;
            }
            return true;
        }, 0);
        return detected;
    }

    internal void Select(string? handle, bool autoDetect)
    {
        if (autoDetect)
        {
            selected = 0;
            selectedPid = 0;
            detected = 0;
            return;
        }

        string value = handle?.Trim() ?? "";
        bool hex = value.StartsWith("0x", StringComparison.OrdinalIgnoreCase);
        if (!nuint.TryParse(hex ? value.AsSpan(2) : value.AsSpan(),
                hex ? NumberStyles.AllowHexSpecifier : NumberStyles.None, CultureInfo.InvariantCulture, out nuint parsed)
            || !CanCapture((nint)parsed))
            throw new ArgumentException("请选择有效且可见的游戏窗口。");

        selected = (nint)parsed;
        Win32Interop.GetWindowThreadProcessId(selected, out selectedPid);
    }

    internal IReadOnlyList<CandidateWindowInfo> ListCandidateWindows()
    {
        var current = Resolve();
        var windows = new List<CandidateWindowInfo>();
        Win32Interop.EnumWindows((hwnd, _) =>
        {
            if (!CanCapture(hwnd) || Win32Interop.ClientBounds(hwnd) is not { } bounds) return true;
            string title = Win32Interop.GetTitle(hwnd);
            if (string.IsNullOrWhiteSpace(title)) return true;
            string processName = GetProcessName(hwnd);
            windows.Add(new(FormatHandle(hwnd), title, processName, bounds.Width, bounds.Height, hwnd == current));
            return true;
        }, 0);
        return windows.OrderByDescending(x => x.IsSelected)
            .ThenByDescending(x => MatchTitleRank(x.Title, x.ProcessName))
            .ThenBy(x => x.Title, StringComparer.CurrentCultureIgnoreCase).ToArray();
    }

    internal static bool CanCapture(nint hwnd)
    {
        if (hwnd == 0 || !Win32Interop.IsWindowVisible(hwnd) || Win32Interop.IsIconic(hwnd) || Win32Interop.IsCloaked(hwnd))
            return false;
        Win32Interop.GetWindowThreadProcessId(hwnd, out uint pid);
        return pid != 0 && pid != (uint)Environment.ProcessId;
    }

    private int MatchRank(nint hwnd, string title)
    {
        int titleRank = MatchTitleRank(title, "");
        if (titleRank > 0) return titleRank;
        string processName = GetProcessName(hwnd);
        return MatchTitleRank(title, processName);
    }

    private int MatchTitleRank(string title, string processName)
    {
        if (!string.IsNullOrWhiteSpace(pattern))
        {
            try
            {
                if (titleRegex?.IsMatch(title) ?? title.Contains(pattern, StringComparison.OrdinalIgnoreCase))
                    return 4;
            }
            catch (RegexMatchTimeoutException) { }
        }
        if (title.Equals("明日方舟", StringComparison.Ordinal) || title.Equals("Arknights", StringComparison.OrdinalIgnoreCase))
            return 3;
        if (processName.Equals("Arknights", StringComparison.OrdinalIgnoreCase))
            return 2;
        if (title.Contains("明日方舟", StringComparison.Ordinal) || title.Contains("Arknights", StringComparison.OrdinalIgnoreCase))
            return 1;
        return 0;
    }

    private static string GetProcessName(nint hwnd)
    {
        Win32Interop.GetWindowThreadProcessId(hwnd, out uint pid);
        if (pid == 0) return "";
        try
        {
            using var process = Process.GetProcessById((int)pid);
            return process.ProcessName;
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or Win32Exception)
        {
            return "";
        }
    }
}
