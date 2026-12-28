/*
  THE NEXT WAVE: performance list
  ---------------------------------
  The sets page reads this file, plus nights.js in the media bucket if the
  broadcast desk has published one (a night there replaces the same date here,
  and its downloads close keepDays after the show).

  mediaBase: the web address of the video bucket, ending with a slash.
  youtube:   where archived sets live once their files come down.

  To add a night by hand, copy a block into events:
    {
      date: "2027-01-07",          // year-month-day
      title: "",                   // optional, like "Grand opening"
      downloadsUntil: "",          // optional, like "2027-01-14T20:00:00-05:00"
      sets: [
        { artist: "Artist Name", ig: "@handle", parts: ["folder/file_part1of2.mp4", "folder/file_part2of2.mp4"] },
        { artist: "Next Artist", ig: "", file: "folder/next-artist.mp4" }
      ]
    },

  When a night's files are gone from the bucket, set archived: true and the
  page lists those sets with a YouTube link instead.

  Optional per set: poster (a still shown before play), length, youtube.
*/

window.NEXT_WAVE = {
  mediaBase: "https://media.clydemarley.live/",
  youtube: "https://www.youtube.com/@NextWaveOpenMic",
  keepDays: 7,
  thumbAt: 10,        // second of each video shown before it plays (per set: thumbAt)

  events: [
    {
      date: "2026-12-17",
      title: "Episode 2",
      sets: [
        { artist: "Liym Capital", ig: "@liym.capital", parts: [1,2,3,4,5,6].map(n => `episode 2/2026-12-17_Liym-Capital_NextWave_part${n}of6.mp4`) },
        { artist: "Dre Streetz", ig: "@_1drestreetz", parts: [1,2,3,4].map(n => `episode 2/2026-12-17_Dre-Streetz_NextWave_part${n}of4.mp4`) },
        { artist: "El Tae Retro", ig: "@eltae_retro", parts: [1,2,3].map(n => `episode 2/2026-12-17_El-Tae-Retro_NextWave_part${n}of3.mp4`) },
        { artist: "Nando Smoove", ig: "@Nando_Smoove", parts: [1,2,3].map(n => `episode 2/2026-12-17_Nando-Smoove_NextWave_part${n}of3.mp4`) },
        { artist: "Chico Bailey", ig: "@chicobaileyfunny", parts: [1,2].map(n => `episode 2/2026-12-17_Chico-Bailey_NextWave_part${n}of2.mp4`) },
        { artist: "Ck Da Legand", ig: "@ckdalegand", parts: [1,2].map(n => `episode 2/2026-12-17_Ck-Da-Legand_NextWave_part${n}of2.mp4`) },
        { artist: "Tommy Hines", ig: "@_tommyhines", parts: [1,2].map(n => `episode 2/2026-12-17_Tommy-Hines_NextWave_part${n}of2.mp4`) }
      ]
    },
    {
      date: "2026-12-03",
      title: "Grand opening",
      archived: true,
      sets: [
        { artist: "Hip Hop Heavy", ig: "@hiphop_heavy" },
        { artist: "Tommy Hines", ig: "@_tommyhines" },
        { artist: "Gneiss Vibes", ig: "@gneissvibe" }
      ]
    }
  ]
};
