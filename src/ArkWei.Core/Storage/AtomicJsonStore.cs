using System.Text.Json;
using ArkWei.Core.Models;

namespace ArkWei.Core.Storage;

public sealed class AtomicJsonStore
{
    private static readonly object Sync = new();
    private static readonly JsonSerializerOptions FileOptions = new(ArkWeiJson.Options) { WriteIndented = true };

    public T Read<T>(string path, Func<T> fallback)
    {
        lock (Sync)
        {
            try
            {
                using var stream = File.OpenRead(path);
                return JsonSerializer.Deserialize<T>(stream, FileOptions)
                    ?? throw new JsonException("Expected a JSON value.");
            }
            catch (FileNotFoundException) { return fallback(); }
            catch (DirectoryNotFoundException) { return fallback(); }
            catch (JsonException)
            {
                var timestamp = DateTimeOffset.UtcNow;
                string backup;
                do
                {
                    var stamp = timestamp.ToString("yyyyMMddTHHmmssfffffffZ", System.Globalization.CultureInfo.InvariantCulture);
                    backup = $"{path}.corrupt.{stamp}.bak";
                    timestamp = timestamp.AddTicks(1);
                } while (File.Exists(backup));

                File.Move(path, backup);
                return fallback();
            }
        }
    }

    public void Write<T>(string path, T value)
    {
        lock (Sync)
        {
            path = Path.GetFullPath(path);
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            var temporaryPath = $"{path}.{Guid.NewGuid():N}.tmp";
            try
            {
                using (var stream = new FileStream(temporaryPath, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    JsonSerializer.Serialize(stream, value, FileOptions);
                    stream.Flush(flushToDisk: true);
                }
                File.Move(temporaryPath, path, overwrite: true);
            }
            finally
            {
                File.Delete(temporaryPath);
            }
        }
    }
}
