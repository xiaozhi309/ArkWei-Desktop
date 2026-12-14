using System.Text;
using ArkWei.Recognition.Imaging;
using Microsoft.ML.OnnxRuntime;
using Microsoft.ML.OnnxRuntime.Tensors;

namespace ArkWei.Recognition.Ocr;

public sealed class OnnxPaddleOcrEngine : IOcrEngine, IDisposable
{
    private static readonly float[] Mean = [.485f, .456f, .406f];
    private static readonly float[] Std = [.229f, .224f, .225f];
    private static readonly (string From, string To)[] GlyphReplacements =
    [
        ("榭", "谢"),
        ("薩", "萨"),
    ];
    private readonly InferenceSession detection;
    private readonly InferenceSession recognition;
    private readonly string[] vocabulary;

    public OnnxPaddleOcrEngine(string directory)
    {
        vocabulary = [.. File.ReadAllLines(Path.Combine(directory, "keys.txt")), " "];
        detection = OpenSession(Path.Combine(directory, "det.onnx"));
        try { recognition = OpenSession(Path.Combine(directory, "rec.onnx")); }
        catch { detection.Dispose(); throw; }
    }

    internal static InferenceSession OpenSession(string path)
    {
        using var options = new SessionOptions { IntraOpNumThreads = 2, InterOpNumThreads = 1 };
        return new InferenceSession(File.ReadAllBytes(path), options);
    }

    internal static DenseTensor<float> Tensor(RgbaImage image, bool bgr, float[] mean, float[] std, int paddedWidth = 0)
    {
        int width = paddedWidth == 0 ? image.Width : paddedWidth;
        int height = image.Height;
        int plane = width * height;
        var tensor = new DenseTensor<float>(new[] { 1, 3, height, width });
        var output = tensor.Buffer.Span;
        var pixels = image.Pixels;
        for (int channel = 0; channel < 3; channel++)
        {
            int offset = bgr ? channel : 2 - channel;
            for (int y = 0; y < height; y++)
                for (int x = 0; x < image.Width; x++)
                    output[channel * plane + y * width + x] =
                        (pixels[(y * image.Width + x) * 4 + offset] / 255f - mean[channel]) / std[channel];
        }
        return tensor;
    }

    public OcrResult RecognizeLine(RgbaImage crop)
    {
        int width = Math.Clamp((int)Math.Ceiling(crop.Width * 48d / crop.Height), 1, 1600);
        using var resized = crop.Resize(width, 48);
        var input = Tensor(resized, true, [.5f, .5f, .5f], [.5f, .5f, .5f], Math.Max(32, (width + 7) / 8 * 8));
        using var output = recognition.Run([NamedOnnxValue.CreateFromTensor("x", input)]);
        var prediction = output.First().AsTensor<float>();
        int classes = prediction.Dimensions[2], steps = prediction.Dimensions[1];
        var values = prediction.ToArray();
        var text = new StringBuilder();
        double confidence = 0;
        int previous = 0, count = 0;
        for (int t = 0; t < steps; t++)
        {
            var row = values.AsSpan(t * classes, classes);
            int best = 0;
            for (int j = 1; j < classes; j++)
                if (row[j] > row[best]) best = j;
            if (best != 0 && best != previous && best <= vocabulary.Length)
            {
                text.Append(vocabulary[best - 1]);
                confidence += row[best];
                count++;
            }
            previous = best;
        }
        string decoded = text.ToString().Trim();
        foreach (var (from, to) in GlyphReplacements)
            decoded = decoded.Replace(from, to, StringComparison.Ordinal);
        return new(decoded, count == 0 ? 0 : Math.Clamp(confidence / count, 0, 1),
            new(0, 0, crop.Width, crop.Height));
    }

    public IReadOnlyList<OcrResult> Recognize(RgbaImage image)
    {
        double scale = Math.Min(2, 960d / Math.Max(image.Width, image.Height));
        int width = Math.Max(32, (int)Math.Round(image.Width * scale / 32) * 32);
        int height = Math.Max(32, (int)Math.Round(image.Height * scale / 32) * 32);
        using var resized = image.Resize(width, height);
        using var output = detection.Run([NamedOnnxValue.CreateFromTensor("x", Tensor(resized, true, Mean, Std))]);
        var probability = output.First().AsTensor<float>();
        int mapWidth = probability.Dimensions[3], mapHeight = probability.Dimensions[2];
        var boxes = DetectBoxes(probability.ToArray(), mapWidth, mapHeight);
        var results = new List<OcrResult>();
        foreach (var box in boxes.OrderBy(b => b.Y).ThenBy(b => b.X))
        {
            int x = box.X * image.Width / mapWidth, y = box.Y * image.Height / mapHeight;
            int right = (int)Math.Ceiling((box.X + box.Width) * (double)image.Width / mapWidth);
            int bottom = (int)Math.Ceiling((box.Y + box.Height) * (double)image.Height / mapHeight);
            using var crop = image.Crop(x, y, right - x, bottom - y);
            var line = RecognizeLine(crop);
            if (line.Text.Length > 0)
                results.Add(line with { Box = new(x, y, crop.Width, crop.Height) });
        }
        return results;
    }

    private static List<TextBox> DetectBoxes(float[] map, int width, int height)
    {
        var seen = new bool[map.Length];
        var pending = new Queue<int>();
        var boxes = new List<TextBox>();
        for (int i = 0; i < map.Length; i++)
        {
            if (seen[i] || map[i] < .3f) continue;
            pending.Enqueue(i);
            seen[i] = true;
            int left = i % width, right = left, top = i / width, bottom = top, count = 0;
            double score = 0;
            while (pending.TryDequeue(out int p))
            {
                int x = p % width, y = p / width;
                left = Math.Min(left, x);
                right = Math.Max(right, x);
                top = Math.Min(top, y);
                bottom = Math.Max(bottom, y);
                score += map[p];
                count++;
                if (x > 0) Visit(p - 1);
                if (x + 1 < width) Visit(p + 1);
                if (y > 0) Visit(p - width);
                if (y + 1 < height) Visit(p + width);
            }
            int w = right - left + 1, h = bottom - top + 1;
            if (count < 8 || w < 3 || h < 3 || score / count < .55) continue;
            int pad = Math.Max(1, (int)Math.Round(.75 * w * h / (w + h)));
            int x0 = Math.Max(0, left - pad), y0 = Math.Max(0, top - pad);
            boxes.Add(new(x0, y0, Math.Min(width, right + pad + 1) - x0, Math.Min(height, bottom + pad + 1) - y0));
        }
        return boxes;

        void Visit(int index)
        {
            if (seen[index] || map[index] < .3f) return;
            seen[index] = true;
            pending.Enqueue(index);
        }
    }

    public void Dispose()
    {
        recognition.Dispose();
        detection.Dispose();
    }
}
