"""Suggests figure boxes (page fractions) for table-layout papers: python figbox.py paper.pdf page [page..]"""
import sys, fitz
doc = fitz.open(sys.argv[1])
for p in map(int, sys.argv[2:]):
    pg = doc[p - 1]; W, H = pg.rect.width, pg.rect.height
    rects = [fitz.Rect(d['rect']) for d in pg.get_drawings()]
    for i in pg.get_image_info():
        r = fitz.Rect(i['bbox'])
        if not (r.width > 0.6 * W or r.y1 < 0.1 * H):
            rects.append(r)
    keep = [r for r in rects if r.x0 > 0.2 * W and r.x1 < 0.87 * W and r.y0 > 0.09 * H and r.y1 < 0.91 * H
            and r.width < 0.55 * W and r.height < 0.3 * H
            and not (r.width < 1.5 and r.x0 < 0.19 * W)]
    keep.sort(key=lambda r: r.y0)
    groups = []
    for r in keep:
        if groups and r.y0 - groups[-1].y1 < 0.035 * H:
            groups[-1] |= r
        else:
            groups.append(fitz.Rect(r))
    out = [g for g in groups if g.width > 0.08 * W and g.height > 0.04 * H]
    print(p, [[round(g.x0 / W, 3), round(g.y0 / H, 3), round(g.x1 / W, 3), round(g.y1 / H, 3)] for g in out])
