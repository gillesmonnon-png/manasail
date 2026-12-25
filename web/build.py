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
