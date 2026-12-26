# GATE QUEST - Dataset Audit Report

## Executive Summary

This document provides a comprehensive audit of all GATE question paper datasets stored in the `Data/` directory. The audit covers datasets from years 2021 to 2026 for Computer Science (CS) department.

**Audit Date:** December 15, 2026
**Total Datasets:** 8
**Total Years:** 6 (2021-2026)
**Department:** Computer Science (CS)

## Dataset Inventory

| Filename | Year | Paper | Session | File Size | Questions |
|----------|------|-------|---------|-----------|-----------|
| GATE_2021_CS_dataset_enriched.json | 2021 | CS-1 | 5 | ~30KB | 65 |
| GATE_2022_CS_dataset_enriched.json | 2022 | CS | 1 | ~28KB | 65 |
| GATE_2023_CS_dataset_enriched (2).json | 2023 | CS | 1 | ~28KB | 65 |
| GATE_2024_CS1_Session5_dataset_enriched.json | 2024 | CS-1 | 5 | ~25KB | 65 |
| GATE_2024_CS2_dataset_enriched.json | 2024 | CS-2 | 6 | ~29KB | 65 |
| GATE_2025_CS1_Session1_dataset_enriched.json | 2025 | CS-1 | 1 | ~28KB | 65 |
| GATE_2025_CS2_Session2_dataset_enriched.json | 2025 | CS-2 | 2 | ~31KB | 65 |
| GATE_2026_CS2_Session2_dataset_enriched.json | 2026 | CS-2 | 4 | ~29KB | 65 |

**Total Questions:** 520

## Schema Analysis

### Common Schema Fields

All datasets share the following core fields:

```json
{
  "year": integer,
  "department": string,
  "paper": string,
  "session": integer,
  "question_number": integer,
  "section": string,
  "type": string,
  "marks": integer,
  "question": string,
  "options": object,
  "correct_answer": array,
  "subject": string,
  "topic": string,
  "explanation": string,
  "why_others_are_wrong": object,
  "difficulty": string,
  "diagram": null|object|string,
  "source_page": integer,
  "verification": string
}
```

### Field-by-Field Analysis

#### 1. year
- **Type:** Integer
- **Values:** 2021, 2022, 2023, 2024, 2025, 2026
- **Consistency:** ✓ Consistent across all datasets
- **Notes:** No issues detected

#### 2. department
- **Type:** String
- **Values:** "CS" (Computer Science)
- **Consistency:** ✓ Consistent across all datasets
- **Notes:** All datasets are for CS department

#### 3. paper
- **Type:** String
- **Values:**
  - 2021: "CS-1"
  - 2022: "CS"
  - 2023: "CS"
  - 2024: "CS-1", "CS-2"
  - 2025: "CS-1", "CS-2"
  - 2026: "CS-2"
- **Consistency:** ⚠️ Inconsistent naming convention
- **Issues:**
  - Some years use "CS" (2022, 2023)
  - Some years use "CS-1" or "CS-2" (2021, 2024, 2025, 2026)
  - 2026 only has CS-2 (CS-1 may be missing)
- **Recommendation:** Normalize to "CS-1" and "CS-2" consistently, or use separate paper_code field

#### 4. session
- **Type:** Integer
- **Values:** 1, 2, 4, 5, 6
- **Consistency:** ⚠️ Inconsistent session numbering
- **Issues:**
  - 2021: Session 5
  - 2022: Session 1
  - 2023: Session 1
  - 2024: Sessions 5, 6
  - 2025: Sessions 1, 2
  - 2026: Session 4
- **Notes:** Session numbering appears to vary by year. This may reflect actual GATE scheduling variations.
- **Recommendation:** Preserve original session numbers as they reflect official GATE structure

#### 5. question_number
- **Type:** Integer
- **Range:** 1-65
- **Consistency:** ✓ Consistent
- **Notes:** Each dataset contains 65 questions numbered sequentially

#### 6. section
- **Type:** String
- **Values:** "GA" (General Aptitude), "CS" (Computer Science)
- **Consistency:** ✓ Consistent
- **Notes:** Questions are divided into GA and CS sections

#### 7. type
- **Type:** String
- **Values:** "MCQ", "MSQ", "NAT"
- **Consistency:** ✓ Consistent
- **Notes:**
  - MCQ: Multiple Choice Question (single correct)
  - MSQ: Multiple Select Question (multiple correct)
  - NAT: Numerical Answer Type

#### 8. marks
- **Type:** Integer
- **Values:** 1, 2
- **Consistency:** ✓ Consistent
- **Notes:** Questions are either 1-mark or 2-mark questions

#### 9. question
- **Type:** String
- **Consistency:** ✓ Consistent
- **Notes:** Contains the question text, may include LaTeX notation for mathematical expressions

#### 10. options
- **Type:** Object
- **Structure:** Dictionary with keys "A", "B", "C", "D"
- **Consistency:** ✓ Consistent across all datasets
- **Example:**
  ```json
  {
    "A": "21",
    "B": "37",
    "C": "50",
    "D": "73"
  }
  ```
- **Notes:** NAT questions may have null or empty options

#### 11. correct_answer
- **Type:** Array of strings
- **Consistency:** ✓ Consistent
- **Values:**
  - Single option: ["C"]
  - Multiple options: ["A", "B"]
  - MTA: ["MTA"] (Marks to All)
- **Notes:** Always an array, even for single correct answers

#### 12. alternate_correct_answer
- **Type:** Array of strings (optional)
- **Presence:** ⚠️ Inconsistent
- **Notes:** Only present in some questions where multiple valid answers exist
- **Recommendation:** Handle as optional field in schema adapter

#### 13. subject
- **Type:** String
- **Values:** "General Aptitude", various CS subjects
- **Consistency:** ✓ Consistent
- **Notes:** Categorizes questions by subject area

#### 14. topic
- **Type:** String
- **Consistency:** ✓ Consistent
- **Notes:** More granular categorization within subjects

#### 15. explanation
- **Type:** String
- **Consistency:** ✓ Consistent
- **Notes:** Detailed explanation of the solution

#### 16. why_others_are_wrong
- **Type:** Object
- **Structure:** Dictionary with keys matching option labels
- **Consistency:** ✓ Consistent across all datasets
- **Example:**
  ```json
  {
    "A": "21 is not divisible by 10.",
    "B": "37 is not divisible by 10.",
    "D": "73 is not divisible by 10."
  }
  ```
- **Notes:** Explains why each incorrect option is wrong

#### 17. difficulty
- **Type:** String
- **Values:** "Easy", "Medium", "Hard"
- **Consistency:** ✓ Consistent
- **Notes:** Subjective difficulty rating

#### 18. diagram
- **Type:** Varies by dataset
- **Consistency:** ⚠️ Inconsistent structure across years
- **Variations:**
  
  **2021-2023:** String or null
  ```json
  "diagram": null
  // or
  "diagram": "Binary tree diagram"
  ```
  
  **2024-2026:** Object or null
  ```json
  "diagram": {
    "description": "Binary tree diagram",
    "original_pdf_page": 12
  }
  // or
  "diagram": {
    "description": "Circuit diagram",
    "source_page": 15
  }
  // or
  "diagram": null
  ```
- **Issues:**
  - Structure changed from simple string to object between 2023 and 2024
  - Field names within object vary: "original_pdf_page" vs "source_page"
- **Recommendation:** Schema adapter should normalize to object structure with consistent field names

#### 19. source_page
- **Type:** Integer
- **Consistency:** ✓ Consistent
- **Notes:** Page number in original PDF document

#### 20. verification
- **Type:** String
- **Values:**
  - "official_key_matched"
  - "official_key_matched_independently_calculated"
  - "official_key_matched_independently_explained"
  - "official_key_mta"
- **Consistency:** ✓ Consistent
- **Notes:** Indicates how the answer was verified

## Schema Evolution Timeline

### 2021-2023 Schema
```json
{
  "year": 2021,
  "department": "CS",
  "paper": "CS-1",
  "session": 5,
  "question_number": 1,
  "section": "GA",
  "type": "MCQ",
  "marks": 1,
  "question": "...",
  "options": { "A": "...", "B": "...", "C": "...", "D": "..." },
  "correct_answer": ["C"],
  "alternate_correct_answer": ["D"],  // Optional
  "subject": "General Aptitude",
  "topic": "...",
  "explanation": "...",
  "why_others_are_wrong": { "A": "...", "B": "...", "D": "..." },
  "difficulty": "Easy",
  "diagram": null,  // String or null
  "source_page": 1,
  "verification": "official_key_matched"
}
```

### 2024-2026 Schema
```json
{
  "year": 2024,
  "department": "CS",
  "paper": "CS-1",
  "session": 5,
  "question_number": 1,
  "section": "GA",
  "type": "MCQ",
  "marks": 1,
  "question": "...",
  "options": { "A": "...", "B": "...", "C": "...", "D": "..." },
  "correct_answer": ["C"],
  "subject": "General Aptitude",
  "topic": "...",
  "explanation": "...",
  "why_others_are_wrong": { "A": "...", "B": "...", "D": "..." },
  "difficulty": "Easy",
  "diagram": {  // Object or null
    "description": "...",
    "original_pdf_page": 12  // or "source_page"
  },
  "source_page": 1,
  "verification": "official_key_matched"
}
```

## Key Findings

### 1. Paper Naming Inconsistency
**Issue:** Paper field uses different conventions
- "CS" (2022, 2023)
- "CS-1" or "CS-2" (2021, 2024, 2025, 2026)

**Impact:** Medium - Requires normalization in database schema
**Recommendation:** Use separate fields for `paper_code` and `paper_variant` or normalize to "CS-1"/"CS-2"

### 2. Diagram Field Structure Change
**Issue:** Diagram field structure changed between 2023 and 2024
- 2021-2023: String or null
- 2024-2026: Object with description and page reference

**Impact:** High - Requires schema adapter to handle both formats
**Recommendation:** Normalize to object structure in database

### 3. Diagram Page Reference Field Name
**Issue:** Inconsistent field names within diagram object
- "original_pdf_page" (2024)
- "source_page" (2025, 2026)

**Impact:** Low - Easy to normalize
**Recommendation:** Use consistent field name (e.g., "source_page")

### 4. Missing alternate_correct_answer in Later Years
**Issue:** The `alternate_correct_answer` field appears to be absent in 2024-2026 datasets
**Impact:** Low - Field is optional
**Recommendation:** Handle as optional field in schema

### 5. Session Numbering Variations
**Issue:** Session numbers vary significantly across years (1, 2, 4, 5, 6)
**Impact:** None - This reflects actual GATE scheduling
**Recommendation:** Preserve original session numbers

### 6. Filename Inconsistency
**Issue:** 2023 filename has "(2)" suffix: `GATE_2023_CS_dataset_enriched (2).json`
**Impact:** Low - Naming convention issue only
**Recommendation:** Rename to standard format

### 7. Missing 2026 CS-1 Dataset
**Issue:** Only CS-2 dataset exists for 2026
**Impact:** Medium - Incomplete year coverage
**Recommendation:** Investigate if CS-1 dataset exists or will be provided

## Data Quality Assessment

### Completeness
- **Questions per dataset:** ✓ Consistent (65 questions each)
- **Required fields:** ✓ All required fields present
- **Optional fields:** ⚠️ Some optional fields missing (alternate_correct_answer)
- **Year coverage:** ⚠️ 2026 incomplete (only CS-2)

### Accuracy
- **Question numbering:** ✓ Sequential and correct
- **Answer keys:** ✓ Present and verified
- **Marking scheme:** ✓ Correct (1-mark and 2-mark)
- **Section division:** ✓ GA and CS sections properly labeled

### Consistency
- **Field names:** ⚠️ Some inconsistencies (diagram structure, paper naming)
- **Data types:** ✓ Consistent across datasets
- **Enumerations:** ✓ Consistent (type, difficulty, verification)

## Recommendations

### Immediate Actions
1. **Rename 2023 dataset** to remove "(2)" suffix
2. **Investigate missing 2026 CS-1** dataset
3. **Create schema adapter** to handle diagram field variations
4. **Normalize paper naming** in database schema

### Database Schema Design
1. Use separate `paper_code` and `session` fields
2. Store diagram as structured object with consistent fields
3. Make `alternate_correct_answer` optional
4. Preserve original session numbers
5. Add `schema_version` field to track dataset version

### Import Pipeline
1. Implement schema adapters for each dataset version
2. Validate all required fields before import
3. Flag inconsistencies for manual review
4. Maintain original JSON as source of truth
5. Create import logs with any transformations applied

### Data Validation Rules
1. All questions must have: year, department, paper, session, question_number, type, marks, question
2. MCQ/MSQ must have options object with A, B, C, D keys
3. correct_answer must be array
4. NAT questions may have null options
5. diagram must be normalized to object structure
6. verification must be one of allowed values

## Conclusion

The **GATE QUEST** dataset collection is comprehensive and well-structured, covering 6 years of GATE CS question papers with 520 total questions. The data quality is generally high with consistent field presence and accurate content.

**Key issues to address:**
1. Diagram field structure variation (2021-2023 vs 2024-2026)
2. Paper naming inconsistency
3. Missing 2026 CS-1 dataset
4. Filename convention for 2023 dataset

These issues are manageable with proper schema adapters and database design. The datasets are suitable for building the GATE QUEST platform with appropriate normalization during the import process.

**Overall Assessment:** ✓ Ready for Phase 2 (Database Schema Design)
