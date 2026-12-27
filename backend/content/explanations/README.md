# GateQuest solution book (hand-written explanations)

These files are the **authoring source** for the explanations stored in the `question_explanations` table.
They were written by hand, question by question - nothing here is generated at runtime and the application
never calls an AI service to explain a question. The database is the store that students read from.

## Layout
`gate_<year>_<paper>/batch_NN_*.exp.txt` - one folder per dataset file in `Data/`, in batches of about 10-15 questions.

## Format (plain text, so LaTeX needs no escaping)
```
=== 2016 | CS-1 | 1 | CS-1 | 12        year | paper | session | section | question number (as in the dataset)
status: verified                        verified | review | prepared
derived: D                              my independently derived answer (letters for MCQ/MSQ, a number for NAT)
note: ...                               required when status is review
@@ concept | Concept: ...               sections: concept theory formulas understanding solution derivation
@@ understanding | ...                            visual final mistakes takeaways related
@@ solution | ...
@@ option A | incorrect                 one block per option: correct | incorrect
Markdown body: **bold**, `code`, lists, tables, ``` code fences, ```svg diagrams, $inline$ and $$block$$ math
```
`status: verified` means my independently derived answer equals the official key (and is only accepted by the
validator when it does). A conflict is never "fixed" - it is stored as `NEEDS_REVIEW` and the official key is untouched.

## Commands (run from `backend/`)
```
npm run explanations:validate -- --dataset ../Data/gate_2016_cs_dataset.json --dir content/explanations/gate_2016_cs
npm run explanations:import   -- --dataset ../Data/gate_2016_cs_dataset.json --dir content/explanations/gate_2016_cs   # writes to DATABASE_URL
npm run explanations:progress -- --dataset ../Data/gate_2016_cs_dataset.json --dir content/explanations/gate_2016_cs
```
`import` refuses to run if validation fails, matches each explanation to its question by
(year, paper, session, section, number) **and** checks that the stored statement equals the dataset statement,
upserts one row per question (re-running is safe), and lists any question that is not in the database.

## Adding the next paper
1. Create `content/explanations/gate_<year>_<paper>/`.
2. Write batches in the format above (read the question, solve it yourself, compare with the key).
3. `explanations:validate` until it reports `problems=0`, then `explanations:import`.

## Shipped books
| Folder | Dataset | Questions | Verified | Review |
|---|---|---|---|---|
| `gate_2016_cs` | `gate_2016_cs_dataset.json` | 130 | 128 | 2 |
| `gate_2021_cs1` (CS-1, session 5) | `GATE_2021_CS_dataset_enriched.json` | 65 | 61 | 4 |
| `gate_2022_cs` (session 1) | `GATE_2022_CS_dataset_enriched.json` | 65 | 58 | 7 |
| `gate_2023_cs` (session 1) | `GATE_2023_CS_dataset_enriched (2).json` | 65 | 61 | 4 |
| `gate_2024_cs1` (CS-1, session 5) | `GATE_2024_CS1_Session5_dataset_enriched.json` | 65 | 61 | 4 |
| `gate_2024_cs2` (CS-2, session 6) | `GATE_2024_CS2_dataset_enriched.json` | 65 | 64 | 1 |
| `gate_2025_cs1` (CS-1, session 1) | `GATE_2025_CS1_Session1_dataset_enriched.json` | 65 | 57 | 8 |
| `gate_2025_cs2` (CS-2, session 2) | `GATE_2025_CS2_Session2_dataset_enriched.json` | 65 | 59 | 6 |
| `gate_2026_cs1` (CS-1, session 3) | `GATE_2026_CS1_dataset_enriched.txt` | 65 | 58 | 7 |
| `gate_2026_cs2` (CS-2, session 4) | `GATE_2026_CS2_Session2_dataset_enriched.json` | 65 | 65 | 0 |

`tests/unit/explanation-books.test.ts` checks every row of this table (coverage, validation against the official key,
the exact list of review items, per-option explanations, no broken LaTeX escapes).

The CS-1 2026 dataset is a `.txt` holding several concatenated JSON arrays; `scripts/import/load-dataset.ts`
reads it (and ordinary JSON) for the importer, the explanation CLI and the repair script.
Run the CLI for each folder with its own `--dataset`/`--dir` pair, exactly as shown above. The CLI maps the header
paper code to the stored one with `normalizePaperCode` (`CS` is stored as `CS-1` for 2018-2023).

## Subjects (syllabus sections)
Every non-General-Aptitude question in `Data/` carries one of the ten GATE CS syllabus sections as `subject`:
Engineering Mathematics (including Discrete Mathematics), Digital Logic (including number representation and
floating point), Computer Organization and Architecture, Programming and Data Structures, Algorithms (including
hashing), Theory of Computation, Compiler Design, Operating Systems, Databases, Computer Networks.
GA-section questions use "General Aptitude".
```
npm run data:subjects:normalize              # audit (dry run) of Data/*.json|txt
npm run data:subjects:normalize -- apply     # rewrite only the "subject" and "topic" strings in place
npm run data:subjects:sync                   # dry run: which questions in the database still point to an old subject
npm run data:subjects:sync -- --apply        # re-link them (creates subject/topic rows if needed, deletes nothing)
```
