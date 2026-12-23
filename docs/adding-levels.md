# Adding shifts and locations

New levels land on the same difficulty curve as the old ones without editing any formula. You write who comes to dinner and what the goal is. Extra guests, star goals, Hard and Mastery follow from the location's place on the map. Two checks then say whether the result is fair:

| Check | How to run it | What it does |
| --- | --- | --- |
| Curve and repeats | `npm run test:unit` | Reads every level. Fails when a location is easier than the one before, too big a step, spiky, or a copy, and says what to change. |
| Simulated players | `npm run balance` | Weak, average and strong players work through the shifts with no upgrades, the usual ones and all of them. |

## Add or change a shift

1. Edit the shift's row in `src/data/roadTrip.ts` (or `dinerShifts` in `src/data/chapters.ts` for the first location). A row is the name, the kind of goal, its target and the guest list, one letter per group. The letters are listed at the top of `chapters.ts`: `B` is a large group, `F` wants two coffees, `V` is the critic.
2. Don't write star goals. `levelGoals` in `src/data/difficulty.ts` works them out from the guest list. Shifts 1 to 5 of the first location are the exception and are set by hand in `src/data/levels.ts`.
3. Run `npm run test:unit`, then `npm run balance -- lagoon_luau --shifts 12 --mode both` with your own location and shift.

Never change the id of a shift that players have finished. Their stars are stored under it. Changing its goals is safe, since earned stars stay.

## Add a location

1. Add its id to `VenueId` in `src/types`. `npm run typecheck` then lists every table that needs an entry: name, menu, floor plan, art, critic and Endless.
2. Give it the next `orderIndex` in `VENUES` and put it last in `VENUE_LIST` (`src/data/levels.ts`). The order sets how hard it is.
3. Add it to `ALL_VENUES` in `src/data/upgrades.ts` (and to `availableVenues` of the snack counter), so its upgrades can be bought.
4. Give it one thing no other location has in `src/data/roomFeatures.ts`.
5. Give it at least one guest of its own, with the location as `debutVenue`. Guests never appear before their home is open.
6. Write its shifts in `src/data/roadTrip.ts`. Put breathers after the critic's nights, and change the order of the goals from the other locations.
7. Run `npm run test:unit`. A message such as this one tells you the number to use:

   > Skyline Supper Club: shifts 11 and up are 7% too easy. Multiply its second number in LOCATION_PATIENCE (difficulty.ts, 1 if missing) by 1.08, or change its guests.

   Prefer changing guests when it is off by more than 15%. Patience can't make a dull shift interesting.
8. Run `npm run balance -- your_location --mode both`, then have a person play shifts 1, 10, 20 and 30.

`tests/unit/balance.test.ts` builds a made-up seventh location this way, and is a working example.

## Where the numbers live

- `scripts/balance/curve.ts`: the target curve (`targetPressure`) and how far a level may be from it (`ALLOWED`).
- `scripts/balance/kit.ts`: what a player is assumed to own at each point. A player earns about 520 coins a shift, spends 65% on this location's upgrades and 25% on clothes, and never pays real money or doubles their tips.
- `scripts/balance/pressure.ts`: how hard a shift presses on that player.
- `src/data/difficulty.ts`: the rules the game itself uses: star goals, Hard, faster arrivals and extra patience after losses.
- `TOP_STEP` in the same file: locations stop getting harder after the ninth, because the best upgrades run out too.

## Rules worth keeping

- An upgrade or a piece of clothing may raise the two and three star goals or bring guests sooner, but always by less than it helps. The score needed to win never moves.
- After two losses on a Story shift guests wait longer, until it is won. Nobody should be stuck, or need to pay.
- Mastery and the weekly special set their own terms whatever the player owns.

## What the simulated players can't tell you

They never get bored, misread the screen or enjoy a joke. They show that a shift can be won and how it compares with others, not that it is fun. `npm run balance` ends with a pass or fail for each line; with the default four runs a shift, treat a miss of two or three points as noise and rerun with `--seeds 10`. The limits are for a whole location. With one or two shifts, look mainly at the wins, since some shifts are meant to be stingier with three stars.
