/*
  THE NEXT WAVE: performance list
  ---------------------------------
  This is the only file you edit to add a night.

  mediaBase: the web address of your video folder in Cloudflare R2,
             ending with a slash. Leave it "" to show the sample preview.

  To add a night, copy this block, paste it at the top of the events list,
  and fill it in. Keep the commas between blocks.

    {
      date: "2026-12-17",            // year-month-day
      title: "",                     // optional, like "Grand opening"
      sets: [
        { artist: "Artist Name", ig: "@handle", file: "2026-12-17/2026-12-17_Artist-Name_NextWave.mp4", length: "10:04", size: "1.9 GB" },
        { artist: "Next Artist", ig: "", file: "2026-12-17/2026-12-17_Next-Artist_NextWave.mp4", length: "9:58", size: "1.8 GB" }
      ]
    },

  Optional per set:
    poster:  "2026-12-17/artist-name.jpg"  a still image shown before play
    preview: "2026-12-17/artist-name-preview.mp4"  a smaller file to stream
             on the page (the Download button still saves "file")
*/

window.NEXT_WAVE = {
  mediaBase: "https://media.clydemarley.live/",

  events: [
    {
      date: "2026-12-03",
      title: "Grand opening",
      sets: [
        { artist: "Hip Hop Heavy", ig: "@hiphop_heavy", file: "Next Wave 12-3-26/Hip Hop Heavy.MOV", length: "2:10", size: "453 MB" },
        { artist: "Tommy Hines", ig: "@_tommyhines", file: "Next Wave 12-3-26/tommy hines - synced.mp4", length: "7:49", size: "1.55 GB" },
        { artist: "Gneiss Vibes", ig: "@gneissvibe", file: "Next Wave 12-3-26/Gneiss Vibes.MOV", length: "1:43", size: "353 MB" }
      ]
    }
  ]
};
