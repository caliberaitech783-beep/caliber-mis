# MIS-HR OT Report — design

Date: 28 November 2026
Owner: Mohit Chadda (decisions below are his unless marked "builder's call" or "my call")
Source request: `OT_MIS_Report.docx` (Downloads), "a report called mis-hr ot report … site wise, day wise, driver wise in attendance module type".

## 1. Intent and why

HR needs one place that says, for every driver and operator, how many OT shifts and OT hours they worked, so OT can be paid without counting by hand. The Word proposal lists the aims: capture every OT shift date-wise and employee-wise, give management a quick view by employee and designation, cut monthly OT checking time, and show unusual OT early (very high OT, OT bunched on certain dates).

The owner wants it inside Pulse-II, in the same step pattern and register look as the Attendance tabs, with an Excel that carries the three sheets of the Word proposal.

## 2. Goals

- Two new report tabs under Reports → Manpower & OT:
  - **MIS-HR OT Report (Payroll)** — locked days only, built on the Attendance read. This is the one HR pays from.
  - **MIS-HR OT Report (Live)** — every saved card, open days included, built on the OT & Multiple Duties read. For watching OT build up during the month.
  - Owner chose two separate tabs (he rejected one tab with a switch). Tab names are my call.
- Same OT rules, same Steps, same Excel in both tabs; only the data read differs.
- Excel (A3, shared builder) with Sheet 1 Employee-wise OT summary, Sheet 2 Date-wise OT details, Sheet 3 Driver & Operator summary.

## 3. Non-goals

- No sending of OT totals to HR Pulse salary (owner chose "Report + Excel" for now; the push may come later as its own build).
- No OT edit / approve button in this report. Corrections already flow through HR Pulse's attendance OTP (a duty marked absent or given corrected times reaches Pulse-II), and the OT follows by itself.
- No change to OT & Multiple Duties, the Attendance tabs, the HR feed, or any save / batch / scan rule ([one payment per shift ≠ batch rule]).
- No new masters (weekly off, holidays, leave).

## 4. Anti-goals (it fails even if it "works" when…)

- Payroll tab figures change after a day is locked, or differ from the Attendance register for the same people and days.
- One shift is paid twice (counted as OT in two cases, or overnight C→A also counted as a normal day's second shift).
- Two trucks or long hours inside one shift produce OT. Hours inside one shift never make OT.
- Someone pays from a Live Excel by mistake because it does not say it can still change.
- The tab slows the live server (new full-card reads, a month in one go).

## 5. OT rules (owner's decisions)

A **duty** is one person, one site, one date, one shift (as `dutiesOf` already builds it; several machines in one shift are one duty).

1. **Only red and orange cases count** (owner picked B). Review cases ("REVIEW — Multiple duties", "REVIEW — Overnight duties" that are not back to back) add no OT. Dummy IDs never count (already excluded from OT cases).
2. **Same-day cases:** inside a red or orange case on one date, the **first shift of that date is normal; every later shift that date is one OT shift.**
   - P1+2 red → 1 OT shift (Shift B). P2+3 red → 1 (Shift C). P1+3 orange → 1 (Shift C). P1+2+3 red → 2 (B and C).
3. **Overnight:** "RED — Shift C followed by next day's Shift A" **counts**: the next day's **Shift A is an OT shift**, dated on that next day (owner: "Yes, count as OT").
4. **OT replaces normal pay** (owner, after the builder check: "No, OT replaces it"). Every shift is paid once: either as the date's normal shift or as an OT shift, never both. So on each date the **first shift that is not already OT** (by rule 3) is that date's normal shift; later shifts in a red / orange case are OT. Example: Shift C on the 1st, Shift A + Shift B on the 2nd → C normal (1st), A OT (rule 3), B normal (2nd) → 1 OT shift. P1+2+3 on the 2nd after Shift C on the 1st → A OT, B normal, C OT.
   - A date whose only shift is an overnight OT Shift A has **no normal shift**. The Attendance register still shows it as present (P1), so HR must pay from this report: Sheet 1 carries **Normal days** (dates with a normal shift) beside OT shifts, and says that a day whose only shift is OT is not a normal day (my call, follows from the owner's two answers).
5. **OT hours** of an OT shift = HR's corrected duty times for that duty where HR set them (Pulse-II PR 583, `times` mark), otherwise the **Shift Master** length of that shift on that date (start → end). Never HMR hours. Owner's sample (5 shifts = 40 h) matches 8 h shifts.
6. **Payroll tab: locked days only** (my call, same rule as the Attendance tabs, `lockedOnly` / `lockedDays`). A site-day not locked shows `?` and adds no OT. An OT shift whose own date is not locked is not counted, even if the case started on a locked day.
7. **HR-absent duties** (HR Pulse marked absent): left out of OT in both tabs (my call — the Attendance read already leaves them out; the OT read keeps them because "the card stands", so the Live tab must drop them itself).
9. **HR-absent duty inside a case** (my call): OT is counted from present duties only. A case is checked again without the absent duty: P1+2 with Shift A marked absent leaves Shift B alone → normal, no OT. So the OT model rebuilds the same red / orange patterns itself from present duties instead of trusting the server's case colour. The register may still colour that day from the card; the OT figure follows HR.
10. **Overnight with the earlier day not locked** (Payroll, my call): the next day's Shift A shows `?` and adds no OT until both days are locked, so a locked figure never changes later.
11. **No HR time and no Shift Master time** (my call): the OT shift is still counted; its hours are left blank and marked "hours missing" in red. Sheet 1 shows a "Shifts with hours missing" column so HR fills them before salary. No guessed lengths.
12. **Who sees the tabs** (my call): the same permission as the other Manpower & OT tabs; site MIS logins see only their sites.
13. **Two sites on one day are not OT here** (owner): shifts at two different sites never make OT in the MIS-HR OT Report, even back to back. Each site's shift is that site's normal shift. (The OT & Multiple Duties tab will show these in a new yellow colour as a separate change; yellow is never OT for HR.)
8. **Drivers / operators** = the person's current designation in the Employee Master, as the OT tab uses it (`category`). Anyone else is shown under their own designation.

## 6. Screen (owner: "Looks right")

Filters as on the other Manpower tabs: sites and from / to dates.

```
Summary   Drivers with OT 41 · Operators with OT 12 · OT shifts 96 · OT hours 768
          Top OT: Ramesh K 7 · Suresh P 6 …   Zero OT: 233 people   Busiest day: 12-11 (14)

Step 1 · Sites
Site           People with OT  OT shifts  OT hours  Red  Orange  ?days
Dhoptala OC         18            34        272      29     5      1

Step 2 · Date × shift  (Dhoptala OC)        number = OT shifts, red/orange box
Date      Shift A  Shift B  Shift C
01-11       0      [2]      [1]
02-11      [1]      0        ?

Step 3 · People  (site, all dates — or the box pressed in Step 2)
Caliber ID  Name / designation   01  02  03 …  OT shifts  OT hours
CMLL1234    Ramesh K  Driver    P1+2 ·  P2+3      7         56

Step 4 · Ramesh K's duties, date by date: shift, door, hours, OT yes/no, why (red/orange reason)
```

- **Summary** (Sheet 3 on screen): drivers with OT, operators with OT, OT shifts, OT hours, top OT people (top 10), zero-OT count, busiest day(s).
- **Step 1** pressing a site opens Step 2 for it.
- **Step 2** is `DateShiftGrid`. Box number = OT shifts placed on that date and shift (the OT shift's own date and shift, not the case's start). Colour = red / orange of the case. `?` for a not-locked site-day (Payroll only). Every Shift Master shift shown even if 0 ([shift-attendance-steps]). Pressing a box narrows Step 3 to that date and shift; the All dates line opens Step 3 for every date.
- **Step 3** is the register look (`ar-grid` markup, as Attendance Batch-wise Step 4): Caliber ID, pressable name with designation under it, one column per date with the day code (P1, P1+2, …) in the red / orange solid box only on days with OT, then OT shifts and OT hours. Only people with at least one OT shift in the selection. Red first, then orange.
- **Step 4** that person's duties in date order (all duties in the range, not only OT ones): date, shift, door(s), Shift Master / HR times, OT yes/no, OT hours, reason (the red/orange reason text), batch. Reuse the `personDuties` helper pattern.
- **Zero OT** = people who had at least one duty in the selected sites and dates but no OT shift (my call: the Employee Master does not say who was expected at a site).
- Live tab: a plain line under the title: "Live · counts open days · figures can still change". Payroll tab: "Payroll · locked days only".

## 7. Excel (A3, shared builder)

Every sheet title carries the tab: "MIS-HR OT Report · Payroll · locked days" or "… · Live · can still change", plus sites and dates.

- **Sheet 1 — Employee-wise OT summary** (payroll input): Caliber ID, Employee ID, Name, Designation, Site, Normal days, OT shifts, OT hours, Shifts with hours missing. One line per person per site. Total line. A note under the title: "Pay Normal days at the day rate and OT shifts at the OT rate; a day whose only shift is OT is not a Normal day."
- **Sheet 2 — Date-wise OT details** (audit trail): one line per OT shift: Date, Caliber ID, Employee ID, Name, Designation, Site, Shift, OT hours, time source (HR / Shift Master), Red / Orange, reason, door(s), batch.
- **Sheet 3 — Driver & Operator summary:** drivers with OT, operators with OT, OT shifts, OT hours; top OT people; zero-OT list (ID, name, designation, site, duties); OT shifts by date (busiest days).
- Follows the Excel A3 rule (wrapped headings, Site column on All-sites lists) and the autoFilter / table rule ([excel-a3-layout-rule], [excel-export-autofilter-table-clash]).

## 8. Approaches considered

1. **Payroll on the Attendance read** (`GET /api/reports/manpower/attendance?view=attendance`): locked days only, week reads, stored locked days, report worker. Figures match the Attendance register. — chosen for Payroll.
2. **On the OT & Multiple Duties read** (`view=ot`): counts every saved card, open days included; red / orange reasons already there. — chosen for Live.
3. **Inside HR Pulse:** needs a new feed of every duty from Pulse-II first; the bigger build the owner set aside with "Report + Excel". — dropped.

Owner first leaned to 1, then said "I want both", then chose **two separate tabs** over one tab with a switch. So Payroll = approach 1, Live = approach 2, sharing one OT model and one screen component.

## 9. Constraints

- Production deploys on merge; releases in fixed IST windows; merging needs the owner's yes by PR number. No test platform: check on a local preview.
- No new heavy reads: reuse the existing week reads. If a new field is needed on duty lines, add it to the existing builders, not a new full-card query.
- Any new `/api` route must go into `misRequestAllowed` (prefer no new route).
- Report rules in AGENTS.md: step look (`ReportSection` titled `Step N · …`), Step 2 = `DateShiftGrid`, sticky bold headings, one-click sorting, Smart Print on every tab, Shift A/B/C labels, one site name, report load clock.
- Never count attendance per card.

## 10. Left to the builder

- Where the OT model lives (suggest `src/ot-pay-model.mjs`, pure functions, unit-tested) and how both tabs feed it duty lines.
- Whether the two reads already carry what the rules need. Known gaps to check: (a) whether `view=attendance` returns per-case membership or only the duty's strongest `flag` + `flagLabel` — rule 1 needs to know a duty's red / orange case, not just its strongest colour (a duty in a review case and a red case shows red); (b) Shift Master start / end per duty is only sent on the HR part today — OT hours need the shift length on both reads; (c) HR corrected times (`hrTimes`) are sent only on the HR feed; (d) the Live read keeps HR-absent duties.
- Overnight at the range edge: Shift C on the day before `from` + Shift A on `from` should count (the OT read already looks one adjoining day each side; check the attendance read does too).
- Tab ids, Smart Print wiring, Excel file names, screen tests, preview harness.

Names in square brackets are owner rules recorded earlier (one duty per shift is payment only, never the batch rule; every shift shown even if zero; Excel A3 layout; no sheet autoFilter on a table range).
