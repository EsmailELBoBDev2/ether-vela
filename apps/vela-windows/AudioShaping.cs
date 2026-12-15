using System.Globalization;
using System.Text.Json;

namespace Vela.Windows;

/// <summary>Translates core's playback parameters to libavfilter for the native mpv player.</summary>
internal sealed record AudioShaping(double Dialogue, double Loudness, double Ceiling, AudioShaping.Compressor? Night, AudioShaping.LoudnessMeter? Meter)
{
    internal sealed record LoudnessMeter(double Target, double MaxGain, double AdjustmentSeconds, double Gate);
    internal sealed record Compressor(double Threshold, double Ratio, double Knee, double Makeup, double Attack, double Release);

    internal static AudioShaping? Read(JsonElement value)
    {
        if (value.ValueKind != JsonValueKind.Object) return null;
        static double Number(JsonElement obj, string field) =>
            obj.TryGetProperty(field, out var number) ? number.TryGetDoubleSafe() : 0;
        var night = value.TryGetProperty("compressor", out var compressor) && compressor.ValueKind == JsonValueKind.Object
            ? new Compressor(Number(compressor, "thresholdDB"), Number(compressor, "ratio"), Number(compressor, "kneeDB"),
                Number(compressor, "makeupGainDB"), Number(compressor, "attackMilliseconds"), Number(compressor, "releaseMilliseconds"))
            : null;
        var meter = value.TryGetProperty("loudnessMeter", out var raw) && raw.ValueKind == JsonValueKind.Object
            ? new LoudnessMeter(Number(raw, "targetLUFS"), Number(raw, "maxGainDB"), Number(raw, "adjustmentSeconds"), Number(raw, "absoluteGateLUFS"))
            : null;
        return new(Number(value, "dialogueGainDB"), Number(value, "loudnessGainDB"), Number(value, "limiterDB"), night, meter);
    }

    internal string Filters(int channels, string? layout)
    {
        var stages = new List<string>();
        if (Loudness != 0) stages.Add($"volume={Number(Loudness)}dB");
        if (Dialogue > 0 && channels == 2)
        {
            // Lift the correlated centre image and keep the difference signal unchanged.
            var mid = (Linear(Dialogue) - 1) / 2;
            var own = Number(1 + mid);
            var other = Number(mid);
            stages.Add($"pan=stereo|FL={own}*FL+{other}*FR|FR={own}*FR+{other}*FL");
        }
        else if (Dialogue > 0 && channels is 3 or >= 5 and <= 8 && layout != "2.1")
        {
            var output = layout switch
            {
                "3.0" or "5.0" or "5.0(side)" or "5.1" or "5.1(side)" or "6.1" or "7.1" or "7.1(wide)" => layout,
                _ => $"{channels}c"
            };
            var channelsMap = Enumerable.Range(0, channels).Select(channel =>
                channel == 2 ? $"c2={Number(Linear(Dialogue))}*c2" : $"c{channel}=c{channel}");
            stages.Add($"pan={output}|{string.Join('|', channelsMap)}");
        }
        if (Night is { } night)
        {
            stages.Add($"acompressor=threshold={Number(Linear(night.Threshold))}:ratio={Number(night.Ratio)}" +
                $":knee={Number(Linear(night.Knee))}:makeup={Number(Linear(night.Makeup))}:attack={Number(night.Attack)}" +
                $":release={Number(night.Release)}:link=maximum:detection=peak");
        }
        stages.Add($"alimiter=limit={Number(Linear(Ceiling))}:level=0:latency=1");
        var shaping = "lavfi=[" + string.Join(',', stages) + "]";
        return Meter == null ? shaping : "@vela-meter:lavfi=[ebur128=metadata=1:framelog=quiet],@vela-level:lavfi=[volume=1]," + shaping;
    }

    static double Linear(double db) => Math.Pow(10, db / 20);
    static string Number(double value) => value.ToString("0.########", CultureInfo.InvariantCulture);
}
