"""Expands compact batch files (ECE_Data/source/<paper_id>/*.src) into *.q.txt and solution-book files.

    @Q no | subject | topic | difficulty | page
    statement, "(A) .." options, "#FIG .." lines
    %C title :: concept    %U understanding    %S solution    %F final
    %M key formulas (optional)    %X common mistakes (optional)
    %A/%B/%C?/%D option reasons are written "%oA text" .. "%oD text"
    %T takeaway           %V derived answer (default: from key.txt)    %R review note
Verdicts and derived answers come from key.txt. Usage: python ECE_Data/tools/mk.py 2024_EC
"""
import sys, os, re, glob, io, json

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
paper_id = sys.argv[1]
src = os.path.join(ROOT, 'ECE_Data', 'source', paper_id)
meta = json.load(io.open(os.path.join(src, 'meta.json'), encoding='utf-8'))
key = {}
for line in io.open(os.path.join(src, 'key.txt'), encoding='utf-8').read().split('\n'):
    if line.strip():
        no, typ, val = line.split()
        key[int(no)] = (typ, val)
exp_dir = os.path.join(ROOT, meta['exp_dir'])
os.makedirs(exp_dir, exist_ok=True)

for path in sorted(glob.glob(os.path.join(src, '*.src'))):
    qout, eout = [], []
    for block in re.split(r'(?m)^(?=@Q )', io.open(path, encoding='utf-8').read().replace('\r\n', '\n')):
        if not block.startswith('@Q '):
            continue
        parts = re.split(r'(?m)^%(oA|oB|oC|oD|C|U|S|F|T|V|R|M|X) ', block.rstrip())
        head = parts[0].rstrip()
        f = {parts[i]: parts[i + 1].rstrip() for i in range(1, len(parts), 2)}
        no = int(head[3:].split('|')[0])
        typ, val = key[no]
        if meta.get('no_official_key'):
            f.setdefault('R', 'The source PDF has no official answer key. This answer was solved independently and has not been checked against an official key.')
        qout.append('#Q ' + head[3:])
        correct = val.split('|')[0].split(';')
        derived = f.get('V') or (','.join(correct) if typ != 'NAT' else val.split('|')[0].split(':')[0])
        title, concept = f['C'].split(' :: ', 1)
        e = [f"=== {meta['year']} | {meta['paper']} | {meta['session']} | {'GA' if no <= 10 else 'EC'} | {no}",
             'status: ' + ('review' if 'R' in f else 'verified'), 'derived: ' + derived]
        if 'R' in f:
            e.append('note: ' + f['R'])
        e += [f'@@ concept | Concept: {title}', concept]
        if 'M' in f:
            e += ['@@ formulas | Key formulas', f['M']]
        e += ['@@ understanding | Understanding the question', f['U'],
              '@@ solution | Step-by-step solution', f['S'], '@@ final | Final answer', f['F']]
        if typ != 'NAT':
            for l in 'ABCD':
                e += [f"@@ option {l} | {'correct' if l in correct else 'incorrect'}", f['o' + l]]
        if 'X' in f:
            e += ['@@ mistakes | Common mistakes', f['X']]
        e += ['@@ takeaways | GATE takeaway', f['T']]
        eout.append('\n'.join(e))
    name = os.path.splitext(os.path.basename(path))[0]
    io.open(os.path.join(src, name + '.q.txt'), 'w', encoding='utf-8', newline='\n').write('\n'.join(qout) + '\n')
    io.open(os.path.join(exp_dir, f'batch_{name}.exp.txt'), 'w', encoding='utf-8', newline='\n').write(
        f"# GATE {meta['year']} {meta['paper']} - {name}\n\n" + '\n\n'.join(eout) + '\n')
    print(name, len(eout))
