# ECS – Event Communications System (standalone)

Net-control / event-communications suite for amateur-radio support of events (aid stations, operators, frequencies,
assignments, comms log, resource requests, bib tracking, ICS forms, bulletins, live map).
A **self-hosted, single-binary stack on PocketBase**:

| Layer | What |
|---|---|
| Server | [PocketBase](https://pocketbase.io) 0.40.5 – database, REST + realtime API, static hosting of the UI |
| Server logic | JavaScript hooks in `pocketbase/pb_hooks` (PIN login, reports, ICS e-mail, export/import, APRS.fi poller) |
| Schema | `pocketbase/pb_migrations` (applied automatically on start) |
| UI | React/Vite app in `app/`, talking to PocketBase through `app/src/api/ecs.js` |
| Ops | `deploy/` (Debian/Ubuntu): guided installer, `ecs-update`, backups, removal. See `docs/deployment.md` |

**[The manual](docs/MANUAL.md)**: what ECS is for, every page, and how to work with it as net control, at a station, as a volunteer and as admin.

## Install on a Debian / Ubuntu server

On your own computer, copy the installer to the server and run it:

```bash
scp deploy/bootstrap.sh root@your-server:
ssh root@your-server
bash bootstrap.sh
```

It asks a few questions (hostname, whether Nginx runs here or on another machine, a port, a contact email for the certificate,
the git branch), shows a plan, and waits for a yes before changing anything. Every question also has an option, so it runs
unattended with `--yes`; `--dry-run` only prints the plan.

```bash
bash bootstrap.sh --yes --domain ecs.example.org --email you@example.org      # Nginx + TLS on this server
bash bootstrap.sh --yes --domain ecs.example.org --mode proxy --listen 10.0.0.9 --proxy-ip 10.0.0.5   # your own reverse proxy
```

When it finishes you have PocketBase, the app, systemd, a firewall, hourly backups, and Nginx with TLS (or a ready-to-paste proxy
config). It prints the PocketBase superuser login and the first admin PIN once. Save them. Update later with `ecs-update`
(it backs up, health-checks, and rolls back if the new version does not start).

Everything is named after `--name` (default `ecs`), so a second copy, or another app built the same way, can share the server.
The full guide (proxy mode, second instance, ports, backups and restore, moving from the old installer, manual install) is in
[`docs/deployment.md`](docs/deployment.md). Pass `--smtp-*`, `--aprs-key`, `--mail-from-*` and `--admin-pin` to set those up
during install.

Behind a proxy the installer sets PocketBase's trusted-proxy header (`X-Forwarded-For`) so the PIN-login throttling sees real client
addresses. The supplied proxy config sets that header to the connecting address and never appends to it.

To remove instances later: `bash deploy/uninstall-instances.sh` lists every instance on the server and removes the ones you pick.

## How it works

### Authentication (PIN model, now enforced by the server)
`POST /api/ecs/login` verifies the PIN on the server and issues a real
PocketBase token for a service account in `ecs_users` (`admin`, or `event` bound to one event). The collection rules
then enforce access: an event session can only read/write records whose `event_id` is its own event; the admin session
can do everything. Brute force is throttled (10 failures / 10 min / address, counted separately for the admin PIN and for each event). Changing a PIN revokes the sessions of that scope.
Event PINs and other events' briefing text are hidden from non-admin API responses; the admin PIN lives in `app_config`
and is readable by admins only. The PIN **list of events** on the login screen comes from `/api/ecs/public-events`
(names/status only).

Behind a proxy the bootstrap sets PocketBase's trusted-proxy header (`X-Forwarded-For`) so throttling sees real client IPs.

### Server functions (`/api/functions/<name>`)
`sendICSEmail`, `aprsFiTracker` require a session.
`generatePrintableReport` (`reportType` ICS201, ICS204, ICS205A, ICS213, ICS309 or ICS213RR) opens
from a plain link that carries the event's report key, so it works without a login. Copy links from **API Interface**. Changing the
event PIN replaces the key and old links stop working.

### Bulk edit on Resource Requests
The **Bulk edit** button on the Resource Requests page shows a checkbox on every request (clicking a row also ticks it). The bar at the top
has **Select all shown** (only what the current filters show), **Clear**, a status menu and **Apply**; in the By Aide Station view each
station has **Select group**. Applying asks first, skips requests that already have that status, and writes one summary line to the event log.
Requests hidden by a filter are never changed. **Done** leaves bulk mode.

### Races and courses
Optional. On the **Races** page net control or an admin adds a race for each distance or start in the event, with a name, a short label, a color and a start
time. Each race has a **course**: its stops in order, with a mile and an optional cutoff. A stop is one visit, so a station that is passed
several times is listed several times ("visit 2 of 3"). **Repeat a section** adds laps. **Draft from a track** fills a course in
from a GPX or KML file on the Map: it finds the stations the track passes, in order, with their miles, and can add positions for
waypoints that have none. A course is saved as a whole.
Bibs are put in a race one by one or with the CSV import (a `race` column with the race's name or label, or one race for the whole file). With two
or more races, bibs show the race's label. A Station Operator can see courses but not change them. Duplicating an event copies races and courses
without their dates.

### Bib tracking: seen only, or in and out
**Bib tracking** in the event's settings chooses between one tap per station (**Seen**) and separate **In** and **Out** times. Entries are made on
the Bib Entry, the bib keypad or the volunteer page. Bib Entry also takes a time, for entries that arrive later by radio or on paper.

The server works out where a participant is from all of their entries in time order (`POST /api/ecs/sighting`, `pb_hooks/lib/tracking.js`), so a late
entry never moves anybody back, and correcting or deleting one puts the participant right again:
- With a course, each entry is matched to a visit ("visit 2 of 3, mile 61"). A second entry at the same station is the same visit unless there was
  time to go round at the race's **too fast** pace. Without one that is 2.5 times the speed of the expected pace, or 5:00 per mile. Set it for bike races.
- Entries that cannot be right are saved with a warning: a station that is not on the course, one already passed, or one reached impossibly fast.
- **No connection:** every entry is stored on the phone with its time the moment it is tapped, and sent when the phone is back in range. A counter
  shows how many are waiting. The page has to be open to send, and without HTTPS it cannot be opened or reloaded out of range, so keep it open.
  Requests are not stored: they say **NOT SENT**, and for an emergency to use the radio.
  Until a phone has sent its entries, the bibs in them can look late on Timing.
- An entry that is typed in afterwards with its time, and is here already within 10 minutes, is not saved twice.
- Mistakes: **Undo** right after an entry (also when it was sent but no answer came: then the server is told later), or open the bib and edit its history (type, station, time, visit).
- A bib exists once per event. Bibs that were already double can be merged on Bib Entry.
- The clock shown on every page runs on the server's time, in the event's time zone, and entries are stamped with it, so a phone with a wrong clock
  does no harm. Keep the server's own clock right (NTP).
- An entry that fails to save says so and can be sent again without being recorded twice.

### Timing
Shows which bibs to check on. For everybody in a race with a start time, a course and an **expected pace**, ECS works out when they are due at the next
station: from the moment they were logged **Out** (or **Seen**), at the pace of their own last leg. Until they have run
one that is the race's expected pace. If a station did not log them, the legs on both sides of it count as one, with any time spent there. With
seen-only tracking the pace includes the time spent at stations. Every bib shows which pace is used and which miles it comes from.
A leg faster than the race's **too fast** pace never counts. **After the first leg, project with** on the Races page can switch a race to its
expected pace for everybody.
- Every bib shows its next station, the next closing gate and the finish: when they get there at that pace, when it closes, and the pace it takes to be in time.
  For a bib in a station the times count from now.
- **Late** (45 minutes past due) is often just a nap. **Overdue** (60 minutes) goes on the list to check. Both are set per race on the Races page,
  with an optional percentage of the leg for races with long legs. No clock runs while a participant is logged In.
- **Too long in a station** (4 hours, set per race; only with in and out times): somebody who is logged In for that long goes on the list too, because an OUT that nobody logged would
  hide them for good. *Has left* in the check logs the missing OUT with its time. *Resting* takes them off the list until a set time. When nothing came in from that station lately, a note says so.
- A station that will have closed before a participant can get there is skipped, and they are expected at the next one.
- **Behind** the closing gates (cutoffs on the course): the pace needed to the next gate or to the finish is faster than the race's **fastest reasonable pace**
  for it. The finish has a limit of its own because it includes rest. It is worked out all the time, also for somebody in a station ("leave by 14:35").
  Out on the course they are assumed to move at their own pace, but never past the next station without being logged there. A gate that closed without them
  counts too. Without these limits only closed gates are reported.
- **Check these entries**: a bib's last entry does not fit, for example because it is faster than the race's **too fast** pace since the entry before. The clock keeps
  running from the last entry that fits, until somebody says **Entry is right** or deletes it. Three or more right after the start points at a wrong start time.
- A bib that is seen further on, while **two or more stations in between logged others around that time but not this one**, is on that list too: it is probably somebody else's bib. Until
  somebody decides, the participant stands as if the entry was not there, so a typo, also a mistyped FINISH, can not take an overdue participant off the list. Whoever enters it is told at once. It
  goes away by itself when one of those stations sends its entry after all. A station that logged nobody around that time does not count.
- **Check** records what net control found out: checking, seems OK, resting, no contact, needs help, search started, dropped. *Seems OK* and *Resting* take the
  participant off the list until a set time. *Needs help* and *Search started* stay on top until somebody closes them. The next sighting clears the rest.
  "Seen near mile" restarts the clock from there. Every check goes in the event log and the participant's history.
- Three or more overdue at one station: a note says that the station may have stopped reporting.

It only knows what has been logged. It is a reminder to check on people, not proof that somebody is safe or missing.

### Timing report
**Timing report** on Timing shows how everybody is doing at this moment: counts per race, who is **overdue**, who is **behind**, and a table of all bibs, always
in bib order. Under the title it lists the settings of each race that the
numbers rest on. It follows new entries by itself, and **Print** makes a landscape copy with the time it was made.

### Acknowledging

Timing has a red dot in the sidebar at net control while somebody is late or overdue and was not checked on. On a phone the menu button has a dot when one of the pages in it has. New messages and new resource requests have a red dot, also in the sidebar, until somebody presses **ACK** (changing the status of a request counts too).
Messages sent by net control are acknowledged at once: from the event's net control callsign, an operator with the role Net Control Operator, or a position of
the type Net Control. The event's settings can ask for an ACK on those as well.

### Station Data Entry

For a station without a connection that reads its list over the radio. One paper form, or one sheet on a phone, is typed in and saved as a
whole or not at all. Then the page is blank for the next one and shows a **confirmation code** to read back. The station writes that on its
form or enters it on the phone. Requests, bibs and messages keep the code, and the page lists the forms received, so paperwork can be matched later.

- A phone's sheet has a **sheet code** ("CB-A7": the 7th sheet of phone A at Casa Blanca), unique in the event. With the station chosen, "A7" is enough.
- The page always has the same parts as the paper form. If Resource Requests, Bib Entry or the Communications Log is switched off for the event, a note says so; entries are still saved.
- A bib that is here already is left out unless asked. A request that looks like another one is saved and marked, never dropped.

### Data Exchange: entries as text or a file

For a station whose laptop has no internet, but has a radio program. **Data Exchange** turns what is waiting on the device into a message, to copy as text or save as a file: Winlink, VARA, fldigi, a USB stick. ECS does not control the radio.

```
ECS1 02-A7 K7QXP 31DEC 1425 2 LINES FROM CASA BLANCA BY N0CALL *N10
1 IN 31DEC 42/1405 117/1407 *71A
2 REQ 31DEC 1415 URGENT | Water | 20 gallons *TPF
END 02-A7
```

- At net control, **Station Data Entry > Load text or file** fills in the page. **Nothing is saved until net control has looked through it.** Lines can be corrected or removed; what the station sent stays visible, and is kept, so that the station's own copy does not undo the correction later (it goes to Review).
- Every line ends with a check code. A damaged or missing line is not taken but named; the station sends "only lines 3" again. There is no confirmation code to read back before the message is complete.
- A message for another event is refused. Loading the same one twice saves nothing twice, and the originals that go out over the internet later join it.
- An entry that was logged without a station gets the station of its message, so that both copies are known to be the same. Messages are joined like bibs and requests: one line in the log, whichever copy comes first.
- Participants are bib numbers only. The page warns when a comment or message has a participant's name in it. The text is not encrypted.
- Emergencies: call them in by voice.

### Station Data Update: the way back

**Station Data Update** (at net control) makes a text for one station: participants due there with the times from Timing, also those who will get there after it closes; participants who are late at the station before and may have been missed there ("maybe on the way"); every bulletin that was issued, as text without pictures; radio messages to ALL NET, to that station or to an operator who is assigned there, from the last 12 hours and always everything since the update it starts from; the state of its requests; closing times, assignments and frequencies; and the confirmation codes of its messages that arrived completely. The last known position of every participant is an option. The station loads it on **Data Exchange > From net control**.

```
ECSU1 02-U5 K7QXP FROM 4 31DEC 2330 4 LINES FOR CASA BLANCA BY N0CALL *7AM
1 REQ En Route | Water: 20 gallons | 31DEC 2240 *9RC
2 DUE 01JAN 77/0159 *JT7
3 GONE 42 *RD4
4 ASG NONE *NFB
END 02-U5
```

- Updates are numbered for each station. "Only what changed since update 4" is taken from what was in update 4, which the server keeps. The station's next message says which update it has (`HAVE 5`), and net control's page then starts from that one. When in doubt, send everything: that works from any state.
- An update counts only when all its lines are in. One for another station or event, an older one, or one that skips an update is refused, with the reason.
- At the station it is only to look at. While there is no connection, Resource Requests, Bib Entry, the Communications Log, Frequencies, Assignments and ICS 213 on Paper Forms show it too, marked "net control" with its time. That happens when a page is drawn: nothing of it is stored with the entries or in the offline copy, so it can not be sent back. Once online, the server's records replace it. A confirmation code in it confirms the station's message by itself.
- The text is not encrypted, and nothing in it proves who sent it. When in doubt, ask by voice.

### Operator and station

Asked at sign-in, and shown in the sidebar, where both can be changed at any time, also without a connection. They fill in the forms on this device and go with what is entered here. They are labels, not a sign-in: they give no rights.

The operator is chosen from the event's Operators list. "Someone else..." takes any callsign, for a stand-in; it is marked until it is on the list. Entries keep the callsign that was set when they were made. NCO alerts go by the list, the assignments and the event's NCS callsign.

### Work offline

A switch at the bottom of the sidebar, for a connection that keeps coming and going. While it is on, ECS asks the server nothing and sends nothing: pages answer at once from the copy on the device, and entries wait. An amber bar says so, with **Go online**. On an address without https the copy is only in the open tab: it works there, but after a reload somebody has to go online first. It counts for all tabs of that browser, stays on after a reload, and ends with Go online or signing out. Live updates stop too, so the page shows the time of the copy. Emergencies: use the radio.

### What is entered here shows at once

The Communications Log, Resource Requests and Bib Entry show an entry in their list as soon as it is made, also without a connection, marked with where it stands: sending, saved here and waiting to be sent, in a message that is not confirmed, or with net control by radio. It is replaced by the server's record once that is there.

### Mobile Entry from full ECS

Somebody who is signed in to full ECS goes on in Mobile Entry as the operator and station in the sidebar, also offline, with **Back to ECS** to go back, which opens the About page because every mode has it. On a phone that signed in to Mobile Entry itself, **Leave** signs out, and asks first when there is no connection to sign in again.

### The manual inside ECS

**Manual** at the bottom of the sidebar opens [docs/MANUAL.md](docs/MANUAL.md) at the part about the page you are on: in a window of its own beside ECS on a computer, over the page on a phone. It is on the sign-in pages too, has a search, prints, and works without a connection. The address is `/Manual`, without signing in.

The file is the only source; it is put in when ECS is built. After changing a diagram run `node docs/diagrams/make.mjs` (needs `@mermaid-js/mermaid-cli`), or the build stops.

### ICS forms

**Bulletins** has every bulletin that was issued, apart from the log: to search, read and print, as a list or on ICS 213 (one, all, or what was searched for). It works without a connection from the copy on the device, with what came by radio. Bulletins are issued there too, in a mode that can modify the page; the number is suggested. One that was interrupted can be issued again without being there twice. The Communications Log keeps one line for each, which opens it. Each bulletin says which open stations have it: a station presses **ACK** (also without a connection), net control presses a station after reading it on the air, and a station that says it has a Station Data Update has the bulletins that were in it. A red dot in the sidebar means that your station still has to ACK one; Mobile Entry, which has no sidebar, shows the bulletin itself with an ACK button. Net control can **Withdraw** a bulletin, or **Replace** it with a new one; it stays in the list, crossed out, and stations without internet get a line that says so in the next update.

**Paper Forms** also prints the ICS forms, filled in from the event as it is at that moment: **201** Incident Briefing, **204** Assignment List, **205A** Communications List, **213** General Message for every bulletin that was issued, **213RR** open Resource Requests and **309** Communications Log. They look like the blank forms, can be printed together with them, and work without a connection from the copy on the device. In a mode that can modify Paper Forms, 201, 204 and 205A can be e-mailed to all operators of the event who have an address. The report links under **API Interface** give the same forms. A bulletin is printed and mailed as ICS 213 too. The forms are in `icsForms.js`, once for the app and once for the server; a test compares the two.

### The report with everything

**Dashboard** shows **The event so far** under its cards: participants, times logged, miles, the median pace, messages, requests, stations, the busiest station and who is out front (`GET /api/ecs/event-stats`, `pb_hooks/lib/stats.js`). It is worked out when asked for, and holds bib numbers, no names.

**Data Export > Report with everything** opens all of an event that a person can read as one page, to read or to print: plans, people, courses, requests, bulletins, the log, every bib with its entries, what came by radio, reviews, changes and updates. No ids, keys or PIN. It needs a sign-in to the event. What is left out, and why, is listed in `pocketbase/pb_hooks/lib/everything.js`; `everything.smoke.mjs` fails when a field of the database is neither printed nor on that list.

### AI connector (MCP)

**API Interface > AI connector** makes an address with which an AI assistant (Claude, ChatGPT and others that support the Model Context Protocol) reads one event. It is off until an admin turns it on for that event.

- It only reads. There are three tools: an overview of the event, one list (with search, and in pages), and one participant. They give what the report with everything has, so no ids, keys or PIN. It does include names, phone numbers, e-mail addresses and the log, and those go to the AI service that you connect.
- The address holds the key and needs no sign-in: whoever has it can read the event. **New address** and **Turn off** stop the old one at once, and so does a changed event PIN. Like any address it can end up in the access log of the web server.
- An AI service on the internet can only reach a public `https` address. A server on your own network works only for a program on that network.
- In Claude: Customize, Connectors, +, Add custom connector, and paste the address.

The server is `pocketbase/pb_hooks/lib/mcp.js`. It answers clients that start with `initialize` (protocol versions 2024-11-05 to 2025-11-25) and those of 2026-07-28, always with plain JSON, without streams.

### An event as a file

**Data Export** saves the whole event as one JSON file: every record, also what no page shows, such as which phone sent an entry and what was changed later. Files of documents are in it. The event's PIN is too, and names and phone numbers, so keep the file as you would those. Not in it: the settings under ECS Configuration, the key of the report links, and the map background.

An admin can import such a file, here or on another server:

- **As a new event**: a copy, with its own records. On a server that does not have the event it keeps its ids.
- **In place of the active event**: for a file that was edited. The event keeps its PIN and its id, so phones with entries that are not sent yet do not double them. What was entered after the export is lost.

All of it is imported or nothing; a mistake in an edited file is named. In an edited file, records can be changed, removed or added (without `id` and `event_id`). Where each participant is, is worked out again from the bib entries. Names from the lists that this server does not have are added to its lists. While a large event is saved (about 10 seconds for 450 bibs with 13,000 entries), nobody else can save.

### Backup server

Optional. A second ECS, such as a Raspberry Pi at net control, keeps a copy of events from this one, to read when the internet or this server is gone. Without it, nothing in ECS is different. Everybody goes on working on the main server.

1. On the main server: **ECS Configuration > Backup server**, give the second server a name, **Make a key**. It is shown once.
2. Still there: **Events**, edit the event, **Backup server: Keep a copy**. This is per event, and off by default.
3. On the second server: **ECS Configuration > Backup server > Set up**, with the address and the key. It copies at once, and then every 5 minutes (1 to 60).

- The backup server asks, the main server only answers. So the backup server needs no public address, no open port and no certificate: plain `http` on your own network is enough. The main server needs `https`, unless it is on your own network.
- There can be more than one, each with its own name and key. The main server shows for each what it has and when it was last heard from, and warns when two use the same key. A key that is taken back stops that one only. All of them get every event that is switched on.
- In between it asks every minute whether the main server is there. That is one small request.
- Every round it asks whether anything changed, and if so takes the **whole** event: from one moment, with a checksum, and saved all at once or not at all. It is checked again after saving. When something goes wrong, the copy from before stays, with its time and a warning, and it is tried again every minute.
- A copy can only be read. Every page says how old it is. The event's PIN works there too. Other events on the backup server can be used as always, to practice for example. **Duplicate** makes an event of its own out of a copy.
- The last 3 copies are kept, and one of each hour for 12 hours. An admin can save those as an event file: a way back after a mistake on the main server.
- A copy waits for an admin when the event suddenly has less than half of its records, or when the backup server has that event already and not as a copy.
- Both servers need the same version of ECS. If not, the last copy stays and it says so.
- A copy has names, phone numbers and the event's PIN. Delete it after the event. If the backup server is lost: **Take the key back**, and change the PINs. The key only opens events that are switched on: to copy them, and to bring net control's work back.

#### Working on the backup server

For when the main server or the internet is gone for longer. Nothing of this happens by itself: net control decides.

1. Net control opens the backup server on the local network, signs in with the event's PIN, and presses **Go local** in the bar at the top. Copying this event stops, so nothing overwrites the work.
2. Net control says on the radio that all stations work offline and relay by radio, and repeat what they entered after the time of the copy. ECS shows the text.
3. Stations press **Work offline**, or use paper. What they enter stays on their device too.

- **ECS asks, and never does it by itself.** In the Net Control mode, the main server's pages say *Net Control link offline* with a clock when the connection is gone. After 3 minutes they ask whether to switch, with a button that opens the backup server on the local network. That page asks the same when the main server does not answer. While net control works locally it says when the main server is back, and asks to go back after 5 minutes without a gap. Both times can be changed on the backup server.
- The button knows the address because the backup server tells the main server at every round. When that address is wrong, enter it on the backup server (**Change**). Reserve it in the router, so that it does not change during an outage. Sign in there before the event, and leave that tab open.
- **Station Connectivity** shows the backup servers too, or on the backup server the main one.
- Anybody on the event in the Net Control mode can press it. It is in the log.
- On the main server, stations see that net control works on its own server, as soon as that server can reach the main one. With a server chosen for net control, they also see it when nothing was heard from it for 4 minutes.
- An admin can drop the work (**ECS Configuration**), which makes the event a copy again. It is then kept as an event file.
- **Paper Forms** has a page for every station with what to do: *When the connection is gone*.

#### Bringing the work back

When the main server is back and stays back, net control presses **Go back** in the bar. ECS first says what would happen, then does all of it at once, or nothing. After that net control says on the radio that stations can go online, and works on the main server again.

- **Stations may be online before that, after it, or some before and some after.** The result is the same. What was read over the radio and also comes from the station's device is in it once. What does not agree waits on Review.
- Changed on one side only: that side counts. Changed on both sides: net control chooses, before anything is sent.
- While the work is sent nobody can change it. When the connection is lost halfway, the main server has nothing of it, and net control goes on. When only the answer is lost, ECS says that it does not know, and finds out the next time. Nothing is done twice.
- The main server keeps the event as it was before (**ECS Configuration > Backup server**), the last 10 times.
- A PIN is only changed on the main server.
- Meanwhile entries on the main server wait, and are saved after it. In a test with 3,600 entries from stations and 2,100 by radio that was half a minute at most, on a desktop computer.

With two backup servers, choose on the main server which one is meant for net control (**Events**, edit the event). The other one then shows **Take over**, with a warning, in place of Go local. Let it follow the first one: make a key for it on the first one, and enter that on the spare, under *This is a spare*. While net control works on the first one, the spare copies the event from there every minute. When the first one dies, **Take over** on the spare goes on with that work.

To practice: export an event, import it as a new one, and switch the copy on for that.

The server side is `pocketbase/pb_hooks/lib/backup.js`, and `lib/merge.js` for bringing work back. An event with 29,000 records is about 10 MB, 2 MB compressed by Nginx, and took 2 seconds on a desktop computer; it has not been tried on a Pi.

### Modes

Under **Operator** and **Station** in the sidebar is the **Mode**: **Net Control**, **Station Operator** or **Station Crew** (a volunteer without a radio). It decides which pages are in the sidebar and which of them can be changed. Anybody can switch at any time, also without a connection and without a PIN, so nobody is locked out when a station has to take over the net. A page that is only to read has a button to switch.

- **Pages by mode** in Events > Edit (admins) has every page with **Off**, **Read** or **Modify** for each mode, per event. It is in the order and the sections of the sidebar, which are set in ECS Configuration. **Reset to standard** brings back the table that a new event starts with. Pages that are only for entering (Mobile Entry, Data Exchange, Station Data Entry, Station Data Update) have no Read. An event from before there were modes keeps its switched-off modules off for everybody.
- **Event Data Editor** (Net Control and admins) has Personnel, Assignments, Frequencies and Positions as tables: type, paste from a spreadsheet, or load a CSV file. A table is saved as a whole or not at all (`POST /api/ecs/data-table`, `pb_hooks/lib/datatable.js`; rules in `app/src/lib/dataTable.js`), never twice after a lost answer, and never over a cell that somebody else changed meanwhile.
- **Mode at sign-in** on the Personnel page is what somebody starts with who chooses that callsign, at sign-in or in the sidebar. Without one it is Station Operator.
- **Net Control** also turns on the alerts of the NCO Task Assistant.
- An admin has every page, and can choose a mode to see what it looks like. Pages that are off for everybody are dimmed.

Modes arrange the pages. They are not a data-access rule: whoever has the event PIN can change everything in the event, except its name, PIN, status and this table.

### Station Connectivity

A page to look at, with every station of the event:

- **Internet**: **Live** (since when), **Intermittent** (the connection was lost three times or more in the last hour), **Dead for 12 min**, or **Never connected**. A station is connected while a device with that station in its sidebar, or on Mobile Entry, has ECS open; it reports every minute. A phone with its screen off, or somebody who works offline by choice, shows as dead.
- **Signed in there**: the callsigns that were at that station's devices, since when, or until when.
- **Last heard**: the latest of the internet and the radio. Radio is what net control wrote down for the station: a form, a message from Data Exchange or a log entry from that station.

**Positions / Stations** has the same in short: Online, Offline for 12 min, Radio, or No contact yet.

### Data Review

What a station reads over the radio also arrives from the phone, once that has a connection again. Copies that agree are joined without asking. **Data Review** has the few that do not, with both versions next to each other:

- net control corrected or deleted the entry before the phone's copy arrived
- the two times are more than 5 minutes apart
- the same bib is at two stations in the same minute: the form was probably saved for the wrong one
- a bib is on the form but not on the device's sheet, so it was probably heard wrong. If the device has another one at about that time, both are saved, and keeping one deletes the other
- requests that look the same, and bib entries that do not fit the course

Net control's version stays until somebody decides. A request with a higher priority than net control saw is never held back. Every decision is in the log. The page has a red dot in the sidebar while something waits, and is not there when both Bib Entry and Resource Requests are switched off.

### Working without a connection

- Stored on the device with the time it happened, and sent when the connection is back while a page of ECS is open: bibs, bib checks, resource
  requests, log messages, NCO notes and finished NCO tasks. Everything that others also change (status, assignments, edits, deletes, texts) is refused with a notice.
- At a station, **Show radio operator** opens the sheet to read out. The last warning opens it by itself. By default a phone says to keep a paper log
  and tell the radio operator after 15 minutes (or 20 entries), and to have the list read out after 60. Both can be set per event.
- An emergency says NOT SENT, use the radio, until it is sent or read out. A request older than 30 minutes asks "Still needed?" before it is sent; without an answer it goes after 10 minutes, with a remark.
- When the phone is back, its copies are matched with the form: a request on the same sheet, of the same type, with the same time or words is joined
  with it, and a bib gets the phone's time. What only looks the same is marked on Resource Requests: **Same request** or **Keep both**.
- The log counts what a station is catching up on, and Timing says when nothing has come in from a station where bibs are overdue.

### Opening ECS without a connection

Needs **https**. While somebody is signed in, the browser keeps the program and a copy of the active event on the device, renewed every 5 minutes. So ECS
opens again without a connection: a laptop goes straight to the event, a phone offers the volunteer page of its station or full ECS.

- The red bar says from when the copy is ("As of 21:40"). New entries wait and are sent later; changes to what others also use are refused.
- The map and the text editor are files of their own, fetched right after the first page (`app/src/lib/later.jsx`), so the first page is there sooner on a weak link. A moment after the start everything is on the device.
- **Timing is closed while offline**, also when it was open: without the other stations its times would be wrong. Station Data Entry, Review, Event Report, Events, API Interface and ECS Configuration need a connection too, but one that is open already stays open, so nothing typed is lost.
- Not in the copy: other events, the history of each bib, the map background, and all but the latest 2000 log entries.
- The copy has the operators' contact details. It is removed on **Sign Out** or **Leave**, when the PIN changes, and after a week without a connection. The PIN itself is never in it.
- An event's sign-in is kept with it, so entries go out by themselves when the connection is back. An admin's is not: opened offline, ECS shows the event as an operator sees it, and asks to sign in again afterwards.
- Before leaving coverage, look for **Opens offline** in the sidebar, or under the event's name on the volunteer page. Somebody who only used the volunteer page has only that page offline.
- On an iPhone, add ECS to the Home Screen and sign in from there. The look of the bar with the clock is fixed at that moment: an icon from before January 2027 has to be deleted and added again to lose the blurred band. Make sure nothing is waiting to be sent first, deleting it can delete that too. Safari may clear what it stored for a site that was not used for 7 days.

### Paper Forms
Blank forms to print before the event: the **Station Relay Form** (same parts and order as Station Data Entry), a **Bib Log**, **Resource Requests** and a **Radio Log**.
Each page has the event, dates, net control callsign and time zone on it, and for a station its name, frequencies, miles and closing times. Print them again
after changing any of that. Choose the forms, the stations and the number of copies; a station that is closed is left out unless you tick it.

### ECS Configuration
For admins only, and for every event on the server: **branding** (names and logo in the app, names on reports and e-mails), the **sections of the sidebar**, the
**lists** people pick from (roles, position types and status, license classes, operator status, request and message types, frequency use and mode), the
aprs.fi key, the map tile server, the backup server, the admin PIN and the check for records without an event. Everybody can still arrange the sidebar on their own device with
**Edit Sidebar**, until an admin changes the sections. The name and icon of a page saved to a phone's home screen are fixed in `app/index.html` and
`app/public/manifest.json`.

### Working together
- **Communications Log:** *Radio Messages* shows radio traffic and the notes net control typed (yellow). *System Messages* shows what ECS wrote itself: resource
  requests, bib checks, tasks done and bulletins (violet, or the priority's color when urgent).
- **Offline:** a red bar across the top says when the server cannot be reached. What is on the screen may then be out of date. It checks every 15 seconds, so
  it can take up to about 25 seconds to notice a connection that died silently.
- **Briefing and ConOps** save themselves. If two people change the same text at once, the second one is shown both versions instead of overwriting the first.
- **Changes** on the Communications Log (admins only) lists log entries, bib entries and resource requests that were edited or deleted afterwards, with
  what they said before. It cannot be edited. Everybody on an event shares one PIN, so the callsign in it is what the device was set to, not proof.

### NCO tasks and alerts
The NCO Task Assistant keeps the things net control does again and again, per event. Tasks run on the event's clock, not from the last time somebody
pressed Done: either every so often (every 2 hours, counted from 00:15) or at set times of the day (06:00 and 18:00). An empty list offers ten standard
tasks, spread over the hour. **Done** covers everything up to now, or the next time if nothing is open, and is written to the event log.

Whoever is net control gets a card at the bottom right of every page 5 minutes before a task, when it is due, and when it is 5 minutes overdue, with a sound for
the last two. Net control is everybody in the mode Net Control or signed in with the admin PIN, the event's net control callsign, or an operator with the
role **Net Control Operator**: on an assignment during its times, or on the operator if there is no such assignment.
Under **Alerts on this device** it can also be always on or off. The page says why there are no alerts, and **Test alert** shows one. Cards only appear while the event is **Active**, and need ECS to be open in the browser.

### Map overlays (GPX / KML / KMZ)
On the **Map**, **Upload** adds a course, route or area file (GPX, KML, or zipped KML/KMZ) as an overlay: tracks, routes, areas
and waypoints are drawn on the map. The browser converts the file to small GeoJSON (no elevation or time; long tracks are simplified
to fit, 25 MB file limit) and stores it with the event. Each person can hide an overlay for themselves; styling, zooming and
deleting are shared. Uploading a file with the same file name replaces that overlay.

The palette button on an overlay opens its style: track and area color (8 presets or any color), waypoint color, and waypoint symbol
(diamond, circle, square or triangle). Waypoint color is **Auto** by default: a dark symbol on a bright track and a white one on a dark
track, each with a contrasting outline, so waypoints stand out from the line. Pick a color to override it, or press Auto to go back.
Overlays with more than 1000 waypoints draw them as plain dots for speed.

Every track, route and area in a file can also have its own color. Open the palette and use **Individual tracks**: each one uses the overlay
color until you pick another, **Reset** puts it back, and **Reset all** clears every override. Tracks are matched by name, so colors survive
replacing the file with a newer version that keeps the names. Tracks with no name, or with a name used more than once in the file, are matched by
their position in the file instead.
The eye next to each track turns it on or off on the map for everyone (the file keeps it, so it can be turned back on), and **Turn all off** or
**Turn all on** do the same for the whole file. Clicking a color square opens a small picker: 14 basic colors (one click saves), a box where you can type or paste a hex code such as
`#ff8800` (also `f80` or `FF8800`; press Enter or Use, or just paste), and **More colors** for the browser's full picker, which saves when you
close it. Escape or clicking away changes nothing.


A **position** can take its location from a waypoint instead of typed GPS: in Positions, set *Position Source* to
*Map waypoint (GPX/KML)* and pick the waypoint. When the file is re-uploaded the position moves with the waypoint (matched by name).
Waypoints are not turned into positions on their own, so a course file that also lists the aid stations does not create duplicates.
An event's export and import include its overlays. Behind your own reverse proxy allow request bodies of at least 8 MB.

### E-mail
Bulletins and ICS forms are sent through the service an admin chooses under **ECS Configuration**: Brevo's API, or PocketBase's
mailer (**Settings → Mail settings** in `/_/`, or `--smtp-*` at install), which is the default. Text messages use Brevo or Textbelt. With neither
set up, the UI reports that mail is not configured; nothing else is affected. Another service is one entry in
`pocketbase/pb_hooks/lib/notify.js`.

### APRS.fi
An admin enters the aprs.fi API key in the app: **ECS Configuration > aprs.fi position tracking**. The key is stored on the server and
never shown again (only its last 4 characters); **Poll now** checks it. A cron job polls every 5 minutes.
`APRS_FI_API_KEY` in `/etc/<name>/env` (or `--aprs-key` at install) still works as a fallback when no key is set in the app.

### Map tiles
An admin sets the tile server in the app: **ECS Configuration > Map tile server** (URL, optional API key, attribution, "darken").
Put `{key}` in the URL where the provider wants the key, e.g. `https://tiles.stadiamaps.com/tiles/alidade_smooth_dark/{z}/{x}/{y}{r}.png?api_key={key}`.
With nothing set the map uses the public OpenStreetMap tiles (no key), darkened. Every logged-in browser loads the tiles itself,
so the tile key is visible to operators; use the provider's domain restriction. For offline events point the URL at your own tile
server (`http://192.168.1.10:8080/tiles/{z}/{x}/{y}.png`). Marker icons are bundled locally.

## Operations

```bash
systemctl status ecs            # service state (the name is whatever you gave --name)
journalctl -u ecs -f            # logs
ecs-update                      # upgrade: pull, build, back up, restart, health check, roll back if unhealthy
```
**Backups:** taken hourly into `/var/backups/<name>` (kept 14 days) and before every update; copy that folder off the
machine. Restore steps are in [`docs/deployment.md`](docs/deployment.md). The database holds everything, including PINs in
clear text (as in the original), so treat backups as secrets.

## Development

```bash
# terminal 1: PocketBase with hooks + migrations
cd pocketbase && ECS_ADMIN_PIN=1234 pocketbase serve --http 127.0.0.1:8090 --dir ../.dev/pb_data \
   --hooksDir pb_hooks --migrationsDir pb_migrations
# terminal 2: UI with live reload (proxies /api to PocketBase)
cd app && npm install && npm run dev
```
`app/src/api/ecs.js` is the UI's data layer: `db.<collection>.list/filter/get/create/update/delete/subscribe` and
`callFunction(name, params)`. Lists that must stay current subscribe to realtime changes and refetch quietly.

## License

Source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE). You may use, modify and run it for
noncommercial purposes, including charities, clubs, schools and amateur-radio groups. Commercial use, including
offering it as a paid or hosted service, needs a separate license from the author. Southwest Community Radio System and
Tucson GMRS Association, Inc. use it free of charge under a grant from the author.

## Security

* Report vulnerabilities privately through GitHub's "Report a vulnerability" (Security tab) rather than a public issue.
* PINs are stored in clear text and access is PIN based, so run it behind HTTPS and treat it as an event tool, not a
  system holding sensitive personal data.
* Never commit `/etc/<instance>/` files, `pb_data` or legacy export CSVs; the `.gitignore` already excludes them.

## Notes

* Access is PIN based (admin PIN, per-event PIN); there are no individual user accounts.
* Documents are links to files hosted elsewhere.
* E-mail goes through your own SMTP server.
* Deleting an event cascades to all of its records in the database; no cleanup job is needed.
