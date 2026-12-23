# Launching Dizzys Diner on Google Play

What is finished, what only the owner can do, and what to type into each form. Checked against Google's pages on December 22, 2026.

## Not proven yet

- The app builds with Google's real purchase, ad and consent libraries, but has not run on a phone. The phone checks at the end of this page are still needed.
- The browser tests act out Google's side: buying, slow payments, failed deliveries, restoring and videos. No real purchase or ad has run.

## The order to do things in

1. **Open a [Play Console developer account](https://play.google.com/console/signup).** It costs $25 once and needs ID. A *personal* account made after November 13, 2023 must run a [closed test with at least 12 testers for 14 days in a row](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en) before launch. An *organization* account skips that, but needs a registered business and a D-U-N-S number. Start finding testers now. This is the longest wait.
2. **Set up a payments profile** in Play Console, or nothing can be sold.
3. **Move sign-in to production.** Google sign-in still uses Clerk's development mode, which is for testing. Clerk's production mode needs a domain you own. Follow [clerk-production.md](clerk-production.md). You can also launch without sign-in and add it in an update.
4. **Put the new server code live** before anyone installs the new app. The server that is live today drops the new looks, purchases, 2x Tips and chests from cloud saves, and cannot delete accounts.
5. **Make an upload key** and build (see below).
6. **Create the app** in Play Console with the ID `com.mrleefy.dizzysdiner`. The ID can never change after the first upload, so be sure of it.
7. **Add the products** from the table below, then activate each one.
8. **Create an [AdMob](https://admob.google.com) app and one *Rewarded* ad unit.** Under Privacy & messaging, publish the European consent message and the US states message. Put both IDs in `android/gradle.properties`. Skip this to launch without videos.
9. **Fill in the listing** from [store/listing.md](../store/listing.md) and the forms from the answers below.
10. **Test on a real phone** through the internal testing track. The checklist is at the end.
11. **Closed test, then production.** Release to a few percent of players first and watch Android vitals before going wider.

## Products to create

In Play Console: **Monetize with Play > Products > One-time products**. IDs must match exactly. The game shows whatever price you set, in each player's own currency. Prices here are suggestions.

| Product ID | Name | Suggested price | Kind |
|---|---|---|---|
| `coins_1000` | Tip Jar: 1,000 coins | $0.99 | Used up |
| `coins_3500` | Full Till: 3,500 coins | $2.99 | Used up |
| `coins_10000` | Diner Safe: 10,000 coins | $5.99 | Used up |
| `starter_pack` | Starter Pack: 1,200 coins and the Cloud Nine wings | $1.99 | Kept |
| `hair_sunset` | Sunset Sorbet hair | $2.99 | Kept |
| `hair_galaxy` | Stardust hair | $2.99 | Kept |
| `trail_rainbow` | Rainbow Rush trail | $2.99 | Kept |
| `trail_comet` | Comet Tail trail | $2.99 | Kept |
| `wings_fairy` | Pixie Glow wings | $3.99 | Kept |
| `wings_phoenix` | Phoenix wings | $3.99 | Kept |
| `gown_galaxy` | Galaxy Gown | $3.99 | Kept |
| `gown_gold` | Golden Gala gown | $3.99 | Kept |
| `gown_sweetheart` | Sweetheart Ball gown (February) | $3.99 | Kept |
| `trail_fireworks` | Grand Finale trail (July) | $2.99 | Kept |
| `wings_bat` | Midnight Flight wings (October) | $3.99 | Kept |
| `wings_frost` | Snow Queen wings (December) | $3.99 | Kept |
| `legendary_collection` | The 8-look legendary collection | $14.99 | Kept |
| `tips_2x` | 2x Tips: every shift pays its coins twice, for good | $7.99 | Kept |
| `vip_pack` | 2x Tips and the 4-piece Headliner set | $9.99 | Kept |
| `vip_outfit` | The 4-piece Headliner set (for players who already have 2x Tips) | $4.99 | Kept |

Leave multi-quantity off. The game delivers one of each product per purchase.

**Starter pack.** "Kept" is what makes it one per player, because Google will not sell a kept product to the same account twice. The game stops offering it once it is bought, or once the player owns the Cloud Nine wings. The wings cost 2,000 coins in the game, so nothing in the pack is out of reach for someone who never pays. Describe it in Play Console exactly as in the table.

**The collection** is the eight legendary looks sold all year, and none of the monthly ones. The game works out "X% less than buying them one at a time" from your live prices and what the player already owns. It says nothing when there is no saving, so never write a saving into the product description.

**2x Tips and the Headliner set.** Buying either is for good. Say in each product description that it adds coins only, and that it never changes score or stars.

- The set is Center Stage (gown, +10%), Neon Encore (wings, +5%), Platinum Hit (hair, +5%) and On the Record (trail, +5%). Each piece adds that share of a shift's normal coins while it is worn. All four add 25%.
- Bonuses are added up from the normal coins and never multiply each other: 180 coins becomes 180 + 180 for 2x + 45 for the full set = 405. Each line rounds up to a whole coin. The weekly prize, daily gift, chest coins and coin packs are not doubled.
- The set is sold only this way. It is not in chests, the collection or the coin shop. It is the one deliberate exception to "everything can be earned", and the store says so before anyone pays.
- The game shows `vip_outfit` only to someone who has 2x Tips, and hides `tips_2x` and `vip_pack` from them, so nobody pays for 2x twice. Keep all three active in Play Console.
- 2x owners don't see the results-screen video, because 2x and the video together would make 4x. The boost, chest and daily gift videos stay.

**Refunds.** The game never takes back a kept product, whichever it is. After a refund in Play Console it stops appearing in Google's list, but a save that already has it keeps it. That is true of the looks and the starter pack too. Taking purchases back needs a server that checks with Google, listed near the end of this page.

**Coin packs.** If a pack's amount ever changes, give it a new product ID and add the new amount to `RECEIPT_COINS` in both `src/data/products.ts` and `api/save.ts`. Never remove an old amount. Put the server live first, or cloud saves lose the receipt.

### Monthly looks

One look is featured each month, the same every year. Four are sold only in their own month: they come back every year, and stay with the player for good once bought. The store says both. The other months feature a look that is sold all year.

| Month | Look | Month | Look |
|---|---|---|---|
| January | Stardust | July | **Grand Finale** |
| February | **Sweetheart Ball** | August | Phoenix |
| March | Pixie Glow | September | Comet Tail |
| April | Rainbow Rush | October | **Midnight Flight** |
| May | Golden Gala | November | Galaxy Gown |
| June | Sunset Sorbet | December | **Snow Queen** |

Bold looks are sold only that month. Keep all four products active all year in Play Console, or a slow payment or a restore could fail. The game decides when to show them, using the date on the player's phone.

To add one: draw it, list it in `src/data/styles.ts` with `monthly()`, put its ID in its month in `src/data/monthly.ts`, and create the product. Don't move a look to another month once it has been sold with a promise to return.

Google keeps about 15% in the US, UK and Europe with the [2026 fees](https://developer.android.com/blog/posts/expanded-billing-choice-and-lower-fees-on-google-play): 10% on your first $1 million a year, plus 5% for Play Billing.

## Rules the game follows

- Everything on sale says what it is. Nothing on sale is random.
- **Chests hold random prizes and are never sold,** for money or for coins, because coins can be bought. The same goes for keys, extra chests and better odds. Google's [loot box rules](https://support.google.com/googleplay/android-developer/answer/9858738?hl=en) cover random items from a purchase. The game shows the odds anyway. If a chest is ever sold, those rules apply, and so do loot box laws in some countries.
- Looks never change a shift's score, stars or goals. The Headliner set and 2x Tips add coins, only after the shift is scored. Coins do buy upgrades, so a buyer gets those sooner, but every shift can be won without paying. Legendary looks sold all year can be bought with money or found in chests. Monthly ones are only sold in their month. All the others are bought with coins, and the grandest cost up to 50,000 as goals for months of play.
- There are no countdowns, crossed-out prices or "only today" messages.
- Videos only start from a button that names the reward. There are at most 8 a day, and one adds at most 300 coins. The button shows the exact number, worked out from normal coins. One a day can bring a chest instead.
- Google's consent form appears the first time a player asks for a video, not at launch.
- Ads use Google's teen privacy treatment, a PG rating limit and no location collection. Looser settings may earn more. Take advice on the law before changing them.
- Starting over never removes something a player paid for.
- Purchases are delivered from Google's own list. One cut off by a bad connection arrives at the next launch.

### How chests work

- Every 5 won shifts bring a chest. An Endless run that reaches its goal counts as a win. One more a day can come from a video, inside the 8-a-day limit.
- The odds in a new player's chest: common 20%, uncommon 18%, rare 15%, epic 6%, legendary 1%, 300 coins 40%. Each look in a tier is equally likely. A tier with nothing left gives its share to coins. The chest screen shows the player's real odds, worked out by the same code that picks the prize.
- The first legendary look comes by the 40th chest at the latest, and each one after that within 25 more. The screen counts down the chests. Nothing a player buys moves that count or raises the chance of a better tier.
- Never a look the player owns, never a monthly look, and never one that costs 24,000 coins or more.
- Google's [rules for reward videos](https://support.google.com/admob/answer/7313578?hl=en) allow a random reward if the odds and every possible prize are easy to see first, and players know whether they could get nothing. The video button sits beside the odds, "See every look" lists the prizes, and a chest is never empty. Keep those together.
- The rules are in `src/data/chest.ts`. `api/save.ts` has its own copy of how two devices add up, so change both.

## Make the upload key

The easy way is one script. It asks you to pick a password, then makes both files for you:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\make-upload-key.ps1
```

Or do it by hand:

Do this yourself and keep the password in a password manager. From the project folder, in PowerShell:

```powershell
keytool -genkeypair -v -keystore android\upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
```

Create `android/keystore.properties`. Git ignores both files.

```properties
storeFile=upload.jks
storePassword=YOUR PASSWORD
keyAlias=upload
keyPassword=YOUR PASSWORD
```

Back up `upload.jks` somewhere safe. Turn on Play App Signing when asked, so a lost upload key can be replaced.

## Build the file to upload

```powershell
npm run android:sync
.\android\gradlew.bat -p android :app:bundleRelease "-PplayVersionCode=100" "-PplayVersionName=1.2.0"
```

Raise the version code for every upload. The file is `android/app/build/outputs/bundle/release/app-release.aab`. Debug builds always show Google's sample ads. Never tap real ads in your own app, because AdMob can close the account for it.

## Answers for the forms

These match the code as it stands. You are the one who confirms them to Google.

**App access:** everything can be played without signing in.

**Ads:** yes, the app contains ads. **Advertising ID:** yes, for advertising, analytics and fraud prevention.

**Target audience:** 13–15, 16–17 and 18+. The art is colorful, so Google may ask whether the listing could appeal to children. Answer honestly. Google can [ask for changes](https://support.google.com/googleplay/android-developer/answer/9867159?hl=en) if it thinks the listing is aimed at under-13s. Choosing under-13 ages would bring in the [Families rules](https://support.google.com/googleplay/android-developer/answer/9893335?hl=en) and different ad settings.

**Content rating questionnaire:** a game. Slapstick mischief with no injuries, blood, fear, nudity, swearing, drugs or gambling. Players cannot talk to each other. It has digital purchases, two of which permanently raise the coins a shift pays. If a question asks about random items, read whether it means *bought* ones. Nothing random can be bought, with money or with coins that money can buy. If it asks whether the game has random rewards at all, the answer is yes: chests earned by playing or by watching a video, with the odds shown. It does not share a player's location with other players.

**Data safety**

| Question | Answer |
|---|---|
| Collects or shares data | Yes |
| Encrypted in transit | Yes |
| Players can ask for deletion | Yes: https://dizzys-diner.vercel.app/delete-account.html |

| Data | From | Collected | Shared | Required | Why |
|---|---|---|---|---|---|
| Name, email, user ID, profile picture | Google sign-in | Yes | No | Optional | Account management, app functionality |
| Game progress | Cloud save | Yes | No | Optional | App functionality |
| Purchase history | Cloud save, when signed in | Yes | No | Optional | App functionality |
| Crash logs and diagnostics | Our crash reports | Yes | No | Optional | Analytics (fixing problems) |
| App interactions | Our play reports | Yes | No | Optional | Analytics (balancing shifts) |
| Approximate location, from the IP address | AdMob | Yes | Yes | Required | Advertising, analytics, fraud prevention |
| App interactions | AdMob | Yes | Yes | Required | Advertising, analytics, fraud prevention |
| Crash logs and diagnostics | AdMob | Yes | Yes | Required | Advertising, analytics, fraud prevention |
| Device or other IDs | AdMob | Yes | Yes | Required | Advertising, analytics, fraud prevention |

The AdMob rows come from [Google's own disclosure page](https://developers.google.com/admob/android/next-gen/privacy/play-data-disclosure). Remove them if you launch without videos.

The form asks about each kind of data once. Where our reports and AdMob both collect a kind, tick everything that applies to either, and answer Required and Shared because AdMob does.

## Check on a real phone before launch

Add your Google account as a [license tester](https://support.google.com/googleplay/android-developer/answer/6062777?hl=en) so test purchases are free. Install from the internal testing link, not from a file.

- [ ] Buy coins. They arrive once. Close and reopen the game: still once.
- [ ] Buy a legendary look. It goes straight on. Uninstall, reinstall, and it comes back.
- [ ] Buy the starter pack. The coins and wings arrive once, and the offer is gone after a restart and after reinstalling.
- [ ] Buy 2x Tips with one test account and the pack with another. The next shift's receipt shows each bonus, and the total matches what is added. Uninstall, reinstall, and both come back.
- [ ] As the 2x owner, check that the store offers only the outfit, and the results screen has no video button.
- [ ] Check that the collection's saving matches your prices.
- [ ] Use the slow test card, approve it later, and check the item arrives.
- [ ] Turn on airplane mode in the middle of a purchase, then reopen the game.
- [ ] Watch a video to the end, then close one early. Only the first pays, and the second says why.
- [ ] Close the app from the recent apps list right after a video says the reward is earned. Reopen the game: the reward arrives, once.
- [ ] Watch a video for a chest, open it, and wear the prize. Close the game while a chest is opening: the prize is in the wardrobe.
- [ ] Sign in, delete the account, and check you can sign in again as a new player.
- [ ] Play a full shift on the cheapest phone you can borrow. Check speed, heat, sound and text size.
- [ ] Take a call in the middle of a shift, then carry on.

## Worth doing next, most useful first

1. **Ask happy players for a rating** right after a three-star shift, with Google's own review prompt. Ratings strongly affect whether people install.
2. **Record a 30-second gameplay video.** Google says games need one to appear in some parts of the store.
3. **Watch the closed test closely.** See where testers stop playing and fix that before spending anything on advertising.
4. **Fill the other eight months** with looks of their own. See Monthly looks above.
5. **Translate the listing first,** then the game. Spanish and Brazilian Portuguese are good starting points.
6. **Check purchases on the server** with Google's developer API. Today the phone is trusted, so someone with a modified phone could fake a purchase. It affects their own single-player game only, but costs you sales.
7. **Vibration and an Endless leaderboard.**

No setup guarantees downloads or income. Games like this mostly earn from a small share of players who stay for weeks, so keeping people playing matters more than the store page.
