# Achats et frais

Application web pour saisir les achats et frais, les valider et suivre l'historique des prix par fournisseur.
Fonctionne sur PC et téléphone (installable depuis le navigateur : « Ajouter à l'écran d'accueil »).

## Essayer tout de suite (mode démo)
Ouvrir `index.html` dans Chrome ou Edge. Tant que `config.js` est vide, l'application tourne en mode démo :
les données d'exemple restent dans ce navigateur uniquement.

## Mise en service avec Supabase (données partagées en ligne)
1. Créer un compte gratuit sur https://supabase.com puis un projet (région Europe, par exemple Frankfurt).
2. SQL Editor > New query : coller le contenu de `supabase/schema.sql`, puis Run.
3. Authentication > Sign In / Providers : désactiver « Allow new users to sign up ».
4. Authentication > Users > Add user : créer un utilisateur pour Jawad et un pour la caisse (e-mail + mot de passe, « Auto confirm »).
5. Project Settings > API : copier « Project URL » et la clé « anon public » dans `config.js`.
6. Mettre le dossier en ligne sur un hébergement statique (GitHub Pages, Netlify ou Cloudflare Pages).

La clé « anon public » peut être visible dans le code : l'accès aux données est protégé par la connexion
(seuls les utilisateurs créés à l'étape 4 peuvent lire ou écrire).

## Fichiers
- `index.html`, `style.css`, `app.js` : l'application
- `config.js` : adresse et clé Supabase
- `supabase/schema.sql` : tables, sécurité et stockage des photos
- `vendor/supabase.js` : bibliothèque Supabase (v2)
- `manifest.json`, `sw.js`, `icons/` : installation sur téléphone
