# MoulaPlanner Web — 0.5.0

Application autonome : **Event / Calendar**, **Comps**, **Archives** et **Logs Analytics**, avec les couleurs,
polices, icônes de spécialisation et logo de MPD. Les données restent dans le
projet Supabase existant. Les autres modules MPD et les fichiers de l'addon ne sont
pas gérés par le navigateur.

## Logs Analytics — 0.5.0

- Onglet à droite d’Archives. Analyse explicite d’un rapport Warcraft Logs Forever, avec les vues General, Caster, Healer, Physical, Tank et leurs tableaux de sorts/activité.
- Calculs et configuration repris de la feuille RPB fournie ; provenance des sources conservée côté serveur. Les neuf vues sont construites sans exécuter une formule arbitraire.
- Connexion API v2 : Client ID et Client Secret masqués, vérifiés avant remplacement. Aucun secret enregistré dans le navigateur ou dans ce dépôt public. L’ancienne clé API v1 de la feuille n’est pas acceptée comme identifiant v2.
- Lecture réservée au staff avec `events.read` et `registrations.read`. Remplacement réservé au même staff avec `events.manage`, recontrôlé après la vérification des nouveaux identifiants. Le secret existant n’est jamais renvoyé au navigateur.
- Cache central distinct des événements/compositions, expiration de 24 h et admission bornée à huit analyses distinctes. Les mêmes paramètres et données du rapport réutilisent l’analyse existante ; reprise par étape après une interruption, avec bail contre les doubles lectures.
- Les pauses Warcraft Logs ne bloquent pas les endpoints Event/Comps. Le rafraîchissement partagé reste à 30 secondes. Une analyse avance seulement pendant l’ouverture de Logs Analytics et reprend au retour ; aucun nouveau Cron ni envoi Discord.
- Tests locaux avec données fictives. Comparaison numérique d’un vrai rapport avec la feuille et connexion WCL réelle encore nécessaires après activation. Aucun résultat de performance ou de parité complète n’est revendiqué avant cette comparaison.

L’activation exige la migration privée et le service `moula-logs-analytics` préparés dans le projet serveur, plus un secret Edge `MOULA_LOGS_CREDENTIAL_KEY` généré aléatoirement (32 octets en base64). Il enveloppe les identifiants avec Web Crypto AES-GCM avant leur enregistrement dans Vault : même les paramètres SQL ne contiennent pas le secret en clair. Cette clé serveur doit être conservée ; la changer sans reprise rendrait les identifiants précédents illisibles. Les identifiants WCL sont ensuite saisis uniquement dans le formulaire protégé de la webapp.

## Changements partagés MPD / Web — 0.4.4

- Après un refus explicite `SOURCE_CHANGED` ou `REVISION_CONFLICT`, relire les données centrales et reprendre seulement les déplacements compatibles. Les autres placements, spécialisations et inscriptions sont conservés.
- Les anciens déplacements retenus pour ces deux motifs sont réévalués après ouverture. Aucun besoin d'abandonner un placement quand le joueur et sa destination n'ont pas été modifiés ailleurs.
- Un joueur déplacé différemment, une destination occupée, un changement de configuration ou un événement archivé restent protégés ; la demande locale est conservée avec une explication précise. Trois reprises successives maximum, puis arrêt lisible.
- Une réponse réseau inconnue garde exactement son UUID et son enveloppe. Les pauses serveur et les droits restent respectés. Le rafraîchissement partagé conserve sa fréquence de 30 secondes, y compris avec un brouillon compatible.
- Aucun changement serveur, installation MPD/MPT ni envoi Discord pour les tests. Les scénarios multi-utilisateurs sont simulés ; la réception entre deux vrais clients doit être distinguée de ces tests.

## Brouillons et liaisons de personnages — 0.4.3

- Les anciennes liaisons vides (`null`) sont reconnues comme des données à actualiser, comme les anciennes liaisons absentes. Une lecture cohérente ajoute un marqueur de version ; une liaison réellement non résolue peut rester vide sans relancer les lectures en boucle.
- Un ancien refus `P0001` peut revérifier une seule fois son enveloppe inchangée. Seul un refus explicite de liaison autorise ensuite une reprise avec les identités actualisées et le même placement ; un changement des données métier reste un conflit.
- La reprise après refus de liaison renouvelle le registre des personnages. Les placements en attente, UUID d'une réponse inconnue, permissions, signatures et révisions restent protégés. Aucun changement serveur ou des applications installées.

## Création des événements — 0.4.2

- La règle serveur accepte les compteurs positifs utilisés par la webapp jusqu'à 2 147 483 646. Les autres contrôles et les permissions sont conservés.
- Aucune réémission automatique des créations échouées. Les anciennes demandes rejetées avant le correctif à cause de leur compteur à 10 chiffres sont écartées uniquement après une lecture signée sans reçu, pour permettre une nouvelle création manuelle.
- Un résultat connu, un conflit, une autre erreur ou une demande d'un autre profil restent préservés. Le rythme de synchronisation reste inchangé.

## Enregistrement des compositions — 0.4.1

- Les déplacements, échanges et copier-coller envoient la liaison centrale du personnage, y compris les joueurs déjà placés. Une liaison révoquée reste non résolue ; aucun autre personnage n'est choisi automatiquement.
- Les lectures réutilisent les droits et lecteurs existants de MPD. Le registre est conservé en mémoire jusqu'au changement de sa base centrale ; la cohérence est contrôlée avant utilisation.
- Après un refus explicite de liaison, une seule reprise conserve le placement demandé si les révisions, inscrits, statuts et compositions centrales sont inchangés. Un vrai conflit conserve le travail et son message. Une réponse réseau inconnue conserve le même identifiant d'opération.
- Les anciens refus P0001 sont revérifiés une fois avec leur enveloppe d'origine avant de décider s'ils sont récupérables. Aucune modification serveur, de droits ou de fréquence de synchronisation.

## Mode MOBILE — 0.4.0

- Bouton MOBILE à gauche du pseudo Discord ; affichage tactile activé par défaut avec un pointeur tactile, préférence conservée sur l'appareil.
- Appui sur un joueur, puis sur une case pour le déplacer ou l'échanger ; un second appui sur le joueur sélectionné annule la sélection. Aucun glisser nécessaire.
- Appui long pour les spécialisations ; le défilement au doigt annule l'appui long. Lignes et commandes agrandies, groupes par deux, réserve par deux et archives en une colonne.
- Même compte Discord, données, permissions, file de modifications, conflits et synchronisation à 30 secondes ; le mode bureau centré conserve sa réserve à trois joueurs par ligne.
- Les tests tactiles utilisent des téléphones émulés dans Chromium. Une vérification sur un vrai appareil reste nécessaire.

## Comps centrées et gestion des raids — 0.3.2

- Sélecteur, commandes, compos et réserve centrés ensemble ; cellules compactes conservées.
- Réserve : trois joueurs par ligne sur grand écran, deux sur écran étroit, états proches des pseudos.
- Le bouton + ouvre Create composition et Remove RAID A/B/etc. La suppression nécessite une confirmation et restitue les joueurs à la réserve sans changer leurs inscriptions.
- Suppression via la commande DELETE native existante, révision confirmée, journal durable, reprise avec le même UUID et contrôle de l'accusé serveur. Aucun changement de service, de droit ou du rythme de synchronisation.

## Présentation compacte — 0.3.1

- Compositions limitées en largeur : cellules environ deux fois moins larges sur écran large, sans réduire la police ni les icônes.
- Réserve en deux colonnes, avec les états immédiatement après les pseudos ; recherche et tris conservés.
- Archives : compositions par format en deux colonnes, avec réserve commune sous la grille ; une colonne sur écran étroit.
- Aucun changement des données figées, de la synchronisation à 30 secondes, des permissions ou des services serveur.

## Publish — 0.3.0

- La case Note est remplacée par Discord Message BOT, préremplie avec `@Officiers @Membres Compos raid`.
- Texte éditable sur plusieurs lignes, compteur et limite de 2 000 caractères ; les retours à la ligne sont conservés.
- Un clic explicite sur Publish Channel ou Publish Off envoie un seul message GROSSE MOULA : image des compositions, puis texte en dessous, avec les mentions des deux rôles résolues par le serveur.
- Le texte BOT est séparé du PNG téléchargé ; titre, groupes, statuts et traces de spécialisation restent dans l'image.
- Le service conserve les anciens clients image seule. Le nouveau contrat lie image, texte, événement, destination et UUID ; les résultats incertains ne sont pas renvoyés automatiquement.
- Aucune autorisation Discord n'est élargie. Les mentions nécessitent les droits existants du bot et restent limitées aux rôles Officiers et Membres.
- Cette version nécessite le service Publish préparé avec le contrat 3 ; application serveur et mise en ligne restent soumises au GO de livraison.

## Correctif 0.2.1 — attente de synchronisation

- Les lectures identiques des droits et notes staff sont regroupées ; le document signé est réutilisé pendant la fenêtre de lecture, lié au compte et au profil, sans prolonger son expiration.
- Les pauses explicites des lectures staff et des reçus sont indépendantes des commandes et des déplacements de composition. Une limite inconnue de la plateforme conserve sa pause globale.
- Retry-After reste respecté, même après rechargement. La reprise utilise le même UUID d'opération et ne renvoie pas une commande déjà acceptée pour relire son résultat.
- Les lectures staff reprennent automatiquement après la pause ; les échecs réseau sont espacés pour éviter les demandes répétées chaque seconde.
- Les compositions conservent leur lecture toutes les 30 secondes. Aucun quota, droit, fonction serveur ou fichier MPD/MPT natif modifié.
- 31 tests unitaires/API/signatures/CORS et 47 parcours navigateur passent. Le serveur réel a été consulté en lecture seule ; aucune action métier ni publication Discord de test effectuée.

## Archives — 0.2.0

- Archives par phase avec les onglets Register, Comps, Loot et Staff Note, selon le design MPD.
- Register conserve tous les inscrits et statuts figés, avec couleurs de classe, grille de 3 à 4 joueurs sur écran large et tri par classe.
- Compos figées avec groupes, effectifs et réserve calculée sur toutes les compos du même format 10/20/40.
- Loot affiche uniquement les attributions enregistrées dans l'archive. La sélection des sessions locales de butin au moment de l'archivage continue de se faire depuis MPD ; le navigateur ne lit aucun SavedVariables.
- Staff Note est visible et modifiable uniquement avec les droits staff signés. Les brouillons restent propres au compte, la limite est de 4096 octets UTF-8 et les versions concurrentes demandent une confirmation explicite.
- Clic droit staff : Edit (titre, dates UTC, description et phase) et Delete, avec confirmation et contrôle des révisions. La suppression d'archive conserve l'historique et ne supprime pas l'événement Raid-Helper.
- Les archives reprennent les publications natives signées utilisées par MPD/MPT. Les publications inchangées sont mises en cache en mémoire ; un refus d'accès masque les vues protégées.
- Synchronisation à 30 secondes conservée. Aucun nouveau droit, fonction serveur, fichier MPD/MPT natif ou addon modifié.
- 27 tests unitaires/API/signatures/CORS et 42 parcours navigateur vérifiés ; 222 contrôles du service Publish avec Discord simulé passent. Aucun envoi Discord réel de recette.

## Correctif 0.1.2

- Les inscriptions sont lues par le lecteur natif déjà utilisé par MPD : les traces centrales conservent la spécialisation d'origine et la dernière spécialisation actuelle. Le second traitement du lecteur web historique n'est plus appliqué aux inscriptions.
- Les changements faits depuis MPD sont visibles dès la lecture ; la trace reste après confirmation et rechargement, avec une seule ligne par joueur. Un retour à la spé d'inscription retire la trace.
- Les droits, les statuts, les placements, les opérations en attente et la synchronisation à 30 secondes sont conservés. Aucun changement de fonction, de droit ou de donnée serveur.
- 21 tests unitaires/API/CORS et 28 parcours navigateur passent, dont quatre parcours ciblés des traces et un export PNG.

## Correctif 0.1.1

- Les raids sont affichés dans l'ordre A/B/C/D pour les formats 10, 20 et 40, dans Comps, Publish et le PNG exporté. Seule la présentation est triée ; les identités et placements sauvegardés sont conservés.
- Un clic sur le titre, la carte ou la flèche déplie les inscrits sous l'événement. Même comportement depuis le mois ; Tank/Heal/DPS, statuts spéciaux et description restent visibles dans Calendar.
- Les menus de gestion restent indépendants du dépliage. L'accès explicite à Comps est conservé.
- 18 tests unitaires/API/CORS et 24 parcours navigateur vérifiés ; aucune modification serveur pour ce correctif.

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

**En ligne : [MoulaPlanner Web](https://liftec13-cyber.github.io/MoulaPlanner-Web/).**
Le déploiement GitHub Pages et les services web Supabase ont été activés après GO
humain. Le 19 décembre 2026, la connexion Discord et l'affichage des événements
réels ont été confirmés par le propriétaire sur son compte staff.

Les contrôles locaux couvrent 17 tests unitaires/API, 20 parcours navigateur et
28 contrôles PostgreSQL isolés. Les contrôles publics vérifient le chargement du
site, la redirection Discord, le refus des lectures anonymes et les origines CORS.
Les modifications métier, les envois Discord et la réception par deux clients
réels indépendants restent à valider en utilisation réelle ; aucun événement de
test, déplacement de joueur ou message Discord n'a été créé pour cette recette.

Le dépôt et la page de connexion sont publics pour l'hébergement gratuit.
L'accès aux données et aux opérations de la guilde reste contrôlé par le serveur,
avec une connexion Discord et les droits staff existants.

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

## Déploiement et modifications serveur

L'activation initiale est terminée. Tout nouveau changement serveur hors de la
portée autorisée nécessite son GO propre. Voir `server/DEPLOYMENT.md`. Le workflow GitHub déploie seulement le site statique.
Il ne contient aucune autorisation de migration ou de déploiement des services.
Créer le dépôt autonome depuis le contenu de ce dossier, pas depuis tout MPD.
Ne pas publier `.env.local`, node_modules, les brouillons, les résultats des tests
ou les clés privées.

Les fichiers MPT signés restent distribués par le pont MPD existant. Le navigateur
ne lit et ne modifie aucun fichier du dossier AddOns.

## Logs Analytics 0.5.1

Les tableaux suppriment les colonnes de classe vides. Les noms et les indicateurs
restent fixes pendant le défilement. Les sorts propres à une classe sont affichés
dans leur propre tableau. Cliquer sur un indicateur filtre les joueurs avec une
valeur positive ; recliquer rétablit la sélection complète, sans requête réseau.

Gear Issues reprend uniquement les règles de ce module de CLA 0.9.4 et la
configuration publique 0.9.3-c1 : enchantements manquants/insuffisants, exclusions,
équipement contre les morts-vivants sur Faerlina/Maexxna. Les autres onglets CLA
ne sont pas importés. Les valeurs d’équipement absentes restent inconnues.
Le périmètre est celui de l’analyse (combat, zone, boss/trash, wipes).

Add to Archives event conserve une copie centrale d’une analyse terminée dans
la nouvelle table privée logs_analytics_archives. Dans Archives, le cinquième
onglet Logs Analytics permet de la relire sans nouvelle analyse Warcraft Logs.
Les copies ne dépendent pas du cache de 24 h. Les lectures demandent les droits
staff de lecture des archives, événements, inscriptions et compositions ; le
rattachement exige aussi events.manage. Le serveur vérifie l’état ARCHIVED et
la révision choisie, copie son propre résultat et déduplique les reprises.
L’index ne renvoie que les métadonnées ; un seul résultat est lu à la sélection.
Les données ne sont pas publiées sur GitHub. Aucun contenu existant de l’archive,
aucune composition, inscription ou phase n’est modifié par ce rattachement.

Les analyses antérieures restent disponibles avec leur version d’origine.
Relancer Analyser après déploiement recalcule les filtres corrigés et Gear Issues.
La nouvelle table et la mise à jour Edge nécessitent leur GO de production.
