using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;

/// Offline frame exporter for the JadeCursor sprite-companion atlas (built for cursor-butler).
/// Renders deterministic stills of every built-in character through Still.Image and saves PNG frames.
static class Exporter
{
    static readonly string[] Ids = { "midnight", "marmalade", "tuxedo", "calico", "siamese", "smoke", "fox", "bunny", "bear", "puppy", "santa" };

    public static void Run(string outDir)
    {
        var clips = new (string name, Act act, float heading, int frames, float span, bool oneshot)[]
        {
            ("idle", Act.idle, -2.3f, 12, 1.2f, false),
            ("moveR", Act.run, -0.85f, 10, 1f / 2.6f, false),
            ("moveL", Act.run, -2.3f, 10, 1f / 2.6f, false),
            ("sit", Act.sit, -2.3f, 10, 1.3f, false),
            ("sleep", Act.sleep, -2.3f, 8, 1.8f, false),
            ("clickL", Act.leftPaw, -2.3f, 10, 0.42f, true),
            ("clickR", Act.rightPaw, -2.3f, 10, 0.42f, true),
            ("clickM", Act.bothPaws, -2.3f, 12, 0.50f, true),
            ("stretch", Act.stretch, -2.3f, 12, 1.3f, true),
            ("purr", Act.purr, -2.3f, 10, 1.2f, true),
            ("roll", Act.roll, -2.3f, 10, 1.2f, true),
            ("drag", Act.drag, -2.3f, 8, 0.8f, false),
            ("fall", Act.fall, -2.3f, 10, 1.0f, true),
        };
        float scale = 1.25f;
        var crop = Still.Whole;
        foreach (var id in Ids)
        {
            Style style = null;
            foreach (var s in Style.Builtins) if (s.id == id) { style = s; break; }
            if (style == null) continue;
            string dir = Path.Combine(outDir, id);
            Directory.CreateDirectory(dir);
            foreach (var c in clips)
            {
                for (int i = 0; i < c.frames; i++)
                {
                    float t = c.oneshot ? c.span * i / Math.Max(1, c.frames - 1) : c.span * i / c.frames;
                    using (var bmp = Still.Image(style, c.act, t, c.heading, scale, crop, 0, false))
                    {
                        bmp.Save(Path.Combine(dir, c.name + "_" + i.ToString("00") + ".png"), ImageFormat.Png);
                    }
                }
            }
            Console.WriteLine("exported " + id);
        }
    }
}
