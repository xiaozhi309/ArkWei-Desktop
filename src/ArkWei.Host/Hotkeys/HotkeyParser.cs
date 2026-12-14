// Modified for ArkWei-Desktop from LBEILC/StrongholdAssistant. SPDX-License-Identifier: Apache-2.0. See NOTICE.
namespace ArkWei.Host.Hotkeys;

internal readonly record struct Hotkey(uint Modifiers, uint Key);

internal static class HotkeyParser
{
    internal static Hotkey? Parse(string? combo)
    {
        if (string.IsNullOrWhiteSpace(combo)) return null;
        var keys = combo.ToUpperInvariant().Split('+', StringSplitOptions.TrimEntries);
        uint modifiers = 0;
        foreach (string name in keys[..^1])
        {
            uint modifier = name switch
            {
                "ALT" => 1, "CTRL" => 2, "SHIFT" => 4, "WIN" => 8, _ => 0
            };
            if (modifier == 0 || (modifiers & modifier) != 0) return null;
            modifiers |= modifier;
        }

        string key = keys[^1];
        uint code = key switch
        {
            [>= 'A' and <= 'Z' or >= '0' and <= '9'] => key[0],
            "TAB" => 9,
            "ENTER" => 13,
            "ESC" or "ESCAPE" => 27,
            "SPACE" => 32,
            "PAGEUP" => 33,
            "PAGEDOWN" => 34,
            "END" => 35,
            "HOME" => 36,
            "LEFT" or "ARROWLEFT" => 37,
            "UP" or "ARROWUP" => 38,
            "RIGHT" or "ARROWRIGHT" => 39,
            "DOWN" or "ARROWDOWN" => 40,
            "INSERT" => 45,
            "DELETE" => 46,
            _ when key.StartsWith('F') && int.TryParse(key.AsSpan(1), out int number) && number is >= 1 and <= 24
                => (uint)(111 + number),
            _ => 0
        };
        return modifiers != 0 && code != 0 ? new(modifiers, code) : null;
    }
}
