# Parcours+ — pitch and demo script (3 minutes)

## 0:00 Opening (20 s)
"Imagine two equally talented students. One grows up surrounded by people who know how to navigate elite higher
education. The other doesn't. Same talent. Same ambition. Different access to information."

Show two synthetic students on screen: identical grades, same dream school (HEC Paris). One has a private counsellor
who knows about preparatory classes, parallel admissions and international options. The other has a search bar.

## 0:20 The product (20 s)
"Parcours+ is Google Maps for higher education. You choose your destination, and we help you discover the routes that
could take you there."

Both students get exactly the same transparent information. Parcours+ never uses postcode or background to lower an
ambition — the only inputs are grades, subjects and where you want to study.

## 0:40 Live demo (90 s)
1. **Dream school** — pick HEC Paris.
2. **Academic profile** — paste the synthetic report, click *Analyse report*. It says plainly: deterministic text
   parsing, no AI. Correct a grade to show the student is in control.
3. **Strategy** — up to ten choices from the official 2025 Parcoursup open data, grouped into ambitious,
   profile-aligned, lower-risk and last-resort, each with the reason it appears. Not admission probabilities, not the
   official procedure. Add two to the wishlist.
4. **Safety Net** — "What happens if I don't get accepted?" Parallel admission (admission sur titre after a licence),
   repeating the prépa year, university master's, international options with dated, sourced deadlines.
5. **Second browser** — adviser account opens the same roadmap. Live indicator is green.
6. **Simulate a rejection** on the prépa ECG route: *"Route unavailable. Exploring alternatives…"* →
   *"Alternative pathway found."* The graph re-draws through licence → admission sur titre → HEC Paris. The dream stays.
7. The adviser's screen updates on its own — that is Supabase Realtime.

## 2:10 How it's built (30 s)
- **Supabase Postgres** stores each workspace: dream school, academic profile, chosen route, simulated rejections,
  wishlist.
- **Row-level security** on every table: only workspace members (the student and their invited adviser) can read or
  write; an outsider account sees zero rows; the browser holds only the publishable key.
- **Supabase Realtime** streams changes between the student's and the adviser's sessions.
- Recommendations come from the ministry's open Parcoursup dataset; every pathway links to an official source, and
  anything we could not verify is labelled "To be verified".

## 2:40 Closing (20 s)
"One rejection should never define a student's future. Talent is everywhere. Access to information should be too."

## Honest limits (for Q&A)
- Tiers are a transparent rule on published admissions data, not a prediction.
- Demo uses synthetic profiles and two synthetic accounts; no real student data is collected.
- Pathways cover business (HEC, ESSEC, ESCP, EDHEC, emlyon) and the GEI-UNIV engineering schools only.
- Independent project, not affiliated with Parcoursup or the French government.
