# Known issues found while writing the solution book

## 1. The dataset importer silently drops questions whose numbers collide (pre-existing)
`scripts/import/importer.ts` identifies a question by (year, paper, session, **question number**) and skips a
second question with the same triple. Several dataset files number the General Aptitude block 1-10 and then
restart at 1 for the CS block, so the first 10 CS questions of those papers are skipped on import and never reach
the database. Questions lost this way (counted from the files in `Data/`):

| File | Questions not imported |
|---|---|
| gate_2016_cs_dataset.json | 20 (10 per paper, CS-1 and CS-2) |
| gate_2018_cs_dataset.json | 10 |
| gate_2019_cs_dataset.json | 10 |
| gate_2020_cs_dataset.json | 10 |
| GATE_2021_CS_dataset_enriched.json | 10 |

Explanations for those questions are written and kept in `gate_2016_cs/*.exp.txt`; they are stored automatically
once the questions exist in the database (the importer here matches by section + number and verifies the statement).
Nothing was renumbered or changed: that is a decision about live data.

## 2. Two 2016 questions are stored as NEEDS_REVIEW (source data inconsistent, official key untouched)
* CS-1 Q11 (topological orders): with the edges written in the dataset the count is 4; the official key is 6. The original figure is not in the data.
* CS-1 Q36 (dynamic scoping): the dataset's pseudo-code lost a local `int` declaration; as printed it outputs 0, 0, which matches no option. The key (4, 4) is right for the original paper's code.

## 3. GATE 2026 review items (official keys untouched)
The question text in the dataset omits a figure, table or passage for these, so the key could not be re-derived
independently. They are stored as NEEDS_REVIEW with the reason in `note:`; the explanation teaches the method.
* CS-1 GA 6, 7, 8: passage / figure / graph not in the dataset.
* CS-1 Q37: the next-state table is missing and options B and C print identically.
* CS-1 Q42: the control-flow graph is missing (available-expressions analysis).
* CS-1 Q52: the grammar prints `bB abaa`; read as `bBabaa`, which reproduces the key (B, D).
* CS-1 Q53: the SDD1/SDD2 comparison table is missing.
The CS-2 book (65 questions) has no review items; its figure-based questions were checked against the PDF.
The 2026 datasets have no numbering collision, so all 130 questions import.

## 4. Review items in the 2021-2025 books (official keys untouched)
All figure-based items whose figure is not in the dataset are stored as NEEDS_REVIEW with the reason in `note:`
(43 in total over all books). The explanation still teaches the method.
* 2021 CS-1: GA 2, GA 4 (figures); Q28 (T flip-flop circuit); Q38 (four DFA drawings).
* 2022 CS: GA 5, GA 10 (figures); Q12 (DFA), Q22 (network figure), Q56 (table instances); Q19 (the printed thread code
  signals the wrong semaphores: as printed it would print BACBAC, the key BCA matches the intended ring); Q50 (second drawing).
* 2023 CS: GA 10 (figure); Q19 (NFA drawings), Q37 (CFG edges reconstructed from the key), Q43 (circuit).
* 2024 CS-1: GA 10 (figure); Q20 (ER diagrams), Q50 (DFA); Q48 (the numbers 220 and 210 are almost certainly 2^20 and
  2^10 with lost superscripts: read literally the key is A, B, D as stored; with exponents it is B, D).
* 2024 CS-2: Q60 (graph figure).
* 2025 CS-1: GA 5, GA 9 (figures); Q40 (routing table), Q50 (DFA), Q55 (table instances), Q60 (circuit), Q62 (list
  figure), Q64 (graph figure).
* 2025 CS-2: GA 4, GA 10 (figures); Q31 (circuit), Q43 (K-map), Q59 (tree); Q50 (statement D's complement bar was lost in the dataset text).
* 2026: see item 3.

## 5. Other data quirks noticed while writing (nothing was changed)
* 2024 CS-1: most option D texts end with the page footer "Computer Science and Information Technology Set 1 (CS1)", and
  some questions have the options run together in the question text.
* 2025 CS-2 Q55: the question text also contains the first sentence of Q56 (the pipeline stage delays belong to Q56).
* 2021 CS-1: CS-section questions 1-10 collide with the GA numbers 1-10 on import (item 1); their explanations are kept in
  `gate_2021_cs1` and are stored once the numbering question is resolved.
* GA2 of 2023 and Q7 of 2020 have the official key "MTA" (marks to all); the books explain this and mark every option "incorrect".
* In the 2025 CS-2 dataset GA3 and GA5 (and in 2026 CS-1 GA1) had a CS-style subject; GA-section questions now use "General Aptitude".

## 6. Repaired while working
* Two 2016 files (`batch_07_cs2_ga`, `batch_12_cs2_q41_55`) contained a carriage return where `\rvert` / `\rceil` had been
  mis-escaped; fixed. Re-import the 2016 explanations to update the stored copies.
* `explanations:import` could not match 2018-2023 questions (header `CS`, stored `CS-1`); fixed with `normalizePaperCode`.
