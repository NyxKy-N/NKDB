from pathlib import Path
folder=Path(defines['folder'])
files=[str(folder/'NKDB.app'),str(folder/'NKDB Exam.app')]
symlinks={'Applications':'/Applications'}
icon_locations={'NKDB.app':(130,236),'NKDB Exam.app':(330,236),'Applications':(610,236)}
window_rect=((120,120),(740,420))
background=str(Path('dist/installer.png').resolve())
icon_size=102
text_size=14
format='UDZO'
show_status_bar=False
show_toolbar=False
