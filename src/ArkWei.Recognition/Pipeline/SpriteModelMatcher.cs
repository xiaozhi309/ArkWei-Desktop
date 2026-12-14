// SPDX-License-Identifier: Apache-2.0
// Adapted from LBEILC/StrongholdAssistant and bingyunhe/asp-assistant-arknights.
// Modified to run with ONNX Runtime and normalize ArkWei aliases.
using System.Text.Json;
using ArkWei.Core.Mapping;
using ArkWei.Recognition.Imaging;
using ArkWei.Recognition.Ocr;
using Microsoft.ML.OnnxRuntime;

namespace ArkWei.Recognition.Pipeline;

public sealed record SpriteCandidate(string Name, double Score);

public sealed record SpriteMatch(IReadOnlyList<SpriteCandidate> Candidates, double? Gap)
{
    public bool CanAutoFill => Gap >= SpriteMatcher.AutoFillGap;
}

/// <summary>小人模型概率与逐名字模板最高分融合；归一化已包含在 ONNX 图内。</summary>
public sealed class SpriteModelMatcher : IDisposable
{
    public const double ModelWeight = .1;
    // 与 StrongholdAssistant 保持一致的融合自动填入分差门槛。
    public const double AutoFillGap = .09622;

    private readonly InferenceSession session;
    private readonly string[] names;
    private readonly Dictionary<string, int[]> indices;
    private readonly double modelWeight;

    public SpriteModelMatcher(string directory, double modelWeight = ModelWeight)
        : this(Path.Combine(directory, "sprite-model.onnx"), Path.Combine(directory, "sprite-model-classes.json"), modelWeight) { }

    public SpriteModelMatcher(string modelPath, string classesPath, double modelWeight = ModelWeight)
    {
        this.modelWeight = modelWeight;
        names = JsonSerializer.Deserialize<string[]>(File.ReadAllText(classesPath))!
            .Select(OperatorAliasMapper.NormalizeName).ToArray();
        indices = names.Select((name, index) => (name, index))
            .GroupBy(p => p.name, StringComparer.Ordinal)
            .ToDictionary(g => g.Key, g => g.Select(p => p.index).ToArray(), StringComparer.Ordinal);
        session = OnnxPaddleOcrEngine.OpenSession(modelPath);
    }

    internal bool HasClass(string name) => indices.ContainsKey(OperatorAliasMapper.NormalizeName(name));

    private double Logit(float[] logits, string name)
    {
        var idx = indices[OperatorAliasMapper.NormalizeName(name)];
        if (idx.Length == 1) return logits[idx[0]];
        double best = double.NegativeInfinity;
        for (int i = 0; i < idx.Length; i++)
            if (logits[idx[i]] > best) best = logits[idx[i]];
        return best;
    }

    public float[] Predict(RgbaImage crop)
    {
        using var resized = crop.Width == 160 && crop.Height == 192 ? null : crop.Resize(160, 192);
        var target = resized ?? crop;
        // The exported model starts with Sub(mean) and Div(std), so supply RGB in [0, 1].
        var input = OnnxPaddleOcrEngine.Tensor(target, false, [0, 0, 0], [1, 1, 1]);
        using var output = session.Run([NamedOnnxValue.CreateFromTensor("image", input)]);
        var logits = output.First().AsTensor<float>().ToArray();
        if (logits.Length != names.Length) throw new InvalidDataException("小人模型类别数量与输出不匹配。");
        return logits;
    }

    public IReadOnlyList<SpriteCandidate> Match(RgbaImage crop, int topK = 5)
    {
        var logits = Predict(crop);
        double max = logits.Max();
        var weights = logits.Select(value => Math.Exp(value - max)).ToArray();
        double total = weights.Sum();
        return names.Select((name, index) => new SpriteCandidate(name, weights[index] / total))
            .GroupBy(candidate => candidate.Name, StringComparer.Ordinal)
            .Select(g => new SpriteCandidate(g.Key, g.Sum(c => c.Score)))
            .OrderByDescending(candidate => candidate.Score).Take(topK).ToArray();
    }

    internal IReadOnlyList<SpriteCandidate> LikelyOperators(RgbaImage crop)
    {
        var logits = Predict(crop);
        double max = logits.Max();
        double total = logits.Sum(v => Math.Exp(v - max));
        return indices.Select(p => new SpriteCandidate(p.Key, p.Value.Sum(i => Math.Exp(logits[i] - max)) / total))
            .Where(p => p.Score >= .2).OrderByDescending(p => p.Score).Take(2).ToArray();
    }

    public string[] Shortlist(float[] logits, IEnumerable<string> candidates, int count) =>
        candidates.Select(OperatorAliasMapper.NormalizeName).Where(HasClass).Distinct(StringComparer.Ordinal)
            .OrderByDescending(n => Logit(logits, n)).Take(count).ToArray();

    internal string[] TemplateCandidates(float[] logits, string[] eligible, int count = 4)
    {
        var normalized = eligible.Select(OperatorAliasMapper.NormalizeName).Distinct(StringComparer.Ordinal).ToArray();
        var first = Shortlist(logits, normalized, count);
        var firstSet = first.ToHashSet(StringComparer.Ordinal);
        // 与 StrongholdAssistant 保持一致：被浮签、箭头盖住时补比易混淆同阶外观。
        return first
            .Concat(normalized.Where(name => !HasClass(name)))
            .Concat(normalized.Where(name => name switch
            {
                "凯瑟琳" or "罗比菈塔" => firstSet.Contains("风絮"),
                "慕斯" => firstSet.Contains("陨星"),
                "砾" => firstSet.Contains("瑰盐"),
                "地灵" => firstSet.Contains("拜松") || firstSet.Contains("慕斯"),
                _ => false
            }))
            .Distinct(StringComparer.Ordinal).ToArray();
    }

    internal bool Confident(float[] logits, string[] eligible, string winner)
    {
        var normalized = eligible.Select(OperatorAliasMapper.NormalizeName).Distinct(StringComparer.Ordinal).ToArray();
        string normWinner = OperatorAliasMapper.NormalizeName(winner);
        if (normalized.Length <= 1 || !normalized.All(HasClass) || !HasClass(normWinner)) return false;
        double winnerLogit = Logit(logits, normWinner);
        return normalized.Sum(n => Math.Exp(Logit(logits, n) - winnerLogit)) <= 1d / .99;
    }

    internal bool StronglySupports(float[] logits, IReadOnlyList<SpriteCandidate> templates, string name)
    {
        string normName = OperatorAliasMapper.NormalizeName(name);
        if (!HasClass(normName) || templates.Any(c => !HasClass(c.Name))) return false;
        double winner = Logit(logits, normName);
        return templates.Sum(c => Math.Exp(Logit(logits, c.Name) - winner)) <= 1d / .9;
    }

    public SpriteCandidate[] Fuse(float[] logits, IReadOnlyList<SpriteCandidate> templates)
    {
        if (templates.Count == 0) return [];
        var probabilities = Probabilities(logits, templates);
        // 模型没有新干员类别时保留独立模板分，避免挤掉新模板。
        return templates.Select((c, i) => HasClass(c.Name)
            ? new SpriteCandidate(c.Name, (1 - modelWeight) * c.Score + modelWeight * probabilities[i])
            : c)
            .OrderByDescending(c => c.Score).ThenBy(c => c.Name, StringComparer.Ordinal).ToArray();
    }

    public double[] Probabilities(float[] logits, IReadOnlyList<SpriteCandidate> templates)
    {
        if (templates.Count == 0) return [];
        var known = templates.Where(c => HasClass(c.Name)).ToArray();
        if (known.Length == 0) return new double[templates.Count];
        double max = known.Max(c => Logit(logits, c.Name));
        var weights = templates.Select(c => HasClass(c.Name) ? Math.Exp(Logit(logits, c.Name) - max) : 0).ToArray();
        double sum = weights.Sum();
        return sum <= 0 ? new double[templates.Count] : weights.Select(w => w / sum).ToArray();
    }

    public void Dispose() => session.Dispose();
}
