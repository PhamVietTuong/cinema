# Evidence index (one row per session)

> Purpose: Where the original evidence of every session is kept, so each number in `data/*.csv` and `report.md` can be traced back to a signed or time-stamped original.
> Sources: `plan.md` section 6, `session-minutes-template.md`, `minutes/`
> Last reviewed: not yet run

**No session has been run yet.** Add a row the same day as each session. Never write a name, e-mail, phone number or face photo here: only codes and links.

## Where the originals live

Originals are not committed to git (they may identify people). They go in the team's shared Drive folder, one sub-folder per session named like the minutes file:

```
<Drive>/cinema-user-study/
  P01-round1/
    consent.jpg (or consent.pdf)     signed consent, name blurred or cut off before upload
    observation-sheet.jpg            the observer's filled sheet
    sus-form.jpg                     the participant's SUS/CSAT form (or the Google Form row export)
    task-*.png                       screen captures of finished tasks (optional, no faces)
    recording.mp4                    only with written consent
  P02-round1/
  ...
  forms-export/
    sus-round1.csv                   Google Form export with response timestamps (if a form was used)
```

Drive folder link (team access only): `<link>`

If SUS is collected with a Google Form, export the responses after each round and keep the export unchanged in `forms-export/`; its timestamps show the answers were entered by the participants on the session day. The numbers typed into `data/sus.csv` must match it.

## Sessions

Mark each item `Y` (original stored), `N` (not collected) or `-` (not applicable). A session with `N` for consent or for the SUS original is reported as such in `report.md`.

| Session | Date | Minutes | Consent (signed / form) | Observation sheet | SUS / CSAT original | Screen captures | Recording | Rows in `data/*.csv` | Test data cleaned up |
|---|---|---|---|---|---|---|---|---|---|
| | | | | | | | | | |

Example of a filled row (format only, not a result): `P01-round1 | 2027-01-05 | [minutes](minutes/P01-round1.md) | Y (signed) | Y | Y (form) | Y | - | Y | Y`.
