# Pastigio FRAME156 → Home HQ: install runbook

For someone who makes business calls only. Claude makes every technical call. You paste the prompts below, answer requirement questions, do the few hands-on steps.

Result: 15.6" frame shows your family dashboard: iCloud calendar, grocery list by store, weather. Family edits the grocery list from a page on their phones (`/list`, saved to the home screen); ticks work on panel too. Chores are off in this fork until there's a list for them.

Frame steps come from [pastigio-frame156.md](pastigio-frame156.md) (one record per tested unit).

## Have ready

- Frame, wall power, **short USB-A → USB-C data cable** straight into the Mac. C-to-C failed on a sister model, so keep the A end. A Mac with only USB-C ports needs a plain **USB-C (male) → USB-A (female) adapter**, one piece, no hub or dock. A power-only cable shows nothing on the Mac, not even `unauthorized`: test the cable with an Android phone, or check it carries data
- Mac (Apple silicon or Intel, macOS 14 or newer) with the Claude desktop app, Code tab, and [Homebrew](https://brew.sh). When the frame is first plugged in, macOS may ask **Allow accessory to connect?**: click Allow
- Password manager. Phone
- Guest / IoT Wi-Fi for frame (not main network)
- Answers to think about now: wall orientation (landscape = easy; portrait renders in a browser but is untested on this panel), who is on the panel, which iCloud calendars, store names, city, night hours
- Your Apple Account with two-factor on (needed for an app-specific password). Your current grocery list (a shared note is fine) to paste in at the end

Don't join frame to Wi-Fi yet. Don't add photos. Don't set up Frameo beyond what Session 3 asks.

## Only you can do these

Claude can't create accounts, type passwords, or pass CAPTCHAs.

| You | When |
| --- | --- |
| Create Cloudflare account; sign in to Cloudflare and account.apple.com | Session 2 |
| Paste tokens into `.dev.vars` file (**never into chat**) and password manager | Session 2 |
| Make an iCloud app-specific password | Session 2 |
| Turn on ADB Access on frame | Session 3 |
| Join Wi-Fi on panel | Session 4 |
| Router: block traffic to frame from other networks, client isolation on | Session 4 |
| Add the grocery page to phones' home screens; tick things on phone and panel | Session 4 |

## Prompts

Make folder `~/home-frame` (in Terminal: `mkdir ~/home-frame`), put `skylite-apple.bundle` in it, open it in Code tab. One session per block, in order. New session each time. Between sessions you need nothing else: no "prompt for next session?".

**Session 1: Mac prep, requirements (no frame, no accounts)**

```text
Clone skylite-apple.bundle (in this folder) into ./skylite. Set its origin to https://github.com/chrisbaileydev/skylite.git and push main; if git needs a GitHub sign-in, install gh with Homebrew and have me run gh auth login. Then read skylite/docs/pastigio-frame156-install.md and follow "Rules for Claude". This is Session 1.
Do: install what's missing, build homehq.apk, create the private folder, ask me everything in "Grill list" (one question at a time, requirements only, recommend an answer each time, push back on vague answers, keep going until nothing is open), record answers, then write private settings and run the tests in "Built for this install". Commit at the end. Write the handoff.
```

**Session 2: accounts, calendar, deploy**

```text
Read skylite/docs/pastigio-frame156-install.md "Rules for Claude", then skylite/frames/pastigio-frame156/handoff.md. This is Session 2.
Take me through Cloudflare (Worker, D1 database, Access) and an iCloud app-specific password. Open each site in the browser and read the real page before telling me where to click; I do sign-ins and account creation, you do the rest. Secrets go in dashboard/.dev.vars, which I fill in myself; never ask me to paste one in chat. Deploy, then prove the live site works on real data in a browser on the Mac, and on a phone at /list. Commit at the end. Write the handoff.
```

**Session 3: the frame (plug in first: USB + wall power)**

```text
Read skylite/docs/pastigio-frame156-install.md "Rules for Claude" and "Frame plan", then skylite/frames/pastigio-frame156/handoff.md. This is Session 3. The frame is plugged in.
I approve all frame writes in the Frame plan for this session, no need to ask per step. Record each undo in changes.jsonl first. Stop and ask me only on a stop condition, or when I must touch the panel. Commit at the end. Write the handoff.
```

**Session 4: Wi-Fi, proof, finish**

```text
Read skylite/docs/pastigio-frame156-install.md "Rules for Claude" and "Finish plan", then skylite/frames/pastigio-frame156/handoff.md. This is Session 4.
I approve the frame writes in the Finish plan. Tell me when to join Wi-Fi. Walk me through the phone and panel checks. Commit at the end and give me a one-page summary of what's running, what it costs, and what to do if it breaks.
```

**Resume (session died, or came back later)**

```text
Read skylite/docs/pastigio-frame156-install.md "Rules for Claude" and skylite/frames/pastigio-frame156/handoff.md. Tell me in 3 lines where we are, then continue.
```

**Stuck**

```text
Stop. Tell me what you expected, what happened, and what you need from me in one line. Check the page or device before answering.
```

**Later changes** (chores, a new store, etc.)

```text
Read skylite/frames/pastigio-frame156/handoff.md. I want: <what it should do, in plain words>. Make the technical calls, test, deploy, and prove it on the frame.
```

## Normal, don't worry

- Phone tick → panel: up to 30 s. Panel tick → phone: up to 15 s (instant when the page comes to the front). Calendar change: up to 2 min
- Panel black 8:30 PM–6 AM by default. Tap wakes it
- After a reboot, the Mac may not see the frame until USB is replugged (and may ask to allow the accessory again). Panel itself is fine
- Frameo looks involved at first: it's the stock app, needed only to switch ADB on, then disabled
- Not every frame matches: at least one reports model `M15R4`, has older firmware and ships WebView 61. You can't tell before Session 3. It adds one decision for you, and maybe a backup: see [WebView under 106](#webview-under-106)

---

# Rules for Claude

**Owner**
- Owner answers requirement questions only. Technical calls are yours; state them, don't ask. One question at a time
- First line of any reply needing the owner: what they must do, and where. Never leave them waiting on an invisible prompt
- Long job: give time estimate up front
- Owner's computer is a Mac. Commands for owner run in Terminal (zsh); say so. Tools come from Homebrew: `node`, `android-platform-tools` (adb), `openjdk@17`, `android-commandlinetools` (then `sdkmanager` for build-tools 34 + platform 34, per `kiosk/build.sh`). Build the kiosk with `kiosk/build.sh`, never `build.ps1`. Run things yourself first; hand over only what truly needs them (`wrangler login`, filling `.dev.vars`, anything asking for the Mac's admin password)

**Web consoles**
- Never give click paths from memory. Cloudflare and Apple menus move; stale steps cost hours. Open built-in browser, read the live page. If Apple refuses sign-in there, ask to use Safari or Chrome. Don't type credentials

**Records**
- Private folder next to `skylite`, any name, own git repo, never in public fork. Holds `frames/` and `dashboard/`. Start `dashboard/settings.json` from `dashboard/worker/settings.example.json`. Layout: [frame-records.md](frame-records.md)
- Link it in from `skylite` with symlinks, both git-ignored: `ln -s <full path of private folder>/frames frames`, then `ln -s <full path of private folder>/dashboard dashboard/private`. Sessions reach it through these links, so its name is never needed
- Frame folder `frames/pastigio-frame156/`: `checklist.md`, `handoff.md`, `changes.jsonl`, `SETUP.md`
- Handoff: plain file, no skill needed. End of every session, overwrite `frames/pastigio-frame156/handoff.md`. Never OS temp, never repo root. Written for a new session with no memory: where things stand, what is proven and how, what is not done, exact next step, owner decisions made, problems hit and the fix, file and URL names (never secrets)
- Commit at end of each session without asking. Push the private folder only if it has a private remote. Never push to `p-and-c-podcast/skylite` or upstream
- Requirements go in `checklist.md` before code. `changes.jsonl` written with `json.dumps`, each line checked

**Secrets**
- Only in `dashboard/.dev.vars` and `.dev.vars.frame` (git-ignored; copy each from its `.example`), password manager, Worker secrets. Read inside scripts, never print. Names only in chat and records
- Nothing personal in public fork: names, calendar ids, Worker URL

**Quality**
- `/code-review` on new code. `/security-review` on Worker or kiosk request handling changes, before deploy
- Test locally first at the panel's real size. Real frame proof = screencap, not assumption

**Already decided (don't reopen)**
- Separate household: own Cloudflare. Calendar = the owner's real iCloud account through an app-specific password; no frame account
- **No full backup, no WebView swap.** Stock WebView 106 meets the build target (`chrome106`). Price of that: no `/system` or partition writes, ever, in this install. Holds only if the frame has WebView 106 or newer. If not, [WebView under 106](#webview-under-106) is the owner's call
- Groceries live in Cloudflare D1 (`groceries.js`), not a third-party app. Phones use `/list` behind the same Access sign-in. Stores = `stores` in private settings. Chores off (`config.chores: false`) until owner asks
- Only the grocery list is stored on Cloudflare (D1). Calendar is read live, never stored. Observability off, preview URLs off (both in `wrangler.jsonc`; don't toggle in dashboard)
- Panels default to: Today, Calendar, Shopping, Weather. Owner may change anything in grilling

## Grill list (Session 1)

Mount orientation (push landscape). Who has a column. Which iCloud calendars show, and display name for each. **Full event titles on a kitchen wall OK?** (real account = every event shows in full). A calendar for whole family (a shared iCloud "Family" calendar is ideal)? Stores, in the order you shop them, which get a tab on the panel, and a colour each. City. Night hours. Who gets browser and phone access (email list).

Ask early, not mid-build: routines and sharing are costly to redo once built.

## Built for this install

All in repo, tests pass on the Mac. Never run against a real iCloud account, real Access, or a real frame: proofs below are part of the install. `npm test` and `python3 kiosk/test-access.py` from `dashboard/`.

**B1 iCloud calendar.** `worker/icloud.js`: CalDAV to `caldav.icloud.com` with `ICLOUD_USER` + `ICLOUD_APP_PASSWORD` (Basic auth, iCloud hosts only). Finds calendars itself, expands repeating events, skips Reminders lists. Proof (Session 2): `npm run worker:live`, `/api/calendar` shows this week's real events at the right times, including a repeating one.

**B1b Grocery list.** `worker/groceries.js` on D1 binding `DB`; table made on first use. Phone page `/list`: add, tick, edit, move store, delete, paste a list, clear ticked. Proof (Session 2): add on `/list`, see it on the panel page; paste the owner's note.

**B2 Service token in kiosk.** No email + PIN on panel, no monthly sign-in. New Cloudflare accounts are in strict mode: can't turn off, no session cookie. So kiosk makes every request to the dashboard itself, with token headers. POST bodies travel in `x-hq-body`, set by page. Token goes only to origin saved at the time; never in APK, URL, or page JS. Details: [kiosk README](../dashboard/kiosk/README.md#cloudflare-access-without-a-sign-in).
- `scripts/set-kiosk-access.sh` saves URL + token together. Reads `dashboard/.dev.vars.frame`. Token works only for dashboard page itself, not Wi-Fi sign-in pages or other apps' links
- Proof (Session 3): panel loads with no typing, after reboot too. Proof (Session 4): shopping add from panel
- Refused token: panel says so, tries again every 5 min
- If proofs fail after one real try: `set-kiosk-access.sh --clear`, use PIN sign-in, tell owner. Re-sending `--es url` reopens email page after a typo; Back only closes keyboard

**B3 Calendar allow-list.** `calendars` in private settings: `[{ "match": "<iCloud calendar name>", "name": "<shown name>" }]`. Shows only these, in that order. Absent = every iCloud calendar on the account (usually too many: set it). `familyCalendar` names the one that spans all columns. Proof (Session 2): `/api/calendar` lists exactly these.

Layout checked in browser on mock at 1920×1080 and 1080×1920: fills screen, nothing cut off. Density and touch still to prove on frame.

## Cloud gotchas (Session 2)

**Order:** Cloudflare (incl. D1) → iCloud password → deploy → Mac and phone proof → paste in the owner's grocery list. Frame then gets final URL once; skip bundled first-look.

Cloudflare
- Skip dashboard "Create" screen. Wrangler creates Worker on deploy. Pick workers.dev subdomain
- Passkey or 2FA. Backup codes outside password vault
- Access app on workers.dev host, scope **All traffic**. Login: One-time PIN only, instant auth on. Include = Emails
- Session 1 month: quick setup caps at 7 days, full app settings allow it
- PIN silently not sent to any address outside policy. Owner's address must be in policy before testing. Don't change Cloudflare profile email mid-setup
- Prove: outside email gets no PIN; unsigned request → 302
- Service token: longest duration offered, tell owner the expiry date; alert comes a week before. Policy action **Service Auth** or Access asks for a login. `DASHBOARD_URL`, client id + secret go in `dashboard/.dev.vars.frame`, not `.dev.vars` (that one uploads to Worker). To cut a frame off: **delete** the token; "Revoke existing tokens" alone doesn't stop it
- Separate Allow policy (One-time PIN, Emails) for browsers. Docs don't say how that behaves beside Service Auth in strict mode: prove a browser still signs in. If not, frame keeps working; tell owner browser access is out
- Worker secrets `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`
- After every deploy: `npx wrangler deployments list` shows new version. A deploy can fail to land
- `wrangler secret bulk .dev.vars`, check with `secret list`
- `.dev.vars` holds production `ACCESS_AUD`; local npm scripts blank it. Two `wrangler dev` runs collide (port, SQLITE_BUSY)

D1 (grocery list)
- `npx wrangler d1 create home-hq`, put the printed `database_id` in `wrangler.jsonc` (not secret). Nothing else: the table is made on first use
- Back up later with `npx wrangler d1 export home-hq --remote --output groceries.sql` if owner wants

iCloud
- Owner signs in at account.apple.com → Sign-In and Security → App-Specific Passwords → name it "Home HQ". Two-factor must be on
- `ICLOUD_USER` (Apple Account email) + `ICLOUD_APP_PASSWORD` into `.dev.vars`. Never the real password
- `npm run worker:live` first: prove calendar list and events on localhost before deploy. A 401 = wrong email or password (spaces/dashes in the password are fine either way)
- First real proof that Cloudflare's fetch sends `PROPFIND`/`REPORT` to iCloud: watch `npx wrangler tail` on the first deployed `/api/calendar`
- Tell owner: this password can read every calendar on the account; revoke it on the same page to cut the dashboard off. Changing the Apple Account password also revokes it

Phones
- Each family phone: open `<dashboard URL>/list` in Safari, sign in with the email PIN, then Share → Add to Home Screen
- If the home-screen app loops on sign-in (iOS keeps its own cookies for home-screen apps): delete it, use a Safari bookmark instead. Report which happened
- Owner's old list: ⋯ → Paste a list. A line that is just a store's name puts what follows in that store

Verify on real data in Safari on the Mac: Today, Calendar views, Shopping on panel page and `/list` on a phone, no console errors, `mock: false`.

## Frame plan (Session 3)

Sources: [pastigio-frame156.md](pastigio-frame156.md), [kiosk README](../dashboard/kiosk/README.md). The unit records were made on Windows; adb behaves the same on a Mac, but no frame has been set up from a Mac yet, so note anything that differs in `SETUP.md`.

Frame stays offline for this whole session. It may already be online when first read, even if nobody joined it this session: check Wi-Fi in step 3. On the guest network = leave it connected, and step 3 covers the updater. Not guest, or can't tell = `svc wifi disable` at once, tell owner, and note in the handoff that Session 4 must forget that network when joining guest.

1. **Owner on panel:** Frameo Settings → off "transfer from computer" → About → Beta Program → ADB Access on, accept warning. Turn off any sleep schedule. If first-run insists on Wi-Fi, use guest Wi-Fi; Claude then disables `com.muxintu.app.mxota` as soon as step 3 has read model and WebView. Don't tap power off
2. Nothing listed? First check macOS didn't hold it back: unplug, replug, click **Allow** on any accessory prompt (System Settings → Privacy & Security → Allow accessories to connect). `unauthorized`? In order: accept on-screen warning; ADB Access off/on with USB in; `adb kill-server`, `adb start-server`; other USB port. Use current platform-tools. Stop any other adb (SuperDisplay etc). Nothing listed at all, not even `unauthorized`: cable or port, not the frame; swap cable and test it with a phone. Match on product `FRAME156` or `M15R4`; vendor ID varies
3. Read only, into `SETUP.md`: model, firmware, Android, display, density, WebView, `su -c id`, packages, listening ports, timezone, Launcher3 state, Wi-Fi state. Check model and WebView before any write. If model is `FRAME156` (or `M15R4` once owner has OK'd it, see stop conditions) and the frame is online, the first write is `pm disable-user --user 0 com.muxintu.app.mxota`
4. `svc power stayon true` (frame idles off otherwise)
5. Install `homehq.apk`. Keep the debug keystore: `install -r` needs same key
6. `--ez home true`, then `cmd package set-home-activity com.wesbos.homehq/.Home`. Order matters
7. Density per README. Orientation: landscape default; portrait = `--es orientation user`, lock rotation (natural is landscape here, so `user_rotation` 1 or 3), check touch in 4 corners
8. `scripts/set-kiosk-access.sh`: URL + service token in one step (B2)
9. Nav service if no nav bar. Don't make app device owner
10. **Owner on panel:** two fingers held 1.5 s, an inch apart → Android settings opens, way back works. Must pass before step 11
11. `pm disable-user --user 0` for `com.muxintu.app.mxota` (if not already off) and `net.frameo.frame`. Confirm ADB doesn't need Frameo first (`adb_enabled` = 1)
12. **Wait 30 s, check** `package-restrictions.xml` shows `enabled="3"` before reboot. Immediate reboot undid this on one unit. Same delay for Home alias
13. Reboot. No adb in 150 s: ask owner to replug USB at frame end. Confirm kiosk is Home, both apps off

Undo: `pm enable <pkg>`, `adb uninstall com.wesbos.homehq`, `wm density reset`, `svc power stayon false`, `--ez home false`.

**Stop conditions, ask owner:** not `FRAME156` (`M15R4` on `rk3326`, Android 8.1 and firmware `FrameO.DP105F.*` has matched so far, one unit: tell owner, get an OK once). WebView under 106. Still `unauthorized` after step 2. Anything needing `/system`, Loader mode, a partition write, or key injection. (If so, offer pre-userdata backup first: about 10 min, method in record. Run `svc power stayon true` before it starts, because step 4 hasn't happened yet and the frame idles off. Then owner decides.)

### WebView under 106

Firmware `v2025052119` shipped WebView 61; the dashboard build target is `chrome106`. The Session 3 prompt doesn't approve what follows. Tell owner the options, get a clear yes to the one chosen.

- **Exchange the frame.** Lowest risk, if returnable. A replacement may be the same firmware
- **Build the dashboard for the older WebView.** No risky write to the frame. Never tried: it may not work or may look wrong, and then one of the other two is still open
- **Replace WebView in `/system`.** Done once on `M15R4`; steps, traps and undo in the [record](pastigio-frame156.md#fifth-unit-m15r4-firmware-v2025052119-webview-61-2026-11-09). Reverses "no `/system` writes" for this frame only. Verified pre-userdata backup first. Restore needs Loader mode, untested

Claude's notes, not owner options:
- Older build: set the JS `target` in `dashboard/vite.config.js` to `chrome61`, for this install only (CSS is already `chrome61`). It rewrites syntax only: missing browser functions stay missing (see [building-for-the-frame.md](building-for-the-frame.md)), and flex `gap`, which needs Chrome 84, isn't converted. Prove it on the panel before calling it done
- `/system` swap: target LineageOS WebView **106.0.5249.126**, the build target. 138 is the newest Android 8.1 can run, not needed here
- A normal `adb install -r` of a new WebView is expected to fail: vendor-signed

## Finish plan (Session 4)

1. **Owner:** two-finger hold → Wi-Fi settings → join guest Wi-Fi
2. Check clock, timezone. Wrong time on panel: check dashboard demo mode before blaming frame. Dashboard loads, no typing. TLS error on workers.dev = old CA store: see [building-for-the-frame.md](building-for-the-frame.md)
3. **Network ADB check,** on frame over USB and from the Mac: ports 5555 and 9815. Another frame shipped unauthenticated root on 9815, seen only after Wi-Fi. Open = close it without `/system` (`setprop`, restart adbd), recheck after reboot. Won't stick = stop condition; router isolation becomes mandatory
4. **Owner:** router rules. Frame needs out: DNS, HTTPS, NTP only
5. Prove with owner, both directions: grocery add on phone shows on panel, tick on panel shows on phone, Put back, an edit that moves an item to another store
6. Prove a redeploy reloads panel unaided once idle (about 1 min)
7. Reboot: back to dashboard, data live, ADB state unchanged
8. Unplug USB. Leave `stayon` on. Summary for owner: URLs (panel and `/list`), accounts, how to revoke the iCloud app-specific password, service token expiry date and how to delete it, what "Offline since" and "Sign in needed" mean, resume prompt

Parked unless owner asks: OS upgrade, WebView upgrade, photos, Home Assistant, backlight off at night (page goes black, backlight stays on; `setDim` bridge unbuilt).
