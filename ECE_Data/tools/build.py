"""Builds ECE_Data/dataset/*.json and the figure PNGs from hand-written sources.

Sources per paper, in ECE_Data/source/<paper_id>/:
  meta.json   {"year","paper","session","pdf","exp_dir"}
  key.txt     "<qno> <MCQ|MSQ|NAT> <key>"  key: A / B;D / A;D|A;C;D / 0.95:1.05 / -36.5:-34.5|34.5:36.5
  *.q.txt     questions:  "#Q no | subject | topic | difficulty | page"
              statement lines, "(A) .." option lines,
              "#FIG page x0 y0 x1 y1 | description"  (x/y as fractions of the page)
Explanations are the solution-book files in exp_dir; the short "explanation" and
"why_others_are_wrong" dataset fields are derived from them.
Usage: python ECE_Data/tools/build.py 2026_EC
"""
import json, re, sys, glob, os
import fitz

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
TAXONOMY = {
    'Engineering Mathematics': ['Linear Algebra', 'Calculus', 'Differential Equations', 'Vector Analysis',
                                'Complex Analysis', 'Probability and Statistics'],
    'Networks, Signals and Systems': ['Circuit Analysis', 'Time and Frequency Domain Analysis of Linear Circuits',
                                      'LTI Systems', 'Continuous-time Signals', 'Discrete-time Signals'],
    'Electronic Devices': ['Energy Bands and Semiconductors', 'Carrier Transport', 'P-N Junction and Zener Diode',
                           'BJT', 'MOS Capacitor and MOSFET', 'Optoelectronic Devices'],
    'Analog Circuits': ['Diode Circuits', 'BJT and MOSFET Amplifiers', 'Op-amp Circuits'],
    'Digital Circuits': ['Number Representations', 'Combinational Circuits', 'Sequential Circuits',
                         'Data Converters', 'Semiconductor Memories', 'Computer Organization'],
    'Control Systems': ['Transfer Function, Block Diagram and Signal Flow Graph', 'Transient and Steady-state Analysis',
                        'Frequency Response, Bode and Nyquist Plots', 'Routh-Hurwitz Stability and Root Locus',
                        'Compensators and PID Controllers', 'State Variable Analysis'],
    'Communications': ['Random Processes', 'Analog Communications', 'Information Theory', 'Digital Communications'],
    'Electromagnetics': ["Maxwell's Equations", 'Plane Waves and Properties',
                         'Transmission Lines, Waveguides and Antennas'],
}

def read(path):
    with open(path, encoding='utf-8') as f:
        return f.read().replace('\r\n', '\n')

def parse_key(path):
    key = {}
    for line in read(path).split('\n'):
        if line.strip():
            no, typ, val = line.split()
            key[int(no)] = (typ, val)
    return key

def parse_questions(folder):
    out = {}
    for path in sorted(glob.glob(os.path.join(folder, '*.q.txt'))):
        for block in re.split(r'(?m)^(?=#Q )', read(path)):
            if not block.startswith('#Q '):
                continue
            lines = block.rstrip().split('\n')
            head = [p.strip() for p in lines[0][3:].split('|')]
            no, subject, topic, difficulty, page = int(head[0]), head[1], head[2], head[3], int(head[4])
            body, options, figs, cur = [], {}, [], None
            for line in lines[1:]:
                m = re.match(r'^\(([A-D])\)\s?(.*)$', line)
                if line.startswith('#FIG '):
                    geo, desc = line[5:].split('|', 1)
                    p, *box = geo.split()
                    figs.append((int(p), [float(v) for v in box], desc.strip()))
                elif m:
                    cur = m.group(1)
                    options[cur] = m.group(2)
                elif cur:
                    options[cur] += '\n' + line
                else:
                    body.append(line)
            assert no not in out, f'duplicate question {no}'
            out[no] = dict(subject=subject, topic=topic, difficulty=difficulty, page=page, figs=figs,
                           question='\n'.join(body).strip(), options={k: v.strip() for k, v in options.items()})
    return out

def parse_explanations(folder):
    out = {}
    for path in sorted(glob.glob(os.path.join(folder, '*.exp.txt'))):
        for block in re.split(r'(?m)^(?==== )', read(path)):
            if not block.startswith('=== '):
                continue
            no = int(block.split('\n')[0].split('|')[-1])
            sections, options = {}, {}
            for part in re.split(r'(?m)^@@ ', block)[1:]:
                head, _, body = part.partition('\n')
                words = head.split('|')[0].split()
                if words[0] == 'option':
                    options[words[1]] = (head.split('|')[1].strip(), body.strip())
                else:
                    sections[words[0]] = body.strip()
            status = re.search(r'(?m)^status: (\w+)', block).group(1)
            note = re.search(r'(?m)^note: (.*)$', block)
            out[no] = dict(sections=sections, options=options, status=status, note=note and note.group(1))
    return out

def render_figures(doc, paper_id, year, no, figs):
    """One PNG per question; several regions are stacked vertically."""
    from PIL import Image
    parts = []
    for page, (x0, y0, x1, y1), _ in figs:
        pg = doc[page - 1]
        r = pg.rect
        pm = pg.get_pixmap(dpi=200, clip=fitz.Rect(x0 * r.width, y0 * r.height, x1 * r.width, y1 * r.height))
        part = Image.frombytes('RGB', (pm.width, pm.height), pm.samples)
        # trim the white margin (the faint page watermark counts as white)
        bb = part.convert('L').point(lambda v: 255 if v < 225 else 0).getbbox()
        if bb:
            part = part.crop((max(bb[0] - 12, 0), max(bb[1] - 12, 0), min(bb[2] + 12, part.width), min(bb[3] + 12, part.height)))
        parts.append(part)
    img = Image.new('RGB', (max(p.width for p in parts), sum(p.height for p in parts) + 12 * (len(parts) - 1)), 'white')
    y = 0
    for p in parts:
        img.paste(p, (0, y))
        y += p.height + 12
    rel = f'diagrams/ec/{year}/{paper_id.lower()}_q{no:02d}.png'
    dest = os.path.join(ROOT, 'frontend', 'public', rel)
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    img.save(dest, optimize=True)
    return '/' + rel

def build(paper_id):
    src = os.path.join(ROOT, 'ECE_Data', 'source', paper_id)
    meta = json.loads(read(os.path.join(src, 'meta.json')))
    key = parse_key(os.path.join(src, 'key.txt'))
    qs = parse_questions(src)
    ex = parse_explanations(os.path.join(ROOT, meta['exp_dir']))
    doc = fitz.open(os.path.join(ROOT, meta['pdf']))
    data, problems = [], []
    for no in sorted(qs):
        q = qs[no]
        typ, val = key[no]
        section = 'GA' if no <= 10 else 'EC'
        marks = 1 if (no <= 5 or 11 <= no <= 35) else 2
        if section == 'GA':
            if q['subject'] != 'General Aptitude':
                problems.append(f'Q{no}: GA subject')
        elif q['topic'] not in TAXONOMY.get(q['subject'], []):
            problems.append(f"Q{no}: not in syllabus taxonomy: {q['subject']} / {q['topic']}")
        if typ != 'NAT' and sorted(q['options']) != list('ABCD'):
            problems.append(f"Q{no}: options {sorted(q['options'])}")
        e = ex.get(no)
        if not e:
            problems.append(f'Q{no}: no explanation')
            continue
        diagram = None
        if q['figs']:
            diagram = {
                'description': ' '.join(d for _, _, d in q['figs'] if d),
                'source_page': q['figs'][0][0],
                'file_path': render_figures(doc, paper_id, meta['year'], no, q['figs']),
                'file_type': 'image/png',
            }
        item = {
            'year': meta['year'], 'department': 'EC', 'paper': meta['paper'], 'session': meta['session'],
            'question_number': no, 'section': section, 'type': typ, 'marks': marks,
            'question': q['question'], 'options': q['options'] or None, 'correct_answer': None,
            'subject': q['subject'], 'topic': q['topic'],
            'explanation': e['sections']['solution'] + '\n\n' + e['sections']['final'],
            'difficulty': q['difficulty'], 'diagram': diagram, 'source_page': q['page'],
            'verification': 'official_key_matched' if e['status'] == 'verified' else 'needs_review',
            'why_others_are_wrong': {l: b for l, (v, b) in sorted(e['options'].items()) if v == 'incorrect'},
        }
        if typ == 'NAT':
            ranges = [[float(x) for x in part.split(':')] for part in val.split('|')]
            item['accepted_min'], item['accepted_max'] = ranges[0]
            if len(ranges) > 1:
                item['alternate_correct_answer'] = [f'{a:g}-{b:g}' for a, b in ranges[1:]]
        else:
            sets = [part.split(';') for part in val.split('|')]
            item['correct_answer'] = sets[0]
            if len(sets) > 1:
                # The grader takes one flat alternate set for MSQ (and a flat list of letters for MCQ).
                assert typ != 'MSQ' or len(sets) == 2, f'Q{no}: only one alternate MSQ key set is supported'
                item['alternate_correct_answer'] = [label for alt in sets[1:] for label in alt]
        if e['note']:
            item['review_note'] = e['note']
        data.append(item)
    blob = json.dumps(data, ensure_ascii=False, indent=2)
    bad = sorted({c for item in data for v in [item['question'], item['explanation']] for c in v if ord(c) < 32 and c != '\n'})
    if bad:
        problems.append(f'control characters in text: {bad!r}')
    out = os.path.join(ROOT, 'ECE_Data', 'dataset', f'GATE_{paper_id}_dataset_enriched.json')
    with open(out, 'w', encoding='utf-8', newline='\n') as f:
        f.write(blob + '\n')
    missing = sorted(set(key) - set(qs))
    print(f'{paper_id}: questions={len(data)} of {len(key)} figures={sum(1 for d in data if d["diagram"])} '
          f'missing={missing} problems={len(problems)}')
    for p in problems:
        print('  ', p)
    return not problems and not missing

if __name__ == '__main__':
    sys.exit(0 if all([build(p) for p in sys.argv[1:]]) else 1)
