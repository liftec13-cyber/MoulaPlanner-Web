# MoulaPlanner Web — 0.1.0

Première version autonome : **Event / Calendar** et **Comps**, avec les couleurs,
polices, icônes de spécialisation et logo de MPD. Les données restent dans le
projet Supabase existant. Les autres pages MPD et les fichiers de l'addon ne sont
pas gérés par le navigateur.

## Fonctionnalités

- Connexion Discord par PKCE, identité vérifiée et accès staff contrôlé par le serveur.
- Calendrier liste et mois ; création, modification, suppression et archivage avec choix de phase.
- Création à 20:40 Paris, inscriptions illimitées, template wowforever2, salon 🗓️Jour-21dec et message BOT éditable.
- Formats 40 / 20 / 10, groupes de cinq, déplacement et échange par glisser-déposer ; clic joueur puis destination utilisable sur écran tactile/clavier.
- Réserve commune aux compositions d'un même format ; recherche, tri par rôle, classe ou nom ; icônes et statuts spéciaux conservés.
- Clic droit ou Maj+F10 : spécialisations de la classe, sans écriture de spécialisation Raid-Helper.
- Copy/Paste local, remplacement confirmé, joueurs non inscrits ignorés et signalés.
- Publish Off / Channel, titre et Note éditables, traces des changements de spé et statuts dans le PNG ; téléchargement local possible.
- Sauvegarde automatique, brouillons et opérations durables propres au compte ; reprise bornée, respect de Retry-After, conflits conservés, export du travail en attente.
- Un seul onglet peut écrire pour un même compte ; les autres restent en lecture pour protéger la file locale.

## État de livraison

Développement et tests locaux terminés. **Aucune activation serveur ou publication
GitHub n'est effectuée par ce dossier.** La vraie connexion OAuth, les lectures et
écritures de la guilde et les envois Discord restent à valider après activation.
Les parcours navigateur utilisent des utilisateurs et événements synthétiques,
une clé de signature de test séparée et aucune requête métier réelle.

## Lancer localement

Node 24 est utilisé. Copier `.env.example` en `.env.local`, compléter avec la clé
**publishable** du projet, puis :

```text
npm ci --ignore-scripts
npm run dev
```

Adresse : http://127.0.0.1:5173/. Ne pas ouvrir index.html par file://.
Le serveur doit avoir les fonctions web activées et autoriser cette redirection
OAuth et cette origine CORS. Une clé service_role, sb_secret ou une clé de bot ne
doit jamais être ajoutée au navigateur, à ce dépôt ou aux variables de build.

## Vérification

```text
npm test
npm run build
npm run test:e2e
```

Les tests navigateur utilisent Chrome installé dans Program Files. Adapter
`playwright.config.ts` pour un autre système. PostgreSQL est testé séparément avec
`python tests/test_sql.py` dans un conteneur jetable sans réseau ni port exposé.
Docker n'intervient jamais dans la construction du site.

La clé privée de test est générée dans `../Build/WebappE2E`, hors de ce dépôt et du
paquet. Elle n'est ni la clé de production ni incluse dans le site. Une construction
avec cette clé de test est explicitement refusée.

## Activation — GO distinct requis

Voir `server/DEPLOYMENT.md`. Le workflow GitHub déploie seulement le site statique.
Il ne contient aucune autorisation de migration ou de déploiement des services.
Créer le dépôt autonome depuis le contenu de ce dossier, pas depuis tout MPD.
Ne pas publier `.env.local`, node_modules, les brouillons, les résultats des tests
ou les clés privées.

Les fichiers MPT signés restent distribués par le pont MPD existant. Le navigateur
ne lit et ne modifie aucun fichier du dossier AddOns.
