# ECS Manual

ECS, the Event Communications System, is a net control suite for radio teams that support events such as ultra races, marathons and bike rides. This manual explains what it is for, how it is built, what each page does, and how to work with it in each role.

**Where to start**

| You are | Read |
|---|---|
| A volunteer with a phone at an aid station | [Volunteer](#volunteer), 5 minutes |
| A radio operator at an aid station | [Aide station operator](#aide-station-operator) |
| Net control | [Net control operator](#net-control-operator), then [When the connection is gone](#when-the-connection-is-gone) |
| Setting up an event, or running the server | [Admin](#admin) |
| Looking for one page or button | [The modules](#the-modules) |

> **Emergencies go by voice, always.** ECS keeps the record. It never replaces the radio call, and it can not tell you that somebody is safe.

**Contents**

1. [Intent](#intent)
2. [Architecture](#architecture)
3. [Basics for everybody](#basics-for-everybody)
4. [The modules](#the-modules)
5. [When the connection is gone](#when-the-connection-is-gone)
6. [Net control operator](#net-control-operator)
7. [Aide station operator](#aide-station-operator)
8. [Volunteer](#volunteer)
9. [Admin](#admin)
10. [Troubleshooting](#troubleshooting)
11. [Words used in ECS](#words-used-in-ecs)

---

## Intent

An event spread over many miles has one question that matters most: **where is everybody, and who needs something?** The answers are at the stations. They reach net control by internet where there is coverage, and by radio where there is none.

ECS keeps those answers in one place. It is built on a few principles:

- **The radio comes first.** ECS supports the net. Everything it does must still work when a station has nothing but a radio and a sheet of paper.
- **Losing the connection is normal.** Entries are stored on the device the moment they are made, with the right time, and sent later.
- **Nothing is counted twice.** The same entry may arrive by radio, as a text message and over the internet. ECS joins the copies. Where they do not agree, a person decides.
- **Nothing is dropped silently.** An entry that looks wrong is saved with a warning. An entry that was not sent says so.
- **People decide.** ECS reminds, compares and asks. It does not close a request, call a participant missing or switch servers on its own.
- **One PIN for an event.** Everybody on the team is trusted. Pages are arranged by role to keep things simple, not to keep people out.

ECS is not a dispatch system for emergency services, a race timing system for official results, or a tracker that knows where somebody is. It knows only what was logged.

## Architecture

### The parts

```mermaid
flowchart TB
  subgraph field["In the field"]
    phone["Phone<br/>Mobile Entry"]
    laptop["Station laptop<br/>Full ECS"]
    paper["Paper forms<br/>and a radio"]
  end
  subgraph nc["Net control"]
    ncpc["Net control laptop<br/>Full ECS"]
    pi["Backup server<br/>optional, for example a Raspberry Pi"]
  end
  subgraph server["Main server"]
    web["Web server<br/>https"]
    app["ECS server<br/>rules, tracking, reports"]
    db[("Database")]
    bak[("Hourly backups")]
  end
  phone -- internet --> web
  laptop -- internet --> web
  ncpc -- internet --> web
  paper -. voice .-> ncpc
  laptop -. "text over radio" .-> ncpc
  web --> app --> db --> bak
  pi -- "copies the event every 5 minutes" --> web
  ncpc -. "only when the main server is gone" .-> pi
```

| Part | What it does |
|---|---|
| **Main server** | One computer, in the cloud or your own, with the database and all rules. Everybody works on this one. |
| **The app** | The web pages. They run in any modern browser. Nothing has to be installed on a phone or laptop. |
| **The copy on the device** | The browser keeps the program and the active event, so that ECS opens and works without a connection. |
| **Backup server** | Optional. A second ECS at net control that keeps a copy of the event, and can take over for net control when the main server or the internet is gone. |
| **Paper** | Forms printed from ECS before the event, in the same order as the page where net control types them in. |

Technically the server is a single program, [PocketBase](https://pocketbase.io), with a SQLite database and the ECS rules in JavaScript. The app is built with React. There are no other services to run, which keeps it small enough for a Raspberry Pi. Maps, e-mail and aprs.fi positions come from outside, and the rest works without them.

### The ways an entry reaches net control

There are four, from best to last resort. They can be mixed at any time, and the same entry may travel more than one of them.

```mermaid
flowchart TB
  e("A participant comes in,<br/>or something is needed") --> q1{"Internet at<br/>the station?"}
  q1 -- yes --> a["1. Online<br/>sent within seconds"]
  q1 -- no --> b["Stored on the device"]
  b --> c["2. Sent later,<br/>when the device is back in range"]
  b --> d["3. As text or a file<br/>Winlink, VARA, fldigi, USB stick"]
  b --> f["4. Read out by voice,<br/>from the phone or from paper"]
  a --> g[("Net control's record")]
  c --> g
  d -- "Station Data Entry" --> g
  f -- "Station Data Entry" --> g
  g --> h["Copies of the same entry are joined"]
  h -- "they do not agree" --> r["Data Review:<br/>net control decides"]
```

### How double entries are prevented

- Every entry gets an identity of its own on the device. Sending it again, for example because the answer got lost, does not save it twice.
- Every sheet that is read out or sent as text has a **sheet code**. When the phone later comes online, its copies are matched with that sheet.
- A bib that is on a form and is already in ECS is left out, unless net control asks for it.
- Requests are joined only when they are clearly the same, such as the same sheet with the same words. What only looks alike is marked, and a person chooses **Same request** or **Keep both**.
- Copies that do not agree go to [Data Review](#data-review).

### Time

All times are 24-hour and in the **time zone of the event**, not that of the device. The clock on every page follows the server, so a phone with a wrong clock does no harm. An entry keeps the time it was made, also when it is sent hours later.

### Access and privacy

There are two kinds of PIN: one for each event, and the **admin PIN** for everything. There are no personal accounts.

- Whoever has the event PIN can see the event and change what is in it. Give it only to the team.
- **Operator**, **Station** and **Mode** are labels that people choose. They make the record useful, but are not proof of who did something.
- ECS holds names, phone numbers, e-mail addresses and notes about participants. Files, reports and copies hold them too.
- Text that is sent over the air is not encrypted. ECS uses bib numbers in it, and warns when a comment has a participant's name.

---

## Basics for everybody

### Sign in

```mermaid
flowchart TB
  s["Open the address of ECS"] --> t{"Who are you?"}
  t -- "Volunteer<br/>with a phone" --> m["Volunteer Mobile page"]
  m --> m2["Event, Event PIN,<br/>Continue"]
  m2 --> m3["My Station, My Callsign,<br/>Enter Volunteer View"]
  m3 --> me("Mobile Entry")
  t -- "Operator or<br/>net control" --> e["Event Access tab"]
  e --> e2["Event, Event PIN,<br/>Validate"]
  e2 --> e3["My Station, My Callsign,<br/>Proceed to ECS"]
  e3 --> fe("Full ECS")
  t -- Admin --> a["Admin tab,<br/>admin PIN"] --> fa("Full ECS, every event")
```

- The address of the page for volunteers ends in `/VolunteerMobile`. Send volunteers that link.
- Station and callsign are optional, but choose them. They are filled in on every form you use, and net control sees that your station is connected.
- After several wrong PINs, sign-in from your connection is blocked for a few minutes.

**On an iPhone:** open ECS in Safari, add it to the Home Screen, and sign in from that icon.

### The screen

The sidebar has the pages on the left. On a phone it is behind the menu button.

| In the sidebar | What it is |
|---|---|
| Clock | The time of the event |
| **Operator** and **Station** | Who and where you are. Press the pencil to change them, for example at a shift change |
| **Mode** | Which pages you see. See below |
| Red dot on a page | Something new there that nobody has acknowledged. At **Timing** (net control): somebody is late or overdue |
| Red dot on the menu button of a phone | One of the pages in the menu has a red dot |
| **Opens offline** | This device can open ECS without a connection. Look for it before you leave coverage |
| **Work offline** | A switch for a connection that comes and goes. See [Work offline](#work-offline) |
| **Manual** | This manual, in a window beside ECS, at the page you are on |
| **High Contrast** | For bright sunlight |
| **Edit Sidebar** | Your own order of the pages, on this device |
| **Sign Out** | Also removes the copy of the event from this device. Signing in again needs a connection |

### Modes

The mode decides which pages are in your sidebar and which of them you can change.

| Mode | For |
|---|---|
| **Net Control** | Whoever runs the net. Every page, and the alerts for net control tasks |
| **Station Operator** | The radio operator at a station |
| **Station Crew** | A volunteer without a radio |

**Anybody can switch, at any time, without a PIN and without a connection.** That is on purpose: when a station has to take over the net, nobody is locked out. A page you can only read has a button to switch.

A new event starts with this table. An admin can change it for each event, so your event may differ.

| Page | Net Control | Station Operator | Station Crew |
|---|---|---|---|
| Mobile Entry | Modify | Modify | Modify |
| Bib Entry | Modify | Modify | Modify |
| Resource Requests | Modify | Modify | Modify |
| Communications Log | Modify | Modify | Off |
| Bulletins | Modify | Read | Read |
| Data Exchange (radio) | Modify | Modify | Off |
| Paper Forms | Modify | Read | Off |
| Dashboard | Modify | Read | Off |
| NCO Task Assistant | Modify | Off | Off |
| Station Data Entry (radio) | Modify | Off | Off |
| Station Data Update (radio) | Modify | Off | Off |
| Station Connectivity | Modify | Read | Off |
| Data Review | Modify | Off | Off |
| Timing | Modify | Read | Off |
| Data Export | Modify | Off | Off |
| Map | Modify | Read | Read |
| Briefing | Modify | Read | Read |
| Schedule | Modify | Read | Read |
| External Documents | Modify | Read | Read |
| Radio Operations Plan | Modify | Read | Off |
| Positions / Stations | Modify | Read | Read |
| Radio Frequencies | Modify | Read | Off |
| Personnel | Modify | Read | Off |
| Personnel Assignments | Modify | Read | Off |
| Races | Modify | Read | Off |

About is there for everybody. Events and API Interface are hidden in the Station Crew mode. The Event Data Editor is there in the Net Control mode, for the tables whose page that mode can modify. ECS Configuration is for admins only.

---

## The modules

In the order of the sidebar. An admin can rename and rearrange the sections, and switch pages off for an event.

### Station Ops

#### Mobile Entry

The page for a phone: big buttons, one hand. It has four tabs.

| Tab | What you do there |
|---|---|
| **Bib Entry** | Type the bib on the keypad, then press **IN**, **OUT**, **DNF**, **DNS** or **FINISH**. With *Seen only* tracking there is one button, **SEEN**, in place of IN and OUT. A comment is optional |
| **Request** | Ask for something: type, what you need, priority, notes, then **Submit Request** |
| **View Reqs** | The requests and how far they are: Open, All or Fulfilled |
| **Lookup** | Find a bib by number or name, and see where it was last |

After each entry a line shows what was saved, with **Undo**. A bulletin that your station still has to acknowledge is at the top: press it to read it, then **ACK**. Someone who came from full ECS returns with **Back to ECS**, which opens the About page. On a phone that signed in here, **Leave** signs out.

#### Bib Entry

The list of all participants, with the same entries as the phone and more.

- **Quick update**: bib, station, comment and time. Leave the time empty for now, or fill it in for something that comes in late. Enter means **In**.
- **Filters**: All, Active, In station, DNS, DNF, Completed, and a search by bib or name.
- **Open a bib** for its history. Correct or delete an entry there. ECS works out again where the participant is.
- **Add Participant** and **Import CSV** put participants in. See [Admin](#3-races-and-participants).

ECS puts entries in order of their time, not of their arrival. A late entry never moves a participant back. An entry that does not fit, such as a station that is not on the course, is saved with a warning.

#### Resource Requests

Everything that stations ask for, from water to a ride for a participant who stopped (SAG).

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Pending: New Request
  Pending --> Approved: net control agrees
  Approved --> EnRoute: somebody is on the way
  EnRoute --> Fulfilled: delivered
  Pending --> Cancelled
  Approved --> Cancelled
  Fulfilled --> [*]
  Cancelled --> [*]
  state "En Route" as EnRoute
```

The status is a menu, so steps can be skipped.

- A new request has a red dot until somebody presses **ACK** or changes its status.
- Filter by status and type. Sort **Chronological** or **By Aide Station**. **My Aide Station** shows only yours.
- **Bulk edit** changes the status of several requests at once. Requests hidden by a filter are never changed.
- **Same request** or **Keep both** appears when two requests look alike, for example one by radio and one from a phone.

Priorities are Routine, Urgent and Emergency. Write an emergency down here after you called it in by voice.

#### Communications Log

The record of the net.

- **Radio Messages**, which is what you see first, has radio traffic, what came in on Station Data Entry, and the notes of net control in yellow. **System Messages** has what ECS wrote itself: requests, bib checks, finished tasks, bulletins. **All** has both.
- **Radio Traffic**: from, to, priority, kind of message and text. Enter sends it.
- **NCO Note**: something for the record that was not said on the air.
- **ACK** says that somebody has seen a message. Messages by net control need none, unless the event is set that way.
- **Changes** (admins) lists what was edited or deleted afterwards, with what it said before.

#### Bulletins

Official messages to everybody, on the form ICS 213. Search and read them here, and print one, all or a list.

**Issue bulletin** opens the form. The number is suggested. Issuing e-mails it to every operator with an address, if the server can send mail, and puts a line in the log. Bulletins can be read offline.

**Who has it?** Every bulletin shows how many of the open stations have it. There are three ways to count:

- **ACK:** someone at the station reads it and presses **ACK**. This works offline too; it is sent later. A red dot at Bulletins in the sidebar means that your station still has to do this. Mobile Entry shows the bulletin itself, with the button.
- **By radio:** net control reads it on the air, opens the bulletin, and presses the name of the station. **undo** takes that back.
- **By text:** a station that answers with a message after it loaded a Station Data Update has the bulletins in that update. ECS counts it by itself.

Closed stations and net control do not count.

**Withdraw** and **Replace** (net control) are for a bulletin that is not right anymore. It stays in the list, crossed out, with the reason. **Replace** opens a new bulletin with the old text, and every station has to ACK the new one. Stations without internet get it with their next Station Data Update, so for anything that matters, also say it on the air.

#### Data Exchange (radio)

For a station with a computer and a radio program, but no internet. It turns what is waiting on the device into a short text, and reads what net control sends back. ECS does not control the radio: you copy the text or save the file, and send it with Winlink, VARA, fldigi or a USB stick.

- **To net control**: choose your station, press **Make message**, then copy the text or save the file and send it. Net control answers with a **confirmation code**. Enter that, and press **Confirmed**.
- **From net control**: paste an update, or drop the file, and press **Load**.

Every line has a check code. If a line arrives damaged, net control names it and you send only that one again. See [Text over the radio](#text-over-the-radio).

#### Paper Forms

Print these **before** the event. The station's name, frequencies, miles and closing times are filled in.

| Form | Use |
|---|---|
| **Station Relay Form** | Everything to read to net control: 10 requests, 20 bibs, 3 messages. Same order as Station Data Entry |
| **Bib Log** | Only bibs, 52 to a page |
| **Resource Requests** | Only requests, 25 to a page |
| **Radio Log** | Messages sent and received, 27 to a page |
| **When the connection is gone** | What to do, on one page, to keep with the radio |

**Sheet** at the top of a form is only its page number. Number the sheets of each form yourself: 1, 2, 3 and so on, for every station from 1 again. A new day goes on counting. It is not a sheet code: those come from a phone (see [Words used in ECS](#words-used-in-ecs)).

It also prints the **ICS forms**, filled in from ECS as it is at that moment: 201 Incident Briefing, 204 Assignment List, 205A Communications List, 213 General Message, 213RR Resource Requests and 309 Communications Log. Forms 201, 204 and 205A can be e-mailed to all operators.

### Net Control

#### Dashboard

The event at a glance: counts of personnel, stations, assignments and messages, whether an emergency is open, and the state of each operator and station. The cards and lists open the page behind them.

**The event so far** shows what everybody did together: participants tracked, times logged, miles covered, the typical pace, radio messages, requests fulfilled, stations reporting, people logging, the busiest station, and who is out front in each race. Good to read out on a quiet net.

- **Typical pace** is the one in the middle: half of the participants are faster, half slower. One typing error does not move it. Entries that Timing questions are not counted.
- **Out front** is from what stations logged. It is not an official result, and it has bib numbers only.

#### NCO Task Assistant

Reminds net control of what returns again and again, such as an hourly check-in or a shift change.

- **Add task**: every so often, or at set times of the day. An empty list offers ten standard tasks.
- A card appears on every page 5 minutes before a task, when it is due, and when it is 5 minutes overdue. The last two have a sound.
- **Done** takes care of it, and puts it in the log.
- **Alerts on this device**: Automatic (for whoever is net control), Always or Never. **Test alert** shows one.

Alerts need ECS to be open in the browser, and the event to have the status Active.

#### Station Data Entry (radio)

Where net control types what a station reads out, or loads what it sent as text.

1. Choose the **Station** and fill in **Read by**. Fill in the **Sheet code** if the station reads from a phone. When it is missing or wrong, ECS finds the sheet by the lines that match, and asks about the others in Data Review when the phone is back.
2. Type the requests, bibs and messages. Enter goes to the next row, and Ctrl+Enter saves.
3. **Save form**. The whole form is saved, or nothing.
4. Read back the 3-digit **confirmation code**.

For text, press **Load text or file**. The page fills itself, and nothing is saved until you have looked at it. **Received forms** lists everything that came in this way.

#### Station Data Update (radio)

The way back: makes a text for a station without internet. It has the participants who are due there, bulletins, messages for that station, the state of its requests, closing times, assignments, frequencies and the confirmation codes of its messages.

Choose the station, **everything** or **only what changed**, and **Make update**. Send the text by radio. The station loads it on Data Exchange. When in doubt, send everything.

#### Station Connectivity

Which stations are connected, who is signed in there, and when they were last heard.

| Word | Meaning |
|---|---|
| **Live** | A device with that station has ECS open |
| **Intermittent** | The connection was lost three times or more in the last hour |
| **Dead for 12 min** | Nothing for that long. A phone with its screen off also looks like this |
| **Never connected** | No device with that station has been online |

**Last heard** counts the radio too: a form, a message, or an entry in the log from that station. With a [backup server](#the-backup-server), its state is on this page as well.

#### Data Review

Entries that reached net control in two versions that do not agree, for example bib 117 by radio and 171 from the phone. Both are shown next to each other. **The record of net control stays until you decide**, so this can wait for a quiet moment.

| What you see | Usual cause |
|---|---|
| Two times more than 5 minutes apart | Read or typed wrong |
| A bib on the form that is not on the phone's sheet | Heard wrong |
| Net control changed or deleted an entry before the phone's copy came in | A correction that the phone does not know |
| The same bib at two stations in one minute | The form was saved for the wrong station |
| Two requests that look the same | Entered by two people |

Choose **Keep NCO record** or **Keep device record**. Every decision is in the log.

#### Timing

Who to check on. ECS works out when each participant should reach the next station, from their last sighting and their own pace, and compares that with the clock and with the closing times.

```mermaid
flowchart TB
  s["Last seen OUT at a station"] --> p{"Arrived at the next one<br/>when expected?"}
  p -- yes --> ok["New sighting,<br/>the clock starts again"]
  p -- "45 min past" --> late["Late<br/>often just a nap"]
  late -- "60 min past" --> od["Overdue<br/>on the list to check"]
  od --> c["Check: ask the stations<br/>on both sides, by radio"]
  c --> r1["Seems OK, or Resting<br/>off the list for a while"]
  c --> r2["No contact<br/>stays on the list"]
  c --> r3["Needs help, or Search started<br/>stays on top until closed"]
```

- **Overdue**: should have been at the next station a while ago.
- **Too long in a station**: logged IN more than 4 hours ago, and no OUT. Ask the station. If they left, press **Check**, **Has left**, and give the time. If they sleep there, press **Resting**.
- **Behind**: not expected to make a closing gate. It also shows by when a participant in a station has to leave.
- **On the way** and **In a station**: everybody else.
- **Check these entries**: a last entry that can not be right, or a bib that two or more stations on the way did not see although they logged others. Until you decide, the participant stays overdue. Press **Entry is right**, or delete it.
- **Check** records what you found out. "Seen near mile" starts the clock from there.
- **Timing report**: the same for everybody, to print.

The minutes are set for each race. Timing needs a race with a start time, a course and an expected pace. **It is closed while you are offline**, because without the other stations its times would be wrong.

Three or more overdue at one station often means that the station stopped reporting. Call the station first.

#### Data Export

- **Report with everything**: the whole event as one page, to read or print. Long for a big race.
- **Save event file**: the whole event as a file, to keep, move or copy. It has names, phone numbers and the PIN in it, so keep it as you would those.
- **Import an event** (admins): as a new event, or in place of the active one.

### Event Info

#### Map

All positions, with their state and operator. **Operators** also shows the operators who have a location of their own, for example through aprs.fi. **GPX** saves the positions as a file for a GPS or another map. **Upload** adds a course or area from a GPX, KML or KMZ file. The eye hides one on your own screen. Colors and symbols can be set for each overlay and each track. The background needs internet.

#### Briefing

One text for everybody: safety, weather, course conditions, who to call. It has headings, pictures and tables, and saves itself. If two people change it at once, the second one sees both versions.

#### Schedule

Who is where, and when, as bars on a time line. Drag a bar to move it, drag an edge to change its length, and click an empty row to add a time. It works in steps of 15 minutes and saves itself. It shows the same times as Personnel Assignments and Positions / Stations.

#### External Documents

Opens the shared folder of the event, such as Google Drive or OneDrive, in a new tab. An admin sets its address in the event. It needs internet.

#### Radio Operations Plan

How the frequency plan works and how traffic is handled. The page is titled *Concept of Operations*. It is part of the ICS 205A, and saves itself.

#### Positions / Stations

Every station and other post: ID, type, frequencies, times, status, equipment, and when it was last in contact. The location can be typed, taken from a waypoint on the map, or followed through aprs.fi. Close a station by setting its status to **Closed**.

#### Radio Frequencies

Channels with frequency, tone, offset, mode and use. **ICS 205A** opens the printed form.

#### Personnel

The list of operators, titled *Operator Roster*: callsign, name, phone, e-mail, license, role and status. **Mode at sign-in** is the mode that somebody starts with who chooses this callsign. Without one, that is Station Operator.

#### Personnel Assignments

Who works where, in which role, and from when to when. View them by station or by operator.

#### Races

One race for each distance or start: name, label, color, start time, paces and limits. Under it is the **course**: the stops in order, each with a mile and a cutoff. A station that is passed twice is listed twice.

- **Draft from a track** makes a first version from a track on the map.
- **Repeat a section** adds laps.
- **Save course** saves the course as a whole.

### ECS Management

#### Events

The list of events. Admins create, edit, duplicate and delete them here. See [Admin](#admin).

#### Event Data Editor

Personnel, assignments, frequencies and positions as tables, to enter or change a lot at once. The pages themselves are quicker for a single change. It is there in the Net Control mode and for admins, and needs a connection.

- **Type** in any cell. The last row is always empty, for a new one. Enter goes down, Tab goes right, Ctrl+D copies the cell above, Esc takes a change back.
- **Paste** from Excel or Google Sheets. With a line of headings, every column finds its place, and a callsign, name or ID that is in the table already is filled in, not added again. Without headings, the cells go where you paste them.
- **Load CSV** does the same with a file, and **Download CSV** gives you one to work on in a spreadsheet. An empty cell in a file does not erase what ECS has.
- **Select rows** to fill in one value for all of them, or to delete them.
- **Nothing is changed until you press Save**, and then the whole table is saved, or nothing. What is not saved yet stays while you look at another page, but not when you close the browser.

A yellow cell has a problem, with the reason under it. Save works again when there are none. If somebody else changed the same cell meanwhile, choose **Keep mine** or **Take theirs**.

Times are in the time zone of the event, such as `2027-04-03 18:30` or `4/3/2027 6:30 PM`, with the month first. Fill in frequencies before positions, and personnel and positions before assignments, because those refer to them. When you change a callsign or the name of a position, here or on its own page, its assignments get the new name too. So do a position's open resource requests, and the event's net control callsign. Messages, and requests already fulfilled or cancelled, keep the name that they were made with.

#### ECS Configuration

For admins, and for the whole server: branding, sidebar sections, the lists people pick from, aprs.fi, map tiles, the backup server and the admin PIN. See [Server settings](#server-settings).

#### API Interface

- **Reports**: addresses of the ICS forms, which open without signing in. Share them only with people who may see the event. A new event PIN makes new addresses.
- **AI connector (MCP)**: lets an AI assistant read this event and answer questions about it. It is off until an admin turns it on. It can not change anything, but what it reads goes to that AI service, including names and phone numbers.

#### About

What ECS is, with links to the main pages.

---

## When the connection is gone

### What happens by itself

```mermaid
sequenceDiagram
  actor V as Volunteer
  participant P as Phone
  participant R as Station's radio operator
  participant N as Net control
  participant S as Server
  V->>P: 42, IN
  Note over P: No connection.<br/>Stored with its time
  Note over P: After 15 min:<br/>keep a paper log, tell the radio operator
  Note over P: After 60 min, or sooner if asked:<br/>Show radio operator
  P->>R: Sheet CB-A7
  R->>N: Reads the sheet by voice
  N->>S: Station Data Entry, Save form
  S-->>N: Confirmation code 417
  N-->>R: "Four one seven"
  R->>P: Enters 417
  Note over P,S: Later, back in range
  P->>S: Sends its own copy
  Note over S: Same sheet, same bib:<br/>joined, not doubled
```

- A **red bar** at the top says that there is no connection, and from when the data on the screen is. It can take up to 25 seconds to appear.
- **Entries go on**: bibs, requests, messages and notes wait on the device, and a counter shows how many. They are sent when the connection is back **and ECS is open**.
- **Changes to what others also use are refused** with a notice. That includes the status of a request, assignments, edits and deletes.
- An emergency says **NOT SENT, use the radio** until it is sent or read out.
- A request older than 30 minutes asks *Still needed?* before it goes.

The 15 and 60 minutes can be changed for each event.

### Before you leave coverage

1. Sign in, with your station and callsign.
2. Wait for **Opens offline** in the sidebar, or under the event's name on a phone.
3. Do not sign out. Signing in again needs a connection.

This needs an address with `https`. Without it ECS works only as long as the page stays open.

### Work offline

A connection that comes and goes is worse than none: every page waits. Press **Work offline**, at the bottom of the sidebar. ECS then uses only the copy on the device, and an **amber bar** says so. Press **Go online** to send what waited and to get the latest.

### Read out by voice

1. On the phone: **Show radio operator**. A sheet opens with a **sheet code**, such as `CB-A7`.
2. Read the sheet code, then the lines. Tap each line when it is read.
3. Net control types it in and reads back a **confirmation code**. Enter it on the phone.

From paper it is the same, without a sheet code: net control leaves **Sheet code** empty. Say the number of the sheet, such as "sheet 2", so that both of you know which one it is. Write the confirmation code on the form.

### Text over the radio

```mermaid
sequenceDiagram
  participant ST as Station without internet
  participant NC as Net control
  ST->>NC: Data Exchange: text with sheet code 02-A7
  Note over NC: Station Data Entry,<br/>Load text or file, look, Save form
  NC->>ST: Station Data Update:<br/>update 5, confirms 02-A7
  Note over ST: Data Exchange,<br/>From net control, Load
```

An update is only to look at. It shows as "net control" on the station's pages until the station is online again, and is never sent back.

### The backup server

This is for the other case: not one station, but **the main server or net control's own internet** is gone. It is optional, and an admin sets it up.

Why net control does not simply work offline like everybody else: offline, a device has only its own entries. Net control needs the entries of all stations together, for Timing, requests and the log, often on more than one computer. The backup server gives net control a real server on its own network.

```mermaid
stateDiagram-v2
  direction LR
  Copy: Copy<br/>reads along, every 5 min
  Local: Net control works<br/>on the backup server
  Copy --> Local: Go local
  Local --> Copy: Go back
  note right of Copy
    Everybody works on the main server
  end note
  note right of Local
    Stations work offline and relay by radio
  end note
```

**Nothing switches by itself. ECS asks, and net control decides.**

```mermaid
sequenceDiagram
  participant NC as Net control
  participant M as Main server
  participant B as Backup server
  participant S as Stations
  loop every 5 minutes
    B->>M: Anything new? Takes a complete copy
  end
  Note over M: The connection is gone
  Note over NC: "Net Control link offline", with a clock.<br/>After 3 min: "Switch to local backup?"
  NC->>B: Open local backup, sign in, Go local
  NC->>S: Voice: work offline and relay by radio.<br/>Repeat what you entered after 14:05
  S->>NC: By voice, or as text
  NC->>B: Station Data Entry
  Note over M: The connection is back, steady for 5 min
  Note over NC: ECS asks whether to go back
  NC->>B: Go back, look at the preview
  B->>M: All of the work, or nothing
  NC->>S: Voice: net control is back. Go online
  NC->>M: Works here again
```

- Stations may come online before or after that, in any order. The result is the same.
- What was changed on both sides is shown to net control, who chooses before anything is sent.
- If the link drops halfway through **Go back**, the main server has nothing of it, and net control goes on locally. Try again later. Nothing is done twice.

With more than one backup server, one is meant for net control. The others show **Take over**, for when the first one fails too.

---

## Net control operator

You run the net. ECS is your log, your list of open items and your memory.

### Before your shift

1. Sign in and set your **Operator** in the sidebar. Set **Mode** to **Net Control**.
2. Read the **Briefing**, the last bulletins, and the open requests.
3. Open **NCO Task Assistant** and press **Test alert**. Turn the sound on.
4. Look at **Station Connectivity**: who is connected, and who will report by radio?
5. With a backup server: open its address once, sign in, and leave that tab open.
6. Have paper at hand: the Radio Log, some Station Relay Forms, and *When the connection is gone*.

### During the shift

```mermaid
flowchart TB
  a["Listen and log<br/>Communications Log"] --> b["Requests<br/>ACK, approve, follow up"]
  b --> c["Overdue and behind<br/>Timing"]
  c --> d["Quiet stations<br/>Station Connectivity"]
  d --> e["Tasks and reviews<br/>when it is quiet"]
  e --> a
```

Red dots show where something is waiting. The one at **Timing** flashes while somebody is late or overdue. It stops when you press **Check** and say that they are all right for now, or when they are seen again. Keep the **Communications Log** or **Timing** open, whichever is busier.

| This happens | Do this |
|---|---|
| **A station calls with traffic** | Communications Log, Radio Traffic: from, to, priority, text |
| **A station reads its list** | Station Data Entry. Save, and read back the confirmation code |
| **A text or file comes in** | Station Data Entry, **Load text or file**. Look it over, save, and send a Station Data Update back |
| **A station needs something** | Resource Requests. If the station did not enter it, make the request yourself, with its name |
| **A request is under way** | Set **En Route**, and **Fulfilled** when the station confirms it |
| **Everybody has to know** | **Issue bulletin**, and read it on the air for stations without internet. Press each station that answers, and look later who is still missing |
| **A bulletin was wrong** | Open it in Bulletins: **Replace** or **Withdraw**. Say it on the air too |
| **Two versions of an entry** | Data Review. Ask the station when you are not sure |
| **You made a mistake** | Correct the entry where it is. Do not add a second one |

### An emergency

1. Handle it by voice. Clear the net, and call emergency services as your plan says.
2. Log it in the Communications Log with the priority **Emergency**.
3. Make a request if something has to be sent, and follow it there.
4. If it is a participant: **Timing**, **Check**, *Needs help*. They stay on top of the list until you close it.

### A participant is overdue

1. Look at the card: last seen where and when, and at which pace they were expected.
2. Call the **next** station: did they pass without being logged?
3. Call the **last** station: did they really leave, or did they stop there?
4. Press **Check** and record what you found, also when you found nothing.
5. When several are overdue at one station, suspect the log first, not the participants.
6. Follow your event's plan for a search. *Search started* keeps the bib on top.

### A participant is in a station for too long

1. Call the station: is the participant there?
2. Yes: **Check**, **Resting**, for as long as they expect to stay.
3. No: ask when they left. **Check**, **Has left**, with that time. The clock to the next station starts from there, so they may be overdue at once.
4. Nobody knows: treat them as overdue.

### A station is quiet

1. Station Connectivity: is it *Dead*, and when was it last heard?
2. Call it by radio. Ask for its list if it has entries waiting.
3. If it stays quiet, try the backup frequency, then the phone number under **Personnel**.

### Your own connection is gone

- **Short, or no backup server:** carry on. Your entries wait on your computer. Timing is closed. Keep the overdue list on paper.
- **Longer, with a backup server:** ECS asks after 3 minutes. Then:
  1. Press **Open local backup**. Sign in there with the event PIN, and press **Go local**.
  2. Say on the radio: *"All stations, net control is local. Work offline and relay by radio. Repeat what you entered after"* and the time that ECS shows.
  3. Work as always, with Station Data Entry for what comes in.
  4. When ECS says that the main server is back and steady, pick a quiet moment and press **Go back**. Read what it will do, and answer its questions. A list with a clock shows how far it is. Leave the page open until it says that it is done.
  5. Say on the radio: *"All stations, net control is back. Go online."*
  6. Go on at the main address, and look at Data Review.

If net control's place itself is lost, any station with a connection can take over: set **Mode** to **Net Control** and announce it.

### Handing over

1. Finish open data entry and reviews, or point them out.
2. Write an **NCO Note** with what is pending: open requests, checks that are running, stations without a connection.
3. The new operator changes **Operator** in the sidebar, or signs in on their own computer.
4. Announce the change on the net.

### After the event

Check that no station has entries waiting. Print or save the ICS 309 and the report with everything, and ask an admin to close the event.

---

## Aide station operator

You are the link between your station and net control. Your mode is **Station Operator**.

### Before you go

1. Sign in on your laptop or phone with your **Station** and **Callsign**.
2. Wait for **Opens offline**.
3. Take paper: Station Relay Forms, a Bib Log, a Radio Log, and *When the connection is gone*.
4. Look up your frequencies, your shift and your closing time under **Radio Frequencies**, **Personnel Assignments** and **Positions / Stations**.
5. If you will send text by radio, try **Data Exchange** with net control once.

### When you arrive

1. Check in with net control **by voice**, also when you have internet.
2. Look at the top of ECS. No bar means that you are online.
3. Help the volunteers sign in on Mobile Entry with the right station. A wrong station is the most common mistake.
4. Agree who logs bibs: **one person for each direction or gate**, and not two for the same participant.

### During the event

| This happens | Do this |
|---|---|
| **A participant comes in or leaves** | Mobile Entry or Bib Entry: **IN** when they arrive, **OUT** when they leave. With *Seen only*, one tap |
| **A participant stops** | **DNF**, with a comment. Make a **SAG** request if they need a ride |
| **You need something** | Resource Requests, **New Request**. For anything urgent, call too |
| **A red dot at Bulletins** | Open Bulletins, read it, tell the crew, and press **ACK** |
| **You hear traffic for your station** | Communications Log. Press **ACK** when you have seen a message |
| **You logged something wrong** | Press **Undo** right away, or open the bib and correct its history |
| **You missed a participant** | Bib Entry with the time you saw them, as well as you know it |
| **Net control asks about a bib** | **Lookup** or Bib Entry, then ask the crew. Answer by voice |

**OUT matters as much as IN.** Timing starts the clock when a participant leaves. Without it, net control does not know that somebody is between stations, and only asks after 4 hours.

### Without a connection

Keep logging as before. What you enter is stored with its time.

```mermaid
flowchart TB
  a["Red bar: no connection"] --> b["Keep logging on the device"]
  b --> c{"Comes and goes?"}
  c -- yes --> d["Press Work offline"]
  c -- no --> e["Start a paper log after 15 min"]
  d --> e
  e --> f["Tell net control by voice<br/>that you will relay"]
  f --> g{"Radio program<br/>on a laptop?"}
  g -- yes --> h["Data Exchange:<br/>send the text"]
  g -- no --> i["Show radio operator:<br/>read the sheet by voice"]
  h --> j["Enter or receive<br/>the confirmation code"]
  i --> j
  j --> k["Repeat each hour,<br/>or when net control asks"]
```

- Each sheet has only what was not confirmed yet, so you do not repeat yourself.
- Say bibs digit by digit: "one one seven".
- When the connection is back, leave ECS open until nothing is waiting. What you already read out is not counted twice.

**When net control says "work offline and relay by radio"**, press **Work offline**, even if your own internet is fine. Read out again what you entered after the time that net control gives. When it says "go online", press **Go online**.

### When the station closes

1. Ask net control whether anybody is still expected.
2. Check **In station** on Bib Entry. Everybody there needs an **OUT** or a **DNF**.
3. Make sure that nothing is waiting on any phone. What is still on a phone that goes home does not reach net control.
4. Ask net control to set the station to **Closed**, and check out by voice.
5. Keep the paper forms, with their confirmation codes, for net control.

---

## Volunteer

You log participants and ask for what your station needs. All you need is a phone. **You can not break anything**, and mistakes are easy to correct.

### Start

1. Open the link you were given, choose the event, type the PIN, and press **Continue**.
2. Choose **your station** and, if you have one, your callsign. Press **Enter Volunteer View**.
3. Wait until it says **Opens offline** under the event's name. Now it also works without coverage.
4. Keep the page open, and keep your phone charged.

### Log a participant

1. Check that the name of **your station** is above the keypad.
2. Type the bib number.
3. Press a button:

| Button | When |
|---|---|
| **IN** | The participant arrives |
| **OUT** | The participant leaves |
| **DNF** | The participant stops and does not go on. Tell the radio operator |
| **DNS** | The participant never started |
| **FINISH** | The participant crosses the finish line |

Is there one button **SEEN** instead of IN and OUT? Press it once for each participant.

4. Look at the line that appears. Wrong number? Press **Undo**.

You can not read the bib? Ask the participant. Do not guess. A bib that ECS does not know is saved too, and net control sorts it out.

### Ask for something

Press **Request**, choose what kind, say what you need and how much, and press **Submit Request**. Under **View Reqs** you see whether it was approved and is on its way.

> **Somebody is hurt or in danger?** Tell the radio operator at once. Do not wait for the app. Without a radio operator or a radio, call 911.

### If the phone says there is no connection

Carry on. Your entries are saved on the phone with the right time.

- Do **not** press Leave: signing in again needs a connection. Do not clear the browser or delete the ECS icon: that deletes what is waiting.
- After a while the phone asks you to keep a paper list as well, and to tell the radio operator.
- When the radio operator asks, press **Show radio operator** and hand over the phone. They read the list to net control.
- Before you go home, open the page once with a connection, until nothing is waiting.

### Somebody else takes over

Tell them where you are. On their own phone they start at step 1. On your phone, press **Leave** when nothing is waiting, and let them sign in.

---

## Admin

You set up events and look after the server. Sign in on the **Admin** tab with the admin PIN. You see every event and every page. Choose a **Mode** in the sidebar to see what others see.

### Set up an event

```mermaid
flowchart TB
  a["1. Event<br/>name, times, PIN"] --> b["2. Frequencies<br/>and positions"]
  b --> c["3. Map, races<br/>and participants"]
  c --> d["4. People<br/>and assignments"]
  d --> e["5. Briefing, plan<br/>and tasks"]
  e --> f["6. Test<br/>and print"]
  f --> g["7. Status<br/>Active"]
```

Did you do this event before? **Duplicate** it in Events. Frequencies, positions, operators, assignments, races, tasks and the map come along. The log, requests, bibs and bulletins do not. The copy gets a new PIN.

#### 1. The event

**Events**, **New Event**.

| Field | Advice |
|---|---|
| Event Name, Incident Name, Location | On every form and report |
| Start and End | The ICS forms and the schedule use them |
| Timezone | Arizona has no daylight saving time, and has a choice of its own |
| Net Control | The callsign of the net. Messages from it need no ACK, and it gets the NCO alerts |
| Bib tracking | **In and out** tells you who is between stations. **Seen only** is quicker when participants do not stop |
| Offline times | Standard: paper log after 15 minutes, read out after 60. Use shorter times for a short race |
| Event PIN | Always set one. Without a PIN anybody with the address can open the event. Use a different one for each event |
| Status | Planning, Active, Completed or Archived. NCO alerts work only when it is **Active** |
| Documents URL | The shared folder behind External Documents |
| Pages by mode | Off, Read or Modify for each page and mode. Start with the standard, and switch off what you do not use |
| Backup server | **Keep a copy**, if you have one |

#### 2. Frequencies and positions

Enter the **Radio Frequencies** first, because positions refer to them. Then add each position, with a short and unique ID. Net control is a position too, of the type *Net Control*.

#### 3. Races and participants

1. Upload the course on the **Map**.
2. **Races**, **Add race**: start time, expected pace, and the limits for *too fast* and *fastest reasonable*.
3. **Draft from a track**, then check every stop, mile and cutoff. Press **Save course**.
4. **Bib Entry**, **Import CSV** for the participants. A column `race` with the name or label of the race puts each participant in the right one.

Without a race and a course, bibs can still be logged, but there is no Timing.

The quality of Timing depends on the miles, the start time and the paces. Check them twice.

#### 4. People

For a long list, paste it into the [Event Data Editor](#event-data-editor), which also has assignments, frequencies and positions. Or add operators one by one under **Personnel**, with their phone number and e-mail. Set **Mode at sign-in** to Net Control for the net control operators. Then make the **Personnel Assignments**, or drag them in the **Schedule**.

#### 5. Briefing, plan and tasks

Write the **Briefing** and the **Radio Operations Plan**. Fill the **NCO Task Assistant**.

#### 6. Test and print

- [ ] Sign in with the event PIN, on a phone and on a laptop.
- [ ] Log a bib, make a request and send a message. Delete them afterwards.
- [ ] Put the phone in flight mode, and do it again.
- [ ] Read one sheet over the radio, and load one text message if stations will use that.
- [ ] Look at Timing with a few entries.
- [ ] Print the Paper Forms for every station, and ICS 204 and 205A for net control.
- [ ] Check the mail. Do this in a practice copy with only your own address: a bulletin goes to every operator.
- [ ] With a backup server: see that its copy is recent, and practice **Go local** and **Go back** with a copy of the event.

To practice without touching the real event, save it as an event file, and import that as a new event.

#### 7. Go

Set the status to **Active**. Send the address and the PIN to the team, and the address for volunteers to the stations.

### Close an event

1. See that nothing is waiting: Station Connectivity, Data Review, open requests.
2. Press **Save event file**, and print what you need to keep.
3. Set the status to **Completed**, and later to **Archived**.
4. Change the event PIN. That signs everybody out and ends the report addresses and the AI connector.
5. Delete the copies on backup servers.

### Server settings

**ECS Configuration** is for every event on the server.

| Section | What it does |
|---|---|
| **Branding** | Names and logo in the app, on reports and in e-mails |
| **Sidebar** | Sections and order for everybody. Saving replaces what people arranged for themselves |
| **Lists** | Roles, types, statuses and the like. The first one is filled in on new records. Renaming also changes existing records |
| **E-mail and text messages** | Which service sends them, its key, and the sender. **Send test** tries it. See below |
| **aprs.fi position tracking** | The API key. **Poll now** tests it |
| **Map tile server** | Another background, or your own tile server for an event without internet |
| **Backup server** | Keys, copies and states. See below |
| **Admin PIN** | Change it here. Everybody signed in as admin has to sign in again |
| **Data check** | **Check now** finds and repairs links to records that no longer exist |

**E-mail** goes through [Brevo](https://www.brevo.com), or through the mail server that is set up in the database admin (`/_/`, Settings, Mail settings). Until somebody chooses otherwise, it is the second. **Text messages** go through Brevo or [Textbelt](https://textbelt.com), and are off until you turn them on. Who gets what is set per event: see [Who is told](#who-is-told).

For Brevo:

1. In your Brevo account, verify the address that mail is to come from, and make an API key.
2. Paste the key under **ECS Configuration**, choose Brevo, enter the sender, and **Save**.
3. **Send test** to your own address.

**Textbelt** needs no registration: buy a key there, paste it in, choose Textbelt for text messages, **Save**, and **Send test**. The test says how many texts are left. Texts come from numbers that Textbelt shares between its customers, and a text with a web address needs their permission first. Text only people who agreed to it.

For text messages to numbers in the US and Canada, Brevo first wants a toll-free number registered and approved, and they cost credits. Allow time for the approval.

The key is kept on the server and is not shown again. It is not in event files or on a backup server, so a backup server sends nothing by itself.

### Who is told

**Edit** on an event, and **New Event**, open a page of their own. **Save** and **Cancel** stay at the top, and ECS asks before leaving with changes that are not saved.

Under **Events**, **Edit**, an admin sets who is e-mailed or texted, under **Notifications**.

| List | Goes out | To start with |
|---|---|---|
| **Anything marked Emergency** | Radio messages and requests with that priority | Nobody |
| **Medical** | Radio messages and requests of that type | Nobody |
| **Resource requests** | Every new request, medical ones too | Nobody |
| **Bulletins** | When one is issued | Everyone with an address |
| **Reports and forms** | ICS forms mailed from Paper Forms | Everyone with an address |

- Choose **Only these roles and people** to make a list. Add roles, people or both, and tick **Email**, **Text** or both for each. Addresses and numbers are those under Personnel.
- A role means whoever has it at the time something is sent: on their Personnel record, or on a shift under Assignments that is not completed or cancelled. Shift times are not looked at.
- Somebody who is on a list more than one way gets one e-mail, and one text if Text is ticked anywhere for them.
- **Wording** sets the subject and the text. `{message}` stands for the whole entry. Also: `{event}`, `{type}`, `{priority}`, `{station}`, `{from}`, `{to}`, `{time}`, `{link}`, and for bulletins `{subject}` and `{number}`. A line like `Station: {station}` is left out when there is none.
- `{link}` opens the request, message or bulletin in ECS. Whoever follows it signs in as usual, with the event's PIN. The default wording of alerts and bulletins has it. On a server without a public address it is the address the lists were set up from.
- Textbelt sends no links without its approval, so ECS leaves them out of its texts. Textbelt also does not allow its service to be used for emergencies or anything that affects life safety: do not use it for those lists.
- Alerts go out within a minute, once per entry and person. Editing the entry later does not send it again.
- They come from the main server, so what a station entered offline goes out when it arrives. **Nothing goes out about something more than an hour old.**
- **Recent** at the bottom shows what was sent and what failed, and why.
- The alert has the whole entry in it, which for a medical one may be private. Choose the list with that in mind.
- A backup server sends nothing. Do not count on alerts for an emergency: they need the internet. Call it in by radio.

### Set up a backup server

```mermaid
flowchart TB
  subgraph M["On the main server"]
    a["ECS Configuration,<br/>Backup server:<br/>name, Make a key"] --> b["Events, edit:<br/>Keep a copy"]
  end
  subgraph B["On the backup server"]
    c["ECS Configuration,<br/>Backup server, Set up:<br/>address and key"] --> d["First copy<br/>within a minute"]
  end
  b --> c
  d --> e["Sign in there from<br/>net control's computer,<br/>leave the tab open"]
```

1. Install the same version of ECS on the second computer. It needs no public address and no open port.
2. Follow the steps above. The key is shown only once. Each backup server has its own.
3. Give the backup server a fixed address in your router, so that **Open local backup** keeps working.
4. Put the router, the backup server and net control's computer on backup power. Without the local network there is no local server.
5. Practice it with the people who will be net control.

With more than one key, choose at the event **where net control goes on when this server is gone**. Let a spare follow the first backup server: make a key for it on that one.

Every backup server holds the event with names, phone numbers and the PIN. If one is lost, take its key back and change the PINs.

### Install and update the server

The full guide is [deployment.md](deployment.md). In short, on a Debian or Ubuntu server:

```bash
bash bootstrap.sh                # install: asks what it needs, shows a plan, waits for a yes
ecs-update                       # update: backs up, builds, checks, goes back if it does not start
systemctl status ecs             # is it running?
journalctl -u ecs -f             # what is it doing?
```

- Write down the admin PIN and the database login at the end of the installation. They are shown once.
- Do not update during an event. Update a week before, and update the backup server with it.
- Use `https`. Without it phones can not open ECS offline, and PINs travel in the open.

### Backups

The server makes a backup each hour in `/var/backups/ecs`, and keeps them for 14 days. **They are on the same computer.** Copy them somewhere else, and save an event file before and after each event. Backups hold everything, PINs included.

### PINs

- Give the event PIN only to the team, and the admin PIN to two or three people.
- Changing a PIN signs out everybody who used the old one. Avoid that during an event: phones in the field have to sign in again, and can not do that without a connection.
- Is somebody locked out after wrong PINs? Wait 10 minutes.

---

## Troubleshooting

| Problem | Try this |
|---|---|
| Red bar, but there is internet | Wait half a minute. Then reload, if it says **Opens offline** |
| Entries stay waiting | ECS has to be open and online. Look for an amber bar, and press **Go online** |
| "Incorrect event PIN" | Check that the right event is chosen. After several tries, wait 10 minutes |
| A page is missing | Another **Mode** may have it. Otherwise an admin switched it off for this event |
| A page can only be read | Press the button on the page to switch mode. On a backup server a copy is always read only |
| The callsign is not in the list | Choose **Someone else...** and type it. Add it under Personnel later |
| A participant is at the wrong station | Open the bib on Bib Entry, and correct the entry with the wrong station or time |
| The same bib is there twice | Bib Entry offers to merge them |
| "Stations in between logged others, but not this bib" | Look at the bib again. If it is right, press **Entry is right** |
| Many participants are overdue at once | The station stopped reporting, or the start time of the race is wrong |
| Timing is empty | The race needs a start time, an expected pace and a course, and the bibs have to be in that race |
| Timing is closed | You are offline |
| No alerts for net control | The event has to be Active, and the mode Net Control. The NCO Task Assistant says why |
| The map has no background | No internet, or the tile server refuses. Stations and tracks still show |
| No e-mail goes out | The mail server is not set up, or the operators have no address |
| Text by radio is refused | It names the damaged lines. Have only those sent again |
| ECS does not open offline | It needs `https`, and has to be opened online first until it says **Opens offline** |
| The manual does not open | The browser blocks the window. Allow pop-ups for ECS, or open the address ending in `/Manual` |

## Words used in ECS

| Word | Meaning |
|---|---|
| **ACK** | Acknowledge: somebody has seen it |
| **Bib** | The number of a participant |
| **Confirmation code** | Three digits that net control reads back when a form is saved |
| **Course** | The stops of a race in order, with miles and cutoffs |
| **Cutoff, closing gate** | The time at which a station closes for participants |
| **DNF, DNS** | Did not finish, did not start |
| **Go local, Go back** | Net control moves to the backup server, and returns |
| **ICS 201, 204, 205A, 213, 213RR, 309** | Standard forms of the Incident Command System |
| **Mode** | Which pages you see: Net Control, Station Operator or Station Crew |
| **NCO, NCS** | Net control operator, net control station |
| **Relay** | Passing on by radio what could not be sent over the internet |
| **SAG** | A ride for somebody who stopped |
| **Sheet code** | The name of one list on one device, such as `CB-A7`: station CB, phone A, list 7. ECS gives it by itself. Paper forms have none; they are numbered 1, 2, 3 by hand, for each station |
| **Sighting** | One bib at one station at one time |
| **Visit** | One pass of a station. A course can pass the same station more than once |
