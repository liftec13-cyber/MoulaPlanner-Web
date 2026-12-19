# Activation proposée — non appliquée

Cette livraison autorise le développement et les tests locaux. La migration, les
trois déploiements Edge, la redirection OAuth et la mise en ligne nécessitent le
GO de production prévu dans C:/ProjectPexForever/AGENTS.md.

## Portée exacte

Projet Supabase : `itwmcneyryrnaoqnsvdk` ; guilde `1549887981014360166`.

1. Sauvegarder les définitions courantes de registration_identity_v1 et
   settings_staff_record_active_v1, les trois paquets Edge et leur configuration.
   Revalider les empreintes des fonctions et `edge-sources.json` avant application.
2. Appliquer `web-access-PROPOSE.sql` une fois : une table privée de profils web,
   un vérificateur staff privé, trois nouvelles fonctions publiques (session,
   bootstrap et snapshot), deux adaptations de vérification d'identité existantes.
   Aucun nouveau droit métier, changement d'inscription, changement de compo ou
   copie d'historique. Les profils web restent liés au compte/session et expirent
   au plus tard dans 15 minutes. Les révocations et la fraîcheur Discord restent
   obligatoires. La session native existante n'est pas remplacée à la connexion web.
3. Appliquer `edge-cors.patch` aux trois sources indiquées, copier `cors.mjs` comme
   `web-cors.mjs` près de chaque entrée et déployer les paquets complets existants.
   Les corps des handlers, budgets, signatures et vérifications restent inchangés.
   Configurer `MOULA_WEB_ORIGINS` à `["https://liftec13-cyber.github.io"]` ; ajouter
   `http://127.0.0.1:5173` seulement si le test local réel est approuvé.
4. Ajouter exactement `https://liftec13-cyber.github.io/MoulaPlanner-Web/` à la liste
   de redirections autorisées de Supabase Auth, en conservant toutes celles de MPD.
   Supabase reste le callback Discord ; aucun changement d'application Discord
   n'est normalement nécessaire pour ce parcours OAuth hébergé par Supabase.
5. Créer le dépôt autonome `liftec13-cyber/MoulaPlanner-Web` (visibilité à confirmer
   lors du GO). Ne transférer que les sources listées dans le manifeste de revue.
   Le site statique peut être visible publiquement ; ses données restent protégées
   par la connexion Discord et les permissions serveur, pas par l'URL.
6. Définir la variable GitHub `SUPABASE_PUBLISHABLE_KEY` avec la clé publique du
   projet. Activer Pages avec GitHub Actions et publier main. Les Actions sont
   épinglées à leurs commits vérifiés. Le workflow ne possède pas de clé admin.
7. Valider une vraie connexion staff, un refus non-staff, la lecture de calendrier
   et les écritures uniquement sur un événement de test explicitement autorisé.
   Vérifier la réception des mêmes compositions dans MPD/MPT. Un test Publish réel
   demande une autorisation d'envoi distincte. Ne pas déplacer de joueurs réels
   pour prétendre vérifier la livraison.

## Retour arrière

Arrêter les nouvelles écritures web et préserver/exporter toute opération en attente.
Restaurer les trois paquets Edge et la configuration CORS antérieure. Retirer seulement
la nouvelle redirection OAuth et désactiver le site/workflow. Sauvegarder la nouvelle
table si des profils existent, puis appliquer `rollback-PROPOSE.sql` seulement après
approbation. Il restaure les deux définitions d'origine et retire les ajouts web.
MPD/MPT et leurs données métier ne sont ni réinstallés ni supprimés.

## Limites explicites

La mise en ligne ne supprime pas les limites Supabase, Discord ou Raid-Helper.
Une réponse 429 entraîne une attente affichée et une reprise, pas un contournement.
Un résultat d'envoi Discord ambigu reste protégé contre une deuxième publication.
Les conflits entre utilisateurs conservent le brouillon pour examen ; ils ne sont
pas écrasés par la dernière modification reçue. Le navigateur doit conserver son
stockage local pour garder les opérations non confirmées.
