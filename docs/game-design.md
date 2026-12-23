# Courier War: game design

Courier War is a short, real-time duel for two players in a generated city. One player is the **Courier**, who carries a package across the city. The other is the **Saboteur**, who cannot see the Courier and has to predict the route to block it. A match lasts about a minute.

This document describes the game as it is built in version 1. Exact rule mechanics and where each value lives in code are in [gameplay-and-map.md](gameplay-and-map.md). The values here come from the backend config files and `GET /api/v1/game/config`.

## Design goals

1. **Short and tense.** Matches last 60 to 80 seconds, so losing is cheap and a rematch is one click away.
2. **Asymmetric but fair.** The two roles play differently and have different information. Each difficulty is tuned so both sides win about half the time.
3. **Prediction over reflexes.** The Saboteur wins by reading the Courier's likely route from radar pings, not by clicking faster.
4. **The server is the referee.** Every move, hurdle and ability is checked by the backend rules engine, so neither client can cheat and both players see the same result.

## Roles

### Courier

The Courier starts at the start marker and must reach the delivery point before the timer runs out.

- **Movement:** arrow keys move one tile per step; holding a key keeps walking. The server sets the pace: a step takes 400 ms × the tile's cost.

  | Tile | Cost | Feels like |
  | --- | --- | --- |
  | Avenue | 0.7 | Fast main road |
  | Tunnel | 0.62 | Fastest, but a Closed Gate can shut it |
  | Bridge | 0.78 | Fast crossing over water |
  | District road | 1.0 | Normal |
  | Local road | 1.25 | Slow side street |
  | Shortcut | 1.65 | Slow per tile, but cuts corners |

- **Lives:** 3 on Easy and Medium, 2 on Hard. Hazards (a red light, a Moving Barrier) take a life and stun the Courier for 1.5 s. Losing the last life ends the match.
- **Abilities:**

  | Key | Ability | Lasts | Cooldown | Effect |
  | --- | --- | --- | --- | --- |
  | Q | Speed Boost | 5 s | 20 s | Steps take 0.65× the time |
  | W | Shield | 6 s | 25 s | Absorbs one life loss or lets the Courier pass one blocked tile |
  | E | Reveal Route | 6 s | 20 s | Shows the fastest route around active hurdles, on every difficulty |

- **Route help** depends on difficulty: the safest route on Easy, the shortest route (which ignores hurdles) on Medium, and none on Hard.

### Saboteur

The Saboteur sees the whole map but not the Courier. Instead:

- **Radar:** the Courier's position is pinged every 2 s (Easy), 2.5 s (Medium) or 3 s (Hard). The last five pings form a fading trail that shows direction.
- **Energy:** a maximum of 100. The Saboteur starts with 80, and energy refills every second (6, 7 or 8 per second by difficulty).
- **Hurdle deck** (keys 1–5, then click a road; Esc clears the selection):

  | Key | Hurdle | Placed on | Effect | Lasts* | Cooldown | Energy |
  | --- | --- | --- | --- | --- | --- | --- |
  | 1 | Road Block | Any road, full width | Road closed | 7 s | 9 s | 25 |
  | 2 | Traffic Jam | Road, 5 tiles long | Steps take 2.5× the time | 8 s | 8 s | 20 |
  | 3 | Red Light | Traffic signal junction | Entering costs a life | 6 s | 7 s | 15 |
  | 4 | Moving Barrier | Road, can be close to the Courier | Crashing into it costs a life once | 8 s | 12 s | 25 |
  | 5 | Closed Gate | Bridge, tunnel or shortcut | Whole crossing closed | 9 s | 14 s | 25 |

  \*Durations are multiplied by the difficulty's hurdle strength (×0.8, ×1.0 or ×1.3).

- **Placement rules:** hurdles cannot go on the start or delivery tile or on another hurdle. Most must be at least 5 tiles from the Courier's real position (the Moving Barrier needs only 3). Only a few hurdles can be active at once (4, 5 or 6 by difficulty). While a hurdle is selected, the map previews its footprint in green (valid) or red (invalid).

## Winning

| How the match ends | Winner |
| --- | --- |
| Courier reaches the delivery point | Courier |
| Timer reaches zero | Saboteur |
| Courier loses the last life | Saboteur |
| A player forfeits | The other player |
| A draw offer is accepted (offers expire after 30 s; a bot answers at once and accepts unless it is clearly winning) | Nobody |

Finished matches are saved to the player's history and career stats (wins, losses, win rate, per-role results, fastest delivery).

## Difficulty

Harder settings change what each player knows and how strong the Saboteur is, not only the timer:

| | Easy | Medium | Hard |
| --- | --- | --- | --- |
| Timer | 60 s | 70 s | 80 s |
| Courier route help | Safest route | Shortest route | None |
| Radar ping | Every 2 s | Every 2.5 s | Every 3 s |
| Hurdle strength | ×0.8 | ×1.0 | ×1.3 |
| Energy refill | 6/s | 7/s | 8/s |
| Active hurdle limit | 4 | 5 | 6 |
| Courier lives | 3 | 3 | 2 |

Hard gives the Courier more time because the Courier must navigate alone against longer and more frequent hurdles. The timers come from bot-versus-bot simulation on real generated maps: each timer is the point where both sides win about 50% of the time (see [Balance tuning](gameplay-and-map.md#balance-tuning)).

## The city

Each match uses a 96 × 96 tile isometric city, generated on the server from a seed, with 3 × 3 districts. A city contains:

- avenues, district roads and local roads;
- parks and lakes;
- bridges, tunnels and shortcuts;
- traffic signals;
- a start point and a delivery point placed far apart.

The generator validates every map (for example, the delivery point must be reachable) before using it.

## Match flow

1. **Sign in:** register, log in, or play as a guest.
2. **Home:** choose a role (Courier, Saboteur or Any), a city (any, or one of the five city plans), a difficulty and an opponent:
   - **Online:** a real player.
   - **Vs Bot:** a bot takes the other role, with a strength (Casual, Steady, Intense) and an optional custom time limit (45 s to 10 min).
   - **Practice:** a bot without a timer.

   Each city card shows a live isometric preview of its plan; the large preview follows the night and traffic switches. City traffic (the moving cars) can be switched off; it is decoration and does not change the rules. A short briefing for the chosen role sits above the start button, and the player card shows level, rank, win rate and recent form.
3. **Matchmaking (online only):** a radar lobby over the chosen city: your card against the opponent's, the search time, the queue size, the difficulty and the connection. The opponent stays a silhouette until someone joins. After 8 seconds the screen offers the same match against a bot.
4. **Loading:** you against the opponent (the bot's name and strength in bot matches), your role briefing, and the match city assembling as the real loading steps finish: match, city map (roads appear), city engine, buildings (a sprite counter; buildings rise) and ready. Then a 5-second countdown; the timer starts only after it ends.
5. **Match:** each role gets its own HUD.
   - **Courier:** lives, walk-time estimate, nearby hurdles, active effects, the city minimap, next radar ping, abilities. A big alert names each hurdle the Saboteur places, and a stop card over the map says why the Courier stopped (red light, road closed, barrier) and when the way clears.
   - **Saboteur:** energy, active hurdles, radar status, the city minimap, hurdle deck with costs and cooldowns.
6. **Result:** winner, reason, mode, city and per-role summaries (time left, progress, lives, abilities used, hurdles placed by type, energy spent). **Play Again** repeats the same request (mode, role, difficulty, city, bot strength and time limit); against a bot it reads **Rematch The Bot**.

The **Settings** panel switches night city, traffic and reduced motion (all remembered in the browser), lists the controls and can forget the saved home choices. The **Features** panel lists the modes, the Saboteur's five hurdles (with their map sprites), the five cities and how fairness is kept; Settings draws the controls as keycaps. The **Profile** page replaces the old stats panel. It shows a level and rank earned from matches (experience: online match 40, online win 60 more, bot match 25, bot win 35 more, practice 10; ranks Rookie, Runner, Veteran, Elite, Legend), win rate, matches, wins, current and best win streak, average match length, a band per role (win rate, record, online wins by difficulty, ability or hurdle usage), the bot record by strength, and the recent matches. The same dashboard opens over the matchmaking screen without leaving the queue.

Every signed-in screen shares one header: Play, Profile, How To Play, Features and Settings. The landing page shows the same five items; Play and Profile ask the visitor to sign in first. The Courier War logo always returns to the landing page (leaving a queue cancels it; leaving a match asks first and forfeits).

## Screens and controls summary

| Control | Courier | Saboteur |
| --- | --- | --- |
| Arrow keys | Walk | — |
| Q / W / E | Abilities | — |
| 1–5, click | — | Select and place a hurdle |
| Esc | — | Clear the selection |
| Drag / wheel | Look around / zoom | Look around / zoom |
| C or Space | Recentre on the Courier | Follow the Courier's last ping again (the camera follows by itself; panning pauses it for 5 s) |
| Offer Draw / Forfeit | Both | Both |

## Not built yet

Ideas for later (the Features panel lists the first ones as "coming later"):

- Ranked matchmaking and a leaderboard.
- Invite-a-friend links (private matches).
- More hurdle types. Construction Work, Broken Road, Security Checkpoint and Wrong Direction Sign already have rules in `HurdleConfig` but are switched off. Simulation showed that five hurdles are enough and easier to learn.
- Sound, music and key remapping.
- Spectator mode and replays from the stored match history.
