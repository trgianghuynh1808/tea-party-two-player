"""Draws the whole wardrobe: client/public/assets/fashion/ (see ../CONTRACT.md, part 3).

  python build.py              draw and export everything
  python build.py --check      draw again next to it, compare byte by byte, then check every item, build, pose and view
  python build.py --only a,b   redraw only these ids (while designing)
  python build.py --sheets     pictures of everything for review, from the exported files (.claude/screenshots/)

Needs Python 3.10+ with numpy and Pillow 12 (other versions draw the same pixels but compress the PNGs differently, so
--check reports every file). All art is drawn by these scripts from curves; no picture is read.
"""
import argparse, os, sys, time
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); ROOT = os.path.normpath(HERE+'/../../../..')
OUT = ROOT+'/client/public/assets/fashion'
if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('--check', action='store_true'); ap.add_argument('--sheets', action='store_true'); ap.add_argument('--only')
    ap.add_argument('--out', default=OUT); ap.add_argument('--procs', type=int, default=1); a = ap.parse_args(); t = time.time()
    if a.check: import check; sys.exit(check.main(a.out, a.procs))
    elif a.sheets: import anh; anh.main(a.out, ROOT+'/.claude/screenshots')
    else:
        import export
        files = export.export(a.out, a.procs, a.only.split(',') if a.only else None)
        print(len(files), 'files', sum(map(len, files.values()))//1024, 'KB', round(time.time()-t), 's')
