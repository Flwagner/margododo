# margododo

Application web autonome qui diffuse un bruit blanc de type sèche-cheveux pour aider bébé à s'endormir. Conçue pour être utilisée sur un smartphone, hébergée sur GitHub Pages (aucun backend).

## Fonctionnalités

- **Bruit blanc généré procéduralement** via la Web Audio API (passe-bas + léger bourdonnement moteur) — aucun fichier audio à fournir.
- **Durée paramétrable** : présélections (5, 10, 30, 60 min), mode continu ∞, ou curseur de 1 à 120 min.
- **Baisse progressive du volume** sur toute la durée (courbe quadratique `V·(1−t²)`) : le volume reste proche du réglage pendant la phase d'endormissement, puis décroît en douceur jusqu'au silence à la fin.
- **Contrôle média natif Android** (Media Session) : boutons lecture/arrêt et durée restante depuis le panneau de notifications et l'écran de verrouillage ; un tap rouvre l'app.
- **Notification persistante** : temps restant mis à jour en direct + bouton "Arrêter" ; un tap rouvre l'app.
- **Anneau de progression** autour du bouton lecture : le cercle se vide au fil du temps restant.
- **Badge d'icône** (Badging API) : le lanceur Android affiche les minutes restantes pendant la lecture.
- **Réglages mémorisés** : durée, volume et mode ∞ conservés entre deux sessions (`localStorage`).
- **Détection automatique** : le microphone peut surveiller les sons prolongés dans la bande vocale et lancer le bruit blanc pendant la durée configurée.
- **Surveillance immédiate ou différée** : au clic sur le bouton, choisir un démarrage maintenant ou dans 5 à 30 minutes (par pas de 5), avec compte à rebours et annulation.
- **Sensibilité réglable** : curseur de 0 à 100, mémorisé entre deux sessions, qui règle directement le seuil de −20 à −60 dBFS (plus sensible = seuil plus bas), sans calibration ambiante.
- **Jauge du microphone** : niveau sonore en direct et repère du seuil de déclenchement sur une même échelle.
- **Mode Local / Remote** : les mêmes contrôles permettent de lire/arrêter le son, choisir la durée, régler le volume ou la sensibilité et activer/désactiver la détection sur un autre téléphone via MQTT (WebSocket). En Remote, les détections de pleurs du téléphone chambre sont signalées par une notification et une vibration tant que la page est ouverte et connectée.
- **Mise à jour automatique** : bandeau "Nouvelle version disponible" quand une nouvelle version est déployée (stratégie *network-first* sur les navigations).
- **Écran maintenu allumé** pendant la lecture (Wake Lock API).
- **Mode nuit automatique en Local** : après 30 secondes sans interaction, un voile entièrement noir masque l'interface. Un toucher réaffiche les contrôles sans les activer. Le son, la surveillance et la télécommande continuent ; le mode Remote n'est pas masqué.
- **PWA installable** : ajout à l'écran d'accueil, fonctionnement hors ligne.
- UI responsive pensée pour le tactile (thème sombre, grandes zones de tap).

## Installation / mise en ligne

1. Pousser le contenu du repo sur `main` (aucune étape de build).
2. Activer GitHub Pages : **Settings → Pages → Deploy from a branch → `main` → `/ (root)`**.
3. L'app est alors disponible à l'URL `https://<utilisateur>.github.io/<repo>/`.

### Utilisation sur téléphone

1. Ouvrir l'URL dans Chrome sur Android, puis **Ajouter à l'écran d'accueil** (obligatoire pour les notifications et l'installation PWA).
2. Ouvrir l'app installée, appuyer sur **Lecture** → autoriser les notifications.
3. Le son se lance, la notification s'affiche (temps restant, bouton Arrêter) et le contrôle média apparaît au verrouillage.

### Surveillance automatique

1. Choisir une durée finie : le mode automatique n'est pas disponible avec la durée ∞.
2. Régler la sensibilité, puis appuyer sur **Activer la surveillance** et choisir **Maintenant** ou un délai de 5 à 30 minutes (par pas de 5). Autoriser le microphone : l'autorisation est demandée dès la programmation, puis le flux est immédiatement refermé.
3. Laisser l'application visible : la surveillance commence immédiatement ou à la fin du délai choisi, sans mesurer ni apprendre le bruit ambiant, et maintient l'écran allumé pendant l'attente. Le bouton affiche le compte à rebours et permet d'annuler le démarrage programmé.
4. Observer la jauge du microphone et ajuster la sensibilité pour placer le trait du seuil au-dessus du bruit blanc déjà présent, mais en dessous des pleurs si leurs niveaux le permettent. Les dBFS indiquent un niveau numérique, pas un volume acoustique en dB SPL.
5. Des sons au-dessus du seuil et satisfaisant le filtre vocal déclenchent la lecture lorsqu'ils cumulent 1,2 seconde sur les 3 dernières secondes. Les pauses sont tolérées. La surveillance reprend cinq secondes après la fin automatique de la lecture. Un arrêt manuel du son (bouton Arrêter, notification, contrôle média ou télécommande) désactive aussi la surveillance.

Un démarrage programmé est annulé par un changement de mode, la lecture manuelle du bruit blanc ou le passage à la durée ∞. Un rechargement de la page efface aussi la programmation, comme pour la surveillance active.

Le seuil ne s'adapte jamais automatiquement à la pièce. Un bruit blanc ou une voix qui dépasse le seuil et satisfait le filtre vocal peut donc déclencher la lecture. La jauge est en pause pendant la lecture et le délai de reprise. Un changement de sensibilité efface la fenêtre de détection précédente.

Le signal du microphone est analysé localement en temps réel. Il n'est ni enregistré, ni conservé, ni envoyé sur Internet. Cette détection acoustique simple peut confondre des pleurs avec une voix, une télévision ou un autre bruit prolongé : ajuster la sensibilité selon la chambre.

Un déclenchement automatique lance le bruit blanc et affiche la notification locale sur le téléphone chambre. Si un téléphone est en mode **Remote** avec l'application ouverte et connectée, il reçoit aussi une alerte MQTT (notification « Pleurs détectés » avec vibration, après autorisation des notifications). Aucune alerte n'est poussée si la page Remote est fermée, suspendue par le système ou hors ligne.

### Télécommande : téléphone A dans la chambre, B dans le salon

1. Sur **A**, conserver le mode **Local** : l'application prépare silencieusement l'audio et retrouve l'autorisation du microphone à l'ouverture et au retour au premier plan. Aucun son ni surveillance n'est lancé par cette préparation.
2. À la première utilisation, ou si le navigateur bloque la préparation automatique, appuyer sur **Préparer ce téléphone pour la télécommande** et autoriser le microphone. Il n'est plus nécessaire de lancer puis arrêter la lecture et la surveillance. Si l'autorisation micro est déjà accordée mais que l'audio reste bloqué, un toucher sur A suffit généralement. Le navigateur peut imposer ce toucher après une réouverture ; la télécommande ne peut pas contourner cette règle.
3. Laisser **A branché, écran allumé, application visible**. Après la préparation audio, l'application demande de maintenir l'écran allumé même quand le son est arrêté. Le navigateur ou le système peut refuser cette demande : vérifier l'écran. Pour débloquer l'audio, la préparation peut ouvrir brièvement le microphone déjà autorisé ; le flux est immédiatement fermé, sans analyse ni enregistrement.
   Après 30 secondes sans interaction sur A, le mode nuit masque automatiquement l'interface en noir, sans verrouiller le téléphone ni arrêter son fonctionnement. Un toucher réaffiche l'interface. Le noir économise surtout l'énergie sur OLED ; sur LCD, le rétroéclairage reste actif. Les barres système du navigateur peuvent rester visibles : utiliser la PWA installée pour limiter leur présence.
4. Sur **B**, ouvrir la même application et sélectionner **Remote**. Aucune association ni compte supplémentaire n'est nécessaire. Le dernier mode choisi est mémorisé sur chaque téléphone.
5. Attendre la réponse de A, puis utiliser les contrôles habituels : lecture/arrêt, durée (y compris ∞), volume, sensibilité et surveillance. La surveillance peut être lancée immédiatement ou programmée de 5 à 30 minutes ; A doit alors avoir déjà autorisé le microphone, car B ne peut pas déclencher cette autorisation. Les réglages de volume et de sensibilité sont envoyés au relâchement du curseur, puis appliqués et confirmés par A. La jauge micro reste uniquement sur A : en Remote, seul le seuil calculé (dBFS) est affiché, car le niveau sonore n'est mesuré que dans la chambre. En Remote, aucun son n'est joué et aucun accès au microphone n'est demandé sur B.

Le téléphone B peut être verrouillé, utilisé pour autre chose ou fermer la page : A reste autonome, mais B ne reçoit son alerte de pleurs que si son application reste ouverte et connectée. À la réouverture de B, la connexion est rétablie et l'état est actualisé si nécessaire.

L'état affiché vient des confirmations de A, pas du simple envoi d'une commande. Une commande en cours bloque temporairement les autres contrôles. **Actualiser l'état** permet de vérifier que A répond. Les changements sur A sont transmis spontanément. B ne redemande l'état qu'à l'ouverture, au retour au premier plan, au premier tap, à la reconnexion ou après un échec, et seulement si le dernier état connu date de plus de dix secondes : pas de sondage permanent. L'âge de la dernière réponse est affiché et l'état est considéré ancien après trois minutes. Le compte à rebours est calculé sur B à partir de l'heure de fin reçue, sans publication à chaque seconde.

Sur les deux téléphones, la connexion MQTT est rouverte au retour au premier plan, à la restauration de la page ou au retour du réseau, après un regroupement de 1,5 seconde. Un lien encore sain n'est pas rouvert. Une absence de réponse aux pings du courtier pendant plus de 90 secondes déclenche sa réouverture. Après une erreur réseau, les tentatives sont espacées progressivement jusqu'à 30 secondes. Les sondes d'état sans réponse sont espacées de 5 à 30 secondes, sans arrêt définitif ; **Actualiser l'état** ou un nouveau tap relance immédiatement une demande. Si une commande reste sans confirmation, la télécommande tente une reconnexion et une seule nouvelle demande d'état après 30 secondes, uniquement lorsqu'elle est visible : **la commande elle-même n'est jamais renvoyée automatiquement**.

Les échanges utilisent les topics MQTT fixes **`margododo/commands`**, **`margododo/state`** et **`margododo/alerts`** sur le courtier public `wss://broker.hivemq.com:8884/mqtt`. Les deux téléphones doivent utiliser le même courtier (constante `MQTT_URL` dans `remote.js`). Ces topics sont **publics, sans authentification** : toute personne connaissant ces topics peut lire les états ou envoyer des commandes. Prévu pour **un seul téléphone Local et une télécommande Remote** ; plusieurs téléphones Local recevraient les demandes d'état et renderaient la sélection ambiguë.

Les messages sont publiés en MQTT 3.1.1, QoS 0, sans *retain* ni historique. Les doublons et messages de plus de quinze secondes sont ignorés. Les commandes ciblent la session de A découverte par la télécommande ; A signale son redémarrage à la reconnexion, ce qui permet à B d'adopter la nouvelle session sans intervention. Maintenir les horloges des deux téléphones à l'heure automatique. Un délai de dix secondes sans confirmation affiche une erreur ; l'exécution d'une commande déjà en cours n'est pas annulée et la commande n'est pas renvoyée automatiquement.

A publie un unique état de maintien toutes les minutes lorsqu'il n'a rien envoyé entre-temps ; c'est ce message qui entretient l'indicateur de fraîcheur. Les curseurs de volume et de sensibilité ne publient qu'au relâchement (une commande et sa confirmation), jamais pendant le glissement.

Le contrôle distant nécessite Internet sur les deux appareils et dépend de la disponibilité du courtier public `broker.hivemq.com` (aucun compte ni quota). Une erreur réseau n'arrête pas le fonctionnement local. Les permissions du navigateur ne peuvent pas être accordées depuis B : si A demande une interaction ou une autorisation, intervenir sur A. Après un rechargement, la préparation est retentée automatiquement avec les permissions déjà accordées. Sans prise en charge de l'API Permissions pour le micro, utiliser le bouton de préparation. Passer A en Remote arrête sa lecture et sa surveillance locales et ferme son microphone.

### Utilisation avec une enceinte Bluetooth

Le montage (téléphone → enceinte BT dans la chambre) fonctionne sans configuration particulière. Points de vigilance :

- **Volume** : sur Android, le volume média du téléphone pilote aussi le volume de l'enceinte BT (*absolute volume*). Régler le volume une fois, puis n'utiliser que le curseur de l'app pour éviter de modifier le niveau dans la chambre par accident.
- **Appels et notifications** : un appel entrant ou une notification peut interrompre le son. L'app ne gère pas encore l'événement d'interruption audio (`interrupted`), le son peut donc s'arrêter sans reprise automatique.
- **Sonneries et notifications passent par l'enceinte** : activer le mode **Ne pas déranger** sur le téléphone pendant la lecture.
- **Déconnexion Bluetooth** : si le lien saute (batterie, portée), le son peut basculer sur le haut-parleur du téléphone ou se couper — pas de danger pour bébé (le téléphone n'est pas dans la chambre), mais à surveiller.
- **Batterie** : le wake lock maintient l'écran allumé et le Bluetooth consomme ; brancher le téléphone la nuit si possible. Éteindre l'écran manuellement coupe le wake lock mais l'audio continue en arrière-plan sur Android (la mise à jour de la notification peut alors ralentir).
- **Sécurité auditive** : garder un volume doux et placer l'enceinte assez loin du berceau ; éviter les niveaux élevés prolongés.

## Structure

| Fichier | Rôle |
|---|---|
| `index.html` | Application complète : UI, génération du son, timer, Media Session, notifications, réglages |
| `remote.js` | Télécommande : commandes, confirmations, fraîcheur des états et reconnexion |
| `mqtt.js` | Client MQTT 3.1.1 minimal au-dessus de WebSocket (sans dépendance) |
| `sw.js` | Service worker : clics de notification, cache hors ligne (*network-first* navigations) |
| `manifest.webmanifest` | Manifeste PWA |
| `icon.svg`, `icon-192.png`, `icon-512.png` | Icônes |
| `tools/make-icons.py` | Régénération des icônes PNG (Python stdlib) |

## Test local

```sh
python3 -m http.server 8000
# puis ouvrir http://localhost:8000
```

`localhost` est un contexte sécurisé : service worker et notifications fonctionnent en local.

Tests du transport distant et de la préparation silencieuse (Node.js 22+, sans dépendances ni connexions réelles au courtier) :

```sh
node --test tests/*.test.cjs
```

## Limites connues

- Si l'app est **balaуée** des apps récentes, le navigateur stoppe l'audio (limite du web) et la notification reste affichée avec un temps figé ; son tap rouvre l'app.
- La surveillance automatique exige que l'application reste visible avec l'écran allumé. Android peut suspendre l'accès au microphone si l'application passe en arrière-plan ou si l'écran est verrouillé.
- La surveillance doit être réactivée après un rechargement, localement ou depuis la télécommande. L'autorisation du microphone est réutilisée si le navigateur l'a conservée ; sinon, elle doit être accordée à nouveau sur le téléphone Local.
- En mode Remote, les alertes de pleurs ne fonctionnent que si la page reste ouverte et connectée (veille ou verrouillage peuvent suspendre le WebSocket). Une vraie notification push écran éteint exigerait un serveur de push (Web Push/FCM), pas MQTT seul.
- Le contrôle distant dépend d'un courtier MQTT public : s'il est indisponible, la télécommande et les alertes ne répondent plus (le mode Local reste autonome). Les topics sont publics et sans authentification.
- Le volume réglé dans l'app est le **volume de départ** de la courbe ; le volume physique du téléphone reste le volume maître global.
- Les notifications web et le badge d'icône requièrent une PWA installée (Android récent / iOS 16.4+).

## Fonctionnement technique

- Le son est un buffer de bruit blanc en boucle, filtré (highpass ~80 Hz, lowpass ~3,2 kHz, renforcement ~1,1 kHz) avec un bourdonnement à 100/200 Hz très discret.
- L'enveloppe de volume est programmée sur l'horloge audio (`setValueCurveAtTime`) : fondu d'entrée ~1,2 s puis décroissance quadratique jusqu'à 0 exactement à la fin — aucun clic, fiable même si l'onglet est mis en veille.
- Le compte à rebours est ancré sur `Date.now()`, ce qui le rend tolérant au throttling des onglets en arrière-plan.
- La détection mesure le niveau RMS toutes les 100 ms et le compare uniquement au seuil réglé, puis applique un filtre fréquentiel approximatif entre 250 Hz et 4 kHz. Une fenêtre glissante cumule les passages concordants : déclenchement à 1,2 seconde sur 3 secondes. Les interruptions d'analyse ne comptent pas comme du son et une longue interruption remet la fenêtre à zéro. Aucun modèle d'IA ni calibration du bruit ambiant n'est utilisé.
- Un déclenchement automatique publie une alerte `margododo/alerts` vers le téléphone en mode Remote ; les démarrages manuels n'envoient aucune alerte.
- Le service worker sert les navigations en *network-first* (avec repli cache hors ligne) et les assets en cache-first ; une nouvelle version déployée est détectée automatiquement et proposée via un bandeau de rechargement.
