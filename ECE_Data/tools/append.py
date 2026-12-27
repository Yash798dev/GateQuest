"""Appends sentences to sections of *.src batches. Usage: python append.py <paper_id> < spec
spec lines: "<qno> <tag> <text>", tag = C U S F T V R oA oB oC oD (see mk.py)."""
import sys, io, re, glob, os
root = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'source', sys.argv[1]))
add = {}
for line in sys.stdin.buffer.read().decode('utf-8').split('\n'):
    if line.strip():
        no, tag, text = line.split(' ', 2)
        add[(int(no), tag)] = text.strip()
for path in glob.glob(os.path.join(root, '*.src')):
    blocks = re.split(r'(?m)^(?=@Q )', io.open(path, encoding='utf-8').read())
    for i, b in enumerate(blocks):
        if not b.startswith('@Q '):
            continue
        no = int(b[3:].split('|')[0])
        for tag in [t for (q, t) in list(add) if q == no]:
            m = re.search(r'(?ms)^%' + tag + r' .*?(?=\n%|\n*\Z)', b)
            sep = '\n\n' if tag in ('S', 'U') else ' '
            b = b[:m.end()] + sep + add.pop((no, tag)) + b[m.end():]
        blocks[i] = b
    io.open(path, 'w', encoding='utf-8', newline='\n').write(''.join(blocks))
if add:
    print('NOT APPLIED', sorted(add))
