# Crash reports and play numbers

The game sends crashes and shift results home by itself, from the website and the Android app. See them at **https://dizzys-diner.vercel.app/#home-base**.

## Turn on your view, once

1. Open the page above and sign in with your own Google account. It shows your account ID.
2. In Vercel, open the project's **Settings > Environment Variables** and add `OWNER_USER_ID` with that ID, for Production. Redeploy.

Everyone else who opens the page is refused by the server. Moving to a production Clerk instance gives you a new ID, so do this again then.

## What arrives

| Kind | When |
| --- | --- |
| Error, background error | Something in the code failed, even if the player didn't notice |
| Screen failed to draw | The player saw "Order dropped!" with a button back to the diner |
| Game closed by itself | The game was on screen and vanished, usually because the phone ran out of memory |
| Froze | Nothing moved for over 3 seconds |
| Store or video problem | Google's purchase or video code reported an error |

Each kind of problem is one entry with a count, the newest phone it happened on, where in the game, and the last 15 steps. Shifts are running totals: finished, won, stars, left early, walkouts and frames a second.

A new problem also appears in Vercel's runtime errors as `[player error]`. Google Play Console adds crashes in the Android part of the app under **Quality > Android vitals**, with nothing to set up, along with installs and how many players come back.

## Limits worth knowing

- Reports have no player ID, so they can't say how many different people played. Play Console can, for Android.
- An error sent twice on a bad connection counts twice. Shifts never do, but one can go missing if the phone loses its connection as the game closes.
- Anyone can post to the address, so a flood is limited per sender and per day. Treat odd numbers with care.
- Code positions in a report are for the finished build. Check out the commit that was live, run `npx vite build --sourcemap`, and look the position up in the map file. The version in the report is the end of the `index-….js` file name.

The code is `src/reports/`, `api/report.ts` and `src/ui/screens/HomeBase.tsx`. Changing what is sent means updating `public/privacy.html` and the Data safety answers in `docs/play-store.md` too.
