# Mettre ManaSail en ligne sur manaquestexperience.com

Le site est entièrement statique : tout est dans le dossier `docs/` (construit par `python3 web/build.py`).
Aucune base de données à installer sur le serveur : comptes, progression et temps réel passent par Supabase.

## Où le mettre

Proposition : `https://www.manaquestexperience.com/manasail/`
(dossier serveur `/var/www/manaquestexperience.com/manasail/`, à côté de SkipperLog et de /ManaRide, sans toucher au reste).

## Copier les fichiers (sans rien effacer sur le serveur)

Depuis un ordinateur qui a le dépôt :

```
python3 web/build.py
rsync -av docs/ UTILISATEUR@SERVEUR:/var/www/manaquestexperience.com/manasail/
```

Pas d'option `--delete` : on ajoute et on remplace, on n'efface jamais rien sur le serveur.
Sans rsync, un client FTP/SFTP (FileZilla) fait la même chose : envoyer le contenu de `docs/` dans `manasail/`.

## Après la copie

1. Supabase → Authentication → URL Configuration → Redirect URLs : ajouter `https://www.manaquestexperience.com/manasail/*`
   (pour le lien « mot de passe oublié »).
2. Ouvrir `https://www.manaquestexperience.com/manasail/` et se connecter avec son compte (le même que ManaRide).
3. Comme le site ManaQuest utilise le même projet Supabase, la connexion pourra être partagée entre les pages
   du même domaine (même adresse exacte, avec ou sans « www »).

## Paiement

Prévu après la phase de test (Stripe, contenu Capt'n verrouillé côté serveur).
