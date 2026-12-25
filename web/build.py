import pathlib
r = pathlib.Path(__file__).parent
t = (r/'src/index.template.html').read_text()
t = t.replace('/*SIM*/', (r/'src/sim.js').read_text().replace('</script', '<\\/script'))
t = t.replace('/*APP*/', (r/'src/app.js').read_text().replace('</script', '<\\/script'))
(r/'dist').mkdir(exist_ok=True)
(r/'dist/index.html').write_text(t)
print(len(t), 'octets')

# Exercice prise de ris
t = (r/'reef/index.template.html').read_text()
t = t.replace('/*SAIL*/', (r/'reef/sail.js').read_text().replace('</script', '<\\/script'))
t = t.replace('/*APP*/', (r/'reef/app.js').read_text().replace('</script', '<\\/script'))
(r/'dist/reef.html').write_text(t)
print(len(t), 'octets (prise de ris)')

# Site GitHub Pages : port d'attache + exercices + VHF
import shutil
d = r.parent/'docs'
shutil.copy(r/'hub/index.html', d/'index.html')
shutil.copy(r/'hub/autorites.html', d/'autorites.html')
shutil.copy(r/'hub/douanes.html', d/'douanes.html')
shutil.copy(r/'hub/feux.html', d/'feux.html')
shutil.copy(r/'hub/capitainerie.html', d/'capitainerie.html')
shutil.copy(r/'hub/regate.html', d/'regate.html')
shutil.copy(r/'hub/croisiere-hyeres.html', d/'croisiere-hyeres.html')
shutil.copy(r/'hub/jetski.html', d/'jetski.html')
shutil.copy(r/'hub/hom.html', d/'hom.html')
shutil.copy(r/'hub/baie.html', d/'baie.html')
shutil.copy(r/'hub/croisiere-ostende.html', d/'croisiere-ostende.html')
shutil.copy(r/'hub/saves.js', d/'saves.js')
shutil.copy(r/'hub/brevets.html', d/'brevets.html')
shutil.copy(r/'hub/brevets.html', d/'brevets.html')
shutil.copy(r/'src/sim.js', d/'sim.js')
shutil.copy(r/'dist/index.html', d/'amarrage.html')
shutil.copy(r/'dist/reef.html', d/'ris.html')
print('docs/ : index.html, amarrage.html, ris.html')
