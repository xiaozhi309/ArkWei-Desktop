using System.Diagnostics;
using System.IO;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using ArkWei.Core.Models;
using ArkWei.Core.Storage;
using ArkWei.Core.Updates;
using ArkWei.Recognition.Tracking;

namespace ArkWei.Host.Bridge;

internal sealed class HostBridge(MainWindow window, WorkspaceStore store, Action<bool> setInstallerGuard,
    CancellationToken lifetime)
{
    private readonly UpdateService updateService = new(currentVersion: Program.Version, applier: new HostUpdateApplier(setInstallerGuard));
    private FieldTracker Tracker => window.Pipeline.FieldTracker;

    internal async Task<BridgeResponse?> DispatchAsync(string json)
    {
        string? id = null;
        try
        {
            using var document = JsonDocument.Parse(json);
            var root = document.RootElement;

            // The frontend sends a JSON string. Also accept a posted object.
            using var nested = root.ValueKind == JsonValueKind.String ? JsonDocument.Parse(root.GetString()!) : null;
            root = nested?.RootElement ?? root;
            if (root.ValueKind != JsonValueKind.Object ||
                !root.TryGetProperty("id", out var requestId) || requestId.ValueKind != JsonValueKind.String)
                return null;
            id = requestId.GetString();
            if (string.IsNullOrWhiteSpace(id)) return null;

            var request = Read<BridgeRequest>(root);
            if (string.IsNullOrWhiteSpace(request.Method)) throw new ArgumentException("缺少请求方法。");
            var args = request.Params ?? default;
            if (args.ValueKind is not (JsonValueKind.Undefined or JsonValueKind.Object))
                throw new ArgumentException("请求参数必须为对象。");

            object? result = request.Method switch
            {
                "getInitialState" => InitialState(),
                "setWindowMode" => new { windowMode = window.SetMode(Required<string>(args, "mode")) },
                "windowCommand" => RunWindowCommand(Required<string>(args, "command")),
                "resizeWindow" => RunResizeWindow(Required<string>(args, "edge")),
                "setBoardZoom" => RunBoardZoom(Required<bool>(args, "open")),
                "triggerRecognition" => await RecognizeAsync(),
                "recognizeImage" => new { liveState = await window.RecognizeImageAsync(Required<string>(args, "base64"), Property(args, "supplement").ValueKind == JsonValueKind.True) },
                "setCaptureMode" => new { settings = SetCaptureMode(args) },
                "listCandidateWindows" => new { windows = window.ListWindows() },
                "selectGameWindow" => SelectWindow(args),
                "updateLiveUnit" => EditUnit(args),
                "setLiveMeta" => EditMeta(args),
                "newMatch" => new { liveState = window.StartNewMatch() },
                "resetLiveLocks" => new { liveState = window.PublishLive(Tracker.ResetLocks()) },
                "saveLiveToStatic" => SaveLiveToStatic(args),
                "saveStaticState" => SaveStatic(Required<StaticBoardState>(args, "staticState")),
                "savePreset" => new { presets = store.SavePreset(Required<PresetRecord>(args, "preset")) },
                "deletePreset" => new { presets = store.DeletePreset(Required<string>(args, "id")) },
                "saveReplay" => new { replays = store.SaveReplay(Required<ReplayRecord>(args, "replay")) },
                "deleteReplay" => new { replays = store.DeleteReplay(Required<string>(args, "id")) },
                "saveSettings" => new { settings = SaveSettings(Required<JsonObject>(args, "settings")) },
                "checkUpdate" => await updateService.CheckAsync(window.Settings.UpdateSettings, Text(args, "channel"), lifetime),
                "downloadAndApplyUpdate" => await DownloadUpdateAsync(Text(args, "channel")),
                "openExternalUrl" => OpenExternal(Required<string>(args, "url")),
                _ => null
            };

            return result is null
                ? Error(id, "methodNotFound", "宿主不支持此方法。")
                : new BridgeResponse(id, true, result);
        }
        catch (Exception ex) when (ex is ArgumentException or JsonException)
        {
            return id is null ? null : Error(id, "invalidParams", ex.Message);
        }
        catch (OperationCanceledException) when (lifetime.IsCancellationRequested) { return null; }
        catch (Exception ex)
        {
            Program.Log($"Bridge request failed: {ex.GetType().Name} (0x{ex.HResult:X8})");
            return id is null ? null : Error(id, "hostError", "宿主请求失败，请查看 host.log。");
        }
    }

    private object InitialState()
    {
        window.MarkPageReady();
        return new
        {
            windowMode = window.Settings.WindowMode,
            settings = window.Settings,
            liveState = Tracker.GetCurrentState(),
            staticState = store.LoadStaticState(),
            hasStaticState = File.Exists(store.Paths.StaticBoardPath),
            presets = store.LoadPresets(),
            replays = store.LoadReplays(),
            captureStatus = window.CaptureStatus,
            windowState = new { maximized = window.IsMaximizedState, alwaysOnTop = window.Topmost },
            appInfo = new
            {
                name = "ArkWei Desktop",
                version = Program.Version,
                installMode = InstallModeDetector.Detect().ToString().ToLowerInvariant(),
                isMock = false
            }
        };
    }

    private object RunWindowCommand(string command)
    {
        window.ExecuteWindowCommand(command);
        return new { ok = true, maximized = window.IsMaximizedState, alwaysOnTop = window.Topmost };
    }

    private object RunResizeWindow(string edge)
    {
        window.ResizeWindow(edge);
        return new { ok = true };
    }

    private object RunBoardZoom(bool open)
    {
        window.SetBoardZoom(open);
        return new { ok = true };
    }

    private async Task<object> RecognizeAsync()
    {
        var (liveState, captureStatus) = await window.RecognizeAsync();
        return new { liveState, captureStatus };
    }

    private AppSettings SetCaptureMode(JsonElement args)
    {
        var hideBorder = Property(args, "hideYellowBorder");
        return window.ApplySettings(window.Settings with
        {
            CaptureMode = Required<string>(args, "mode"),
            HideYellowBorder = hideBorder.ValueKind == JsonValueKind.Undefined
                ? window.Settings.HideYellowBorder
                : Read<bool>(hideBorder)
        });
    }

    private object SelectWindow(JsonElement args)
    {
        var captureStatus = window.SelectWindow(Text(args, "hwnd"), True(args, "autoDetect"));
        return new { captureStatus, liveState = Tracker.GetCurrentState() };
    }

    private object EditUnit(JsonElement args)
    {
        // UnitEdit mirrors every editable field in the protocol, including
        // convertBondId, toggleEquipId and benchIndex.
        var edit = Read<UnitEdit>(args);
        if (string.IsNullOrWhiteSpace(edit.Uid)) throw new ArgumentException("缺少干员 UID。");
        return new { liveState = window.PublishLive(Tracker.ApplyUnitEdit(edit)) };
    }

    private object EditMeta(JsonElement args)
    {
        var edit = Read<MetaEdit>(args);
        edit.ClearVisionCapRemainder = Property(args, "visionCapRemainder").ValueKind == JsonValueKind.Null;
        if (Property(args, "strategyId").ValueKind == JsonValueKind.Null) edit.StrategyId = "";
        return new { liveState = window.PublishLive(Tracker.ApplyMetaEdit(edit)) };
    }

    private object SaveLiveToStatic(JsonElement args)
    {
        var (state, replay) = store.SaveLiveToStatic(Tracker.GetCurrentState(),
            Text(args, "name"), True(args, "alsoSaveReplay"));
        return new SavedLive(state, replay);
    }

    private object SaveStatic(StaticBoardState state)
    {
        store.SaveStaticState(state);
        return new { ok = true };
    }

    private AppSettings SaveSettings(JsonObject changes)
    {
        var merged = JsonSerializer.SerializeToNode(window.Settings, ArkWeiJson.Options)!.AsObject();
        foreach (var (key, value) in changes)
        {
            if (value is JsonObject patch && merged[key] is JsonObject current)
            {
                foreach (var (name, item) in patch) current[name] = item?.DeepClone();
            }
            else merged[key] = value?.DeepClone();
        }
        return window.ApplySettings(merged.Deserialize<AppSettings>(ArkWeiJson.Options)!);
    }

    private async Task<object> DownloadUpdateAsync(string? channel)
    {
        IProgress<UpdateProgressInfo> progress = new Progress<UpdateProgressInfo>(info => window.Push("updateProgress", info));
        var (started, message) = await updateService.DownloadAndApplyAsync(window.Settings.UpdateSettings, channel, progress, lifetime);
        if (started) window.ScheduleUpdateExit();
        return new { started, message };
    }

    private static object OpenExternal(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https"))
            throw new ArgumentException("仅支持 HTTP 或 HTTPS 链接。");
        using var process = Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
        return new { ok = true };
    }

    private static BridgeResponse Error(string id, string code, string message) => new(id, false, Error: new(code, message));

    private static JsonElement Property(JsonElement args, string name) =>
        args.ValueKind == JsonValueKind.Object && args.TryGetProperty(name, out var value) ? value : default;

    private static T Required<T>(JsonElement args, string name)
    {
        var value = Property(args, name);
        return value.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null
            ? throw new ArgumentException($"缺少参数 {name}。")
            : Read<T>(value);
    }

    private static T Read<T>(JsonElement value) => value.ValueKind == JsonValueKind.Undefined
        ? throw new ArgumentException("缺少请求参数。")
        : value.Deserialize<T>(ArkWeiJson.Options) ?? throw new ArgumentException("请求参数不能为空。");

    private static string? Text(JsonElement args, string name)
    {
        var value = Property(args, name);
        return value.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null ? null : Read<string>(value);
    }

    private static bool True(JsonElement args, string name)
    {
        var value = Property(args, name);
        return value.ValueKind != JsonValueKind.Undefined && Read<bool>(value);
    }

    private sealed class HostUpdateApplier(Action<bool> setInstallerGuard) : IUpdateApplier
    {
        private readonly UpdateApplier applier = new();

        public async Task ApplyAsync(string packagePath, string expectedSha256, InstallMode mode, CancellationToken token)
        {
            if (mode != InstallMode.Installed)
            {
                await applier.ApplyAsync(packagePath, expectedSha256, mode, token);
                return;
            }

            setInstallerGuard(false);
            try { await applier.ApplyAsync(packagePath, expectedSha256, mode, token); }
            catch
            {
                setInstallerGuard(true);
                throw;
            }
        }
    }

    private sealed record SavedLive(StaticBoardState StaticState,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] ReplayRecord? Replay);
}
