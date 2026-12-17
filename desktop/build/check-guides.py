from pathlib import Path
import sys,unicodedata
import pymupdf

folder=Path(sys.argv[1])
v=sys.argv[2]
names=['Installation Guide - English.pdf','安装使用手册 - 中文.pdf',"Guida all'installazione - Italiano.pdf"]
files={unicodedata.normalize("NFC",p.name):p for p in folder.iterdir()}
assert set(files)==set(names+['NKDB.app','NKDB Exam.app',f'NKDB-{v}.dmg']),files.keys()
for name,phrase in zip(names,['First launch','首次启动','Primo avvio']):
    with pymupdf.open(files[name]) as doc:
        assert len(doc)==7 and doc[0].get_images()
        assert phrase in doc[3].get_text()
        fonts=set()
        for page in doc:
            assert v in page.get_text()
            assert page.get_pixmap(matrix=pymupdf.Matrix(.5,.5)).width>200
            fonts.update(f[0] for f in page.get_fonts())
        if name==names[1]:
            assert any('NotoSansSC' in doc.extract_font(x)[0] and doc.extract_font(x)[3] for x in fonts)
        print('PDF verified',name)
