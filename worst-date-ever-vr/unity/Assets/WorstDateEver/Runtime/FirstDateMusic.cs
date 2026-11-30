using UnityEngine;

namespace WorstDateEver
{
    /// <summary>Small procedural venue loop so the Unity date has the same musical identity as WebXR.</summary>
    public sealed class FirstDateMusic : MonoBehaviour
    {
        private AudioSource source;
        private AudioClip clip;

        public void Play(string venueId)
        {
            clip = Build(venueId);
            source = gameObject.AddComponent<AudioSource>();
            source.clip = clip;
            source.loop = true;
            source.playOnAwake = false;
            source.spatialBlend = 0f;
            source.volume = .13f;
            source.Play();
        }

        private static AudioClip Build(string venueId)
        {
            var rate = 22050;
            var seconds = 8f;
            var count = Mathf.RoundToInt(rate * seconds);
            var samples = new float[count];
            var tempo = venueId switch { "sushi" => 72f, "bistro" => 92f, "bar" => 120f, _ => 104f };
            var root = venueId switch { "sushi" => 50, "bistro" => 48, "bar" => 45, _ => 48 };
            var scale = venueId == "sushi" ? new[] { 0, 3, 5, 7, 10, 12 }
                : venueId == "bar" ? new[] { 0, 3, 5, 7, 10, 12 }
                : new[] { 0, 2, 4, 7, 9, 12 };
            var chords = venueId == "bar"
                ? new[] { new[] { 0, 3, 7 }, new[] { 0, 5, 8 }, new[] { 3, 7, 10 }, new[] { 5, 8, 12 } }
                : venueId == "sushi"
                    ? new[] { new[] { 0, 3, 7 }, new[] { 5, 8, 12 }, new[] { 3, 7, 10 }, new[] { 0, 3, 7 } }
                    : new[] { new[] { 0, 4, 7 }, new[] { 5, 9, 12 }, new[] { 7, 11, 14 }, new[] { 0, 4, 7 } };
            var step = 60f / tempo / 2f;
            var steps = Mathf.FloorToInt(seconds / step);
            var random = new System.Random(17);
            var noise = 0f;
            for (var i = 0; i < steps; i++)
            {
                var at = i * step;
                var bar = i / 16 % chords.Length;
                var note = scale[i % scale.Length] + root + (i / 32 % 2 == 0 ? 12 : 0);
                if (i % 4 == 0) Add(samples, rate, at, 1.4f, Midi(root + chords[bar][0] - 12), .09f, false);
                if (i % 2 == 0) Add(samples, rate, at, .35f, Midi(note), .045f, venueId == "sushi" || venueId == "bistro");
                if (i % 8 == 0) Add(samples, rate, at, .9f, Midi(root + chords[bar][1]), .025f, true);
                if (i % 4 == 0)
                {
                    noise = (float)random.NextDouble() * 2f - 1f;
                    AddNoise(samples, rate, at, .035f, noise * .05f, venueId == "bar" ? .7f : .4f);
                }
            }
            var clip = AudioClip.Create("Venue loop " + venueId, count, 1, rate, false);
            clip.SetData(samples, 0);
            return clip;
        }

        private static float Midi(int note) => 440f * Mathf.Pow(2f, (note - 69) / 12f);

        private static void Add(float[] data, int rate, float start, float duration, float frequency,
            float volume, bool pluck)
        {
            var first = Mathf.RoundToInt(start * rate);
            var length = Mathf.RoundToInt(duration * rate);
            for (var i = 0; i < length && first + i < data.Length; i++)
            {
                var t = i / (float)rate;
                var envelope = Mathf.Exp(-t * (pluck ? 7f : 2.4f));
                data[first + i] += Mathf.Sin(2f * Mathf.PI * frequency * t) * volume * envelope;
                data[first + i] += Mathf.Sin(2f * Mathf.PI * frequency * 2f * t) * volume * envelope * .16f;
            }
        }

        private static void AddNoise(float[] data, int rate, float start, float duration, float sample, float volume)
        {
            var first = Mathf.RoundToInt(start * rate);
            var length = Mathf.RoundToInt(duration * rate);
            for (var i = 0; i < length && first + i < data.Length; i++)
                data[first + i] += sample * volume * Mathf.Exp(-i / (float)length * 8f);
        }

        private void OnDestroy()
        {
            if (source) source.Stop();
            if (clip) Destroy(clip);
        }
    }
}
