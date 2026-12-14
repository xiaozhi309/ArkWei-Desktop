using ArkWei.Recognition.Imaging;

namespace ArkWei.Recognition.Pipeline;

public sealed class EliteBadgeDetector
{
    public bool IsElite(RgbaImage image, double badgeX, double badgeY, double scale = 1)
    {
        // Look for a contiguous gold rim in the tier badge, away from the interior glyph.
        int run = 0;
        for (int dx = -16; dx <= 16; dx++)
        {
            int x = (int)Math.Round(badgeX + dx * scale);
            bool gold = false;
            for (int dy = 14; dy <= 20; dy++)
            {
                var p = image.GetPixel(x, (int)Math.Round(badgeY + dy * scale));
                gold |= p.Red >= 170 && p.Green >= 105 && p.Red > p.Green + 12 && p.Green > p.Blue + 30;
            }

            run = gold ? run + 1 : 0;
            if (run >= 19) return true;
        }
        return false;
    }
}
