# ManaSail Simulator

Simulateur 2D de manœuvres de voiliers pour tablette, par ManaQuest Experience.

## Phase 0 : prototype web

Catamaran 42 pieds générique, amarrage cul à quai à la pendille, avec vent, rafales, courant et chargement.

- `web/src/sim.js` : moteur physique (avance, dérive, lacet, safrans, hélices, fardage, amarres)
- `web/src/app.js` : interface tablette (manettes monolevier, barre à roue, instruments, scoring)
- `web/src/index.template.html` : page et styles
- `web/build.py` : assemble `web/dist/index.html` en un seul fichier
- `web/test/sim.test.js` : tests de la physique (`node --test web/test/sim.test.js`)

Version jouable : https://claude.ai/artifact/HM81eRroyEpYPcdmYyg9gY

## App Flutter (iPad et Android)

- `lib/sim/sim.dart` : moteur physique (portage du prototype web)
- `lib/game/mooring_game.dart` : mission, manettes monolevier, score
- `lib/ui/` : carte du port, cockpit, briefing et débriefing
- `test/` : tests physique, mission et écran (GitHub Actions à chaque envoi)
- `setup.sh` : génère les dossiers iOS et Android (`flutter create`) et règle l'app
- `codemagic.yaml` : workflow « ManaSail — iPad (TestFlight) », identifiant `be.manaquest.manasail`
