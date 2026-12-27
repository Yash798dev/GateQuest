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
