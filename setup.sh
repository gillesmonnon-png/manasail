#!/usr/bin/env bash
# Génère les dossiers iOS et Android (flutter create), règle l'app pour l'iPad, puis lance les tests.
set -euo pipefail

flutter create --org be.manaquest --project-name manasail --platforms android,ios .
flutter pub get

python3 - <<'PY'
import re, pathlib
p = pathlib.Path('ios/Runner/Info.plist')
s = p.read_text()
s = re.sub(r'(<key>CFBundleDisplayName</key>\s*<string>)[^<]*(</string>)', r'\1ManaSail\2', s)
if 'ITSAppUsesNonExemptEncryption' not in s:
    i = s.rfind('</dict>')
    s = s[:i] + '\t<key>ITSAppUsesNonExemptEncryption</key>\n\t<false/>\n\t<key>UIRequiresFullScreen</key>\n\t<true/>\n' + s[i:]
p.write_text(s)
m = pathlib.Path('android/app/src/main/AndroidManifest.xml')
m.write_text(re.sub(r'android:label="[^"]*"', 'android:label="ManaSail"', m.read_text(), count=1))
# iPhone et iPad (l'app vise d'abord la tablette)
x = pathlib.Path('ios/Runner.xcodeproj/project.pbxproj')
x.write_text(x.read_text().replace('TARGETED_DEVICE_FAMILY = 1;', 'TARGETED_DEVICE_FAMILY = "1,2";'))
print('Réglages iOS et Android appliqués.')
PY

flutter test
