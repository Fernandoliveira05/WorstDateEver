using System;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEngine;

namespace WorstDateEver
{
    public static class VerifyFirstDate
    {
        [Serializable] private sealed class Cases { public Fixture[] fixtures; }
        [Serializable] private sealed class Fixture
        {
            public string matchId, choice, expectedVenue, expectedEvent, expectedOutcome;
            public int seed, turns;
            public FirstDateStory.Delta expectedRelationship;
        }

        [MenuItem("Worst Date Ever/Verify First Date Fixtures")]
        public static void Run()
        {
            var path = Path.Combine(Application.dataPath, "../../content/shared/first-date-fixtures.json");
            var fixtures = JsonUtility.FromJson<Cases>(File.ReadAllText(path)).fixtures;
            foreach (var fixture in fixtures)
            {
                var handoff = new FirstDateStory.Handoff { avatarGender = "female", preference = "all",
                    matchId = fixture.matchId, substance = "none" };
                var story = new FirstDateStory(handoff, fixture.seed);
                story.Tick(7.5f);
                var requiredTurns = fixture.turns > 0 ? fixture.turns : 3;
                for (int i = 0; i < requiredTurns; i++)
                {
                    if (!story.Choose(fixture.choice)) throw new InvalidOperationException("Missing dialogue choice: " + fixture.matchId);
                    story.Tick(5.6f);
                }
                if (!string.IsNullOrEmpty(fixture.expectedEvent))
                {
                    while (story.BeatPhase != "choice_window" && story.Time < 240) story.Tick(1f);
                    if (story.BeatPhase != "choice_window") throw new InvalidOperationException("Missing date event: " + fixture.matchId);
                    story.Choose(story.Options().First().id);
                    story.Tick(5.6f);
                }
                if (!story.Choose("finish")) throw new InvalidOperationException("Missing bill option: " + fixture.matchId);
                story.Tick(4.6f);
                var state = story.State;
                var matches = state.phase == "completed" && state.venueId == fixture.expectedVenue &&
                    (state.completedEventIds.SingleOrDefault() ?? "") == (fixture.expectedEvent ?? "") && story.Outcome == fixture.expectedOutcome &&
                    JsonUtility.ToJson(state.relationship) == JsonUtility.ToJson(fixture.expectedRelationship);
                if (!matches) throw new InvalidOperationException("First-date fixture drift: " + fixture.matchId);
            }
            Debug.Log($"First Date: {fixtures.Length} shared conformance fixtures passed.");
        }
    }
}
