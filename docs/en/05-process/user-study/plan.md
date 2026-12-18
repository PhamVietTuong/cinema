# User study plan (TC2.7)

> Purpose: Design of the experiment with real users: who takes part, which tasks, what is measured, how data is collected and how an improvement round is compared before and after.
> Sources: `docs/en/01-business/user-stories.md` (the stories and acceptance criteria each task exercises), `docs/en/01-business/requirements-spec.md`, `docs/en/05-process/testing.md`
> Last reviewed: 2026-12-18

**Status: designed, not yet run.** This folder holds the plan, the forms and empty data files. No participant data, scores or results exist yet; none may be written here that did not come from a real session. `report.md` is filled in only after the sessions.

## 0. Experiment design at a glance

| Design element | Decision (fixed before any session) | Where it is written |
|---|---|---|
| Question | Can a first-time user of the target group finish the main tasks unaided, and how usable do they find it? | section 1 |
| Participants | At least 10 real people outside the project team: 8 customers, 2 or more counter/gate staff, 1 or more administrator; anonymous codes P01.. | section 2, `data/participants.csv` |
| Tasks | C1-C5, S1-S3, A1-A2, each with a success criterion and time limit | section 3, `participant-handout.md/.html` |
| Collection method | Moderated 25-minute session, think-aloud, observer fills `observation-sheet.md` (no hints; a hint = failure), participant fills `sus-form.md` | section 4, `moderator-script.md` |
| Metrics and thresholds | Success rate (4: 80%, 5: 90%), SUS (4: 68, 5: 80), time, errors, CSAT, NPS | section 1 |
| Rounds | Round 1 (at least 5 people), fix the top findings, round 2 (at least 5 other people), before/after comparison | section 5, `report.md` |
| Evidence produced | Anonymous participant list, one minutes file per session, CSV data, `analyze.py` output, `report.md`; originals (signed consent, filled sheets, SUS forms or Google Form export, screen captures) in the team Drive, indexed per session | `data/`, `minutes/`, `evidence-index.md` |

Per-session minutes use `session-minutes-template.md`: copy it to `minutes/Pxx-round<n>.md` and fill it in the same day. Fill `data/participants.csv` first (one row per person, code only); the source of each recruit (for example "colleague", "family friend") goes in the minutes, never a name.

## 1. Goal and questions

Can a first-time user of the target group finish the main cinema tasks without help, and how usable do they find the system? Metrics are fixed here, before any session:

| Metric | Definition | Mức 4 | Mức 5 |
|---|---|---|---|
| Participants | Real people of the target group, anonymous codes P01, P02, ... | 5 to 9 | at least 10, not only classmates |
| Task success rate | Tasks completed without any help from the observer, within the time limit, divided by tasks attempted. A task finished after a hint counts as **not** successful. | at least 80% | at least 90% |
| SUS score | System Usability Scale, 10 items (`sus-form.md`), mean over participants | at least 68 | at least 80 |
| Improvement round | A change made because of a finding, then measured again with the same tasks | made | made and re-measured, with a before and after comparison |

Secondary measures: time per task (seconds), number of errors (wrong clicks that needed a back step), a one-question satisfaction score (CSAT 1 to 5) and the open comments.

## 2. Participants

Target groups, taken from `docs/en/00-overview/stakeholders.md` and the roles of the system:

| Group | Who | Tasks | Aim |
|---|---|---|---|
| A. Customers | People who go to the cinema at least a few times a year, aged 15 to 45, who book tickets online or at a counter | C1 to C5 | most of the participants |
| B. Counter or gate staff | Anyone who works or has worked at a ticket counter, shop or event entrance | S1 to S3 | at least 2 |
| C. Administrator | A person who manages a small business catalogue or an online shop back office | A1, A2 | at least 1 |

Recruit outside the project team and outside the same class where possible (family friends, colleagues, people from a cinema or event business). Record only an anonymous code, age band, group, how often they go to the cinema and device used (`data/participants.csv`). No names, e-mails or phone numbers are stored. Each person agrees to the consent text in section 6 before starting.

## 3. Tasks

The observer reads each task aloud and does not explain the screens. The time limit is 5 minutes per task (10 for S1 and A1). Success criteria are observable on the screen or in the database.

| Id | Task given to the participant | Success when | Story |
|---|---|---|---|
| C1 | "Create an account (or sign in with the account on the card) and open the list of movies now showing." | The movie list is on screen | US-01, US-03 |
| C2 | "Find the film [title given] and open its page. Tell me its age rating and one showtime tomorrow evening." | They read the rating and a showtime correctly | US-03, US-04 |
| C3 | "Book two seats together for that showtime." | Two adjacent seats are held and the summary page shows them | US-05 |
| C4 | "Pay for the booking with the test payment method" (details on the card) | The booking shows as paid and the e-ticket with a QR code is visible | US-07, US-08 |
| C5 | "Find the ticket you just bought again, in your booking history." | They open the e-ticket from the history | US-12 |
| S1 | "A customer wants two tickets for the 7 pm show, paying cash. Sell them." | Invoice paid, change calculated correctly | US-14 |
| S2 | "A customer shows this QR ticket. Check them in." | The scan screen shows Admitted | US-16 |
| S3 | "The customer lost the QR. Find the ticket by the invoice code." | The correct ticket is found | US-17 |
| A1 | "Add a new showtime for tomorrow at 21:30 in room 1." | The showtime appears in the list with the right time | US-20 |
| A2 | "Find how much revenue the cinema made last week." | They read the correct figure from the report | US-26 |

Participants in group A do C1 to C5 in order; C4 uses the payment option that exists on the server under test (VNPay sandbox card or the Sandbox gateway), written on a card the observer hands over.

## 4. Procedure for one session (about 25 minutes)

1. Welcome, read the consent text, give an anonymous code. 2 minutes.
2. Short background questions (rows of `participants.csv`). 2 minutes.
3. Tasks, one at a time, thinking aloud. The observer only records; allowed hints are logged as "assisted". 15 minutes.
4. The SUS questionnaire and the CSAT question (`sus-form.md`), filled in by the participant alone. 3 minutes.
5. Two open questions: what was hardest, what would you change. 3 minutes.

The observer fills `observation-sheet.md` during the session (one copy per participant) and types the numbers into `data/*.csv` afterwards.

## 5. Rounds and the before and after comparison

1. **Round 1:** at least 5 participants on the current system. Compute the metrics with `analyze.py`.
2. **Improve:** list every finding, rank by how many participants hit it and by task failure. Fix the top ones and write each fix in the report (finding, change, commit).
3. **Round 2:** at least 5 other participants, same tasks, same forms, on the improved system. Rows carry `round` = 2.
4. **Compare:** `analyze.py` prints success rate and SUS per round and the difference. Only differences measured on both rounds go in the report; a change that was not re-measured is reported as such.

For a Mức 5 result the study needs at least 10 participants in total and one round measured twice. For Mức 4, 5 or more participants and structured forms are enough.

## 6. Ethics and data

- Consent text read aloud: "This is a test of the software, not of you. You may stop at any time. We record only your answers and what you do on screen, with a code instead of your name. Nothing here identifies you."
- Use the test environment only and accounts created for the study. After each round delete the bookings and test accounts you created, as the project rule says for test data.
- Do not record screens or voices unless the participant agrees in writing.
- Keep the filled sheets private; publish only the anonymous CSV files and the aggregated report.
- Keep every original as evidence, outside git, in the team Drive folder described in `evidence-index.md` (one sub-folder per session: signed consent with the name blurred, observation sheet, SUS form or Google Form export, optional screen captures). Add the session's row to `evidence-index.md` and the folder link to its minutes the same day. Consent is written (signed sheet or a ticked Google Form), not only spoken.

## 7. Where the system runs

Participants need a copy of the system they can reach: the staging server (`deploy/windows/README.md`) or, for a short session at the same site, a tunnel to the developer machine. The staging server is HTTP only, so use only study accounts and test payments.

## 8. Files

| File | Purpose |
|---|---|
| `participant-handout.md` | What the participant sees: introduction, consent, background questions, the task cards (Vietnamese), test accounts and test payment |
| `session-minutes-template.md` | Template for the per-session minutes saved under `minutes/` |
| `moderator-script.md` | Step-by-step script for the observer: data to prepare, wording, the no-hints rules, success criteria, clean-up, number of people per round |
| `sus-form.md` | The questionnaire the participant fills in (Vietnamese SUS, CSAT, open questions) |
| `observation-sheet.md` | The observer's sheet per participant |
| `data/participants.csv`, `data/task-results.csv`, `data/sus.csv` | Empty tables with their columns; one row per participant or per task attempt |
| `analyze.py` | Reads the CSV files and prints the metrics; `python analyze.py data` |
| `evidence-index.md` | Where each session's originals are kept (team Drive, not git) and a per-session checklist of which originals exist |
| `report.md` | Written after the sessions, from the template inside it |
