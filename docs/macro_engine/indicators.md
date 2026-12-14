---
titre: Inventaire des indicateurs suivis par Amundi, pour un agent produisant ses propres vues Fixed Income
destinataire: agent d'analyse Fixed Income (projet DDEFi Centrale Méditerranée x Amundi Technologies)
version: v1, 2026-12-14
sources:
  - "AMJ26 = Amundi Investment Institute, Power of endurance, 2026 Mid-Year Outlook, juin 2026 (Doc ID 5662317), données au 17-25 juin 2026"
  - "AMN25 = Amundi Investment Institute, 2026 Outlook: Keep it turning, extrait de 7 pages, novembre 2025 (Doc ID 5000444)"
documents_associes:
  - Amundi_Mid-Year_Outlook_2026_Power_of_Endurance.md
  - Amundi_2026_Outlook_Keep_it_turning_extrait_nov2025.md
  - Rapport_incoherences_conversion.md
avertissement: "Les vues d'Amundi décrites ici sont datées et ne doivent pas être recopiées. Elles servent à savoir QUOI regarder et POURQUOI, et de point de comparaison. Les valeurs datent de juin 2026 au plus tard : l'agent doit les remplacer par des données à jour."
---

# Inventaire des indicateurs Fixed Income

## 0. Mode d'emploi pour l'agent

1. **Objet.** Ce fichier liste les indicateurs qu'Amundi regarde dans ses deux dernières publications, la raison économique de chacun et la façon de le traiter. L'agent s'en sert comme d'une **liste de contrôle** pour construire sa propre vue. Il ne reprend pas la conclusion d'Amundi.
2. **Datation.** Toute valeur ci-dessous porte la date de son document (AMJ26 ou AMN25). L'agent doit toujours la remplacer par la dernière donnée publiée, et indiquer la date d'observation et la date de publication.
3. **Traitement.** La colonne « Traitement » applique la règle de l'index de sources du projet :
   - **Surprise** : écart à l'attendu, pour les publications programmées qui ont un consensus (Bloomberg, fourni par Amundi).
   - **Niveau** : pour situer le régime.
   - **Variation et z-score** : pour les données de marché.
   - **Contexte** : pour les séries lentes.
4. **Gratuité.** Chaque source suggérée est marquée **[G]** (gratuite) ou **[P]** (payante, Bloomberg fourni par Amundi). Les codes FRED sont donnés quand ils existent.
5. **Pièges connus.** Lire le rapport d'incohérences avant de citer AMJ26, en particulier :
   - **J1** : la synthèse des révisions de croissance est fausse ;
   - **J2** : deux niveaux de pétrole coexistent ;
   - **J5** : deux diagnostics opposés sur l'emploi US ;
   - **J6** : la préférence de maturité en Europe est ambiguë.
6. **Priorité.** **P1** = indispensable au diagnostic, **P2** = complément, **P3** = contexte.

## 1. Cadres d'analyse utilisés par Amundi

Ces cadres structurent toutes leurs vues. L'agent doit savoir situer l'économie dans chacun.

### 1.1 Scénarios macro (AMJ26 p. 11)

| Scénario | Probabilité | Conditions | Implications FI selon Amundi |
|---|---|---|---|
| Central | 60 % | Désescalade fragile au Moyen-Orient, IA qui s'élargit, pétrole plus haut mais sans pic, pas de récession, banques centrales prudentes (hausses possibles, pas de cycle complet) | Rester exposé au risque avec des protections |
| Défavorable | 25 % | Nouvelle escalade, accord non appliqué ou atterrissage brutal de l'IA ; pétrole très au-dessus des hypothèses, anticipations d'inflation moins ancrées, banques centrales qui montent | Crédit de mauvaise qualité sous pression ; primes élevées sur les souverains sans discipline budgétaire ; préférer le cash, les taux courts US, CHF et USD |
| Favorable | 15 % | Accord crédible, réouverture nette du détroit d'Ormuz, désinflation | Obligations soutenues ; cycle de baisse des taux plus net |

**Consigne pour l'agent** : attribuer ses propres probabilités à partir des indicateurs de la section 2 (pétrole, trafic d'Ormuz, anticipations d'inflation, résultats et capex IA), puis comparer avec 60/25/15.

### 1.2 Inflation Phazer : régimes d'inflation (AMJ26 p. 23)

- **Entrées** : CPI US, PPI US, PCE US et coûts salariaux unitaires US, en glissement annuel.
- **Régimes** : déflationniste (CPI < 2), normal (2-3), inflationniste (3-6), hyperinflationniste (> 6).
- **Lecture d'Amundi en juin 2026** : régime inflationniste au T2 2026, retour au normal attendu vers 2027.
- **Correction à appliquer** : utiliser des intervalles semi-ouverts [2 ; 3[ et [3 ; 6[, et traiter la zone 1-2 % du PPI et des ULC, laissée vide par Amundi (rapport, J4).

**Pourquoi c'est central pour le FI** : selon Amundi (p. 24), quand le CPI US dépasse 3 %, la corrélation actions-obligations devient positive et la duration ne protège plus un portefeuille. Le régime d'inflation décide donc du rôle de la duration : couverture ou source de risque.

### 1.3 Advanced Investment Phazer : phases de marché (AMN25 p. 16)

- **Phases** : contraction, correction, fin de cycle, reprise, reflation des actifs.
- **Lecture de novembre 2025** : environ 30 % de probabilité de phases défavorables, scénario central de fin de cycle avec des traits de reprise.
- **Attention** : ces probabilités ne sont pas comparables à celles des scénarios macro (§ 1.1).

### 1.4 Régime de corrélation actions-obligations (AMJ26 p. 24)

- **Indicateur** : corrélation glissante sur 12 mois entre le S&P 500 et le Bloomberg US Treasury Index, lue selon que le CPI US est au-dessus ou au-dessous de 3 %.
- **Règle d'Amundi** : corrélation positive, donc duration moins efficace comme couverture, donc préférence pour le portage (à préciser : portage IG, rapport J7).

## 2. Inventaire des indicateurs

Légende des références : AMJ26 p. X = document de juin 2026, page X ; AMN25 = extrait de novembre 2025.

### 2.1 Inflation et anticipations d'inflation

| # | Indicateur | Lecture d'Amundi (date) | Pourquoi pour le FI | Traitement | Réf. | Source suggérée | Prio |
|---|---|---|---|---|---|---|---|
| I1 | CPI US total, en glissement annuel | 2,7 (2025), 3,4 (2026 p), 2,2 (2027 p) ; « clearly above 3% » au S2 2026 (AMJ26) | Fonction de réaction de la Fed ; seuil de 3 % du régime de corrélation ; entrée de l'Inflation Phazer | Niveau et surprise | AMJ26 p. 8-9, 23-24 | BLS / FRED CPIAUCSL [G] ; consensus [P] | P1 |
| I2 | PCE US sous-jacent | ≈ 3,2 début 2026, en baisse vers 2,4 (prévision de nov. 2025) | Mesure ciblée par la Fed ; écart avec le CPI à documenter | Niveau et surprise | AMN25 p. 7 ; AMJ26 p. 23 | BEA / FRED PCEPILFE [G] | P1 |
| I3 | PPI US | Entrée du Phazer | Inflation en amont, transmission des coûts | Variation et surprise | AMJ26 p. 23 | BLS / FRED PPIFIS [G] | P2 |
| I4 | Coûts salariaux unitaires US | Entrée du Phazer | Inflation d'origine salariale, persistance | Niveau | AMJ26 p. 23 | BLS / FRED ULCNFB [G] | P2 |
| I5 | HICP zone euro, total et sous-jacent | 3,0 en 2026 (p) ; le total baisse début 2027, le sous-jacent avec retard | Fonction de réaction de la BCE ; hausse de précaution attendue | Niveau et surprise (flash) | AMJ26 p. 8-9 | Eurostat, ECB Data Portal [G] | P1 |
| I6 | CPI UK | 3,1 en 2026 (p) | Fonction de réaction de la BoE (hausse attendue) | Niveau et surprise | AMJ26 p. 8 | ONS [G] | P2 |
| I7 | Inflation Japon | 1,8 en 2026 (p) ; « easing sharply thanks to policy measures » | Crédibilité de la BoJ, risque sur les JGB | Niveau | AMJ26 p. 8-9 | Statistics Bureau Japan [G] | P2 |
| I8 | CPI et PPI Chine | PPI sorti de la déflation sous l'effet du choc pétrolier ; CPI en rebond ponctuel | La Chine exporte de l'inflation (prix à l'export) vers le reste du monde | Variation | AMJ26 p. 10 | NBS Chine [G] | P3 |
| I9 | Anticipations d'inflation (marché et ménages) | Risque de « de-anchoring » au cœur du scénario défavorable | Déclencheur de hausses de taux et de remontée de la prime de terme | Niveau et variation | AMJ26 p. 7, 11, 15 | FRED T10YIE, T5YIFR [G] ; UMich [G] ; swaps d'inflation EUR [P] | P1 |
| I10 | Point mort d'inflation US (breakevens) | « We favour US breakevens » (nov. 2025) ; « favour inflation-linked bonds » (juin 2026) | Vue directe sur l'inflation ; préférence d'Amundi constante entre les deux documents | Niveau et variation | AMN25 p. 7 ; AMJ26 p. 4, 15 | FRED T10YIE, T5YIE [G] ; points morts EUR [P] | P1 |
| I11 | Confiance des consommateurs (Michigan) | Au plus bas de la série depuis 2015 alors que le CPI remonte : « inflation is a confidence shock » | Réduit la marge de la Fed pour ignorer un choc d'offre | Niveau | AMJ26 p. 14 | FRED UMCSENT [G] | P2 |

### 2.2 Croissance et activité

| # | Indicateur | Lecture d'Amundi (date) | Pourquoi pour le FI | Traitement | Réf. | Source suggérée | Prio |
|---|---|---|---|---|---|---|---|
| G1 | PIB réel par zone (US, ZE, UK, Japon, Chine, Inde, Brésil, Mexique) | 2026 : US 2,1 ; ZE 0,5 ; UK 1,0 ; Japon 0,8 ; Chine 4,5 ; Inde 6,6 ; Brésil 1,9 ; Mexique 0,8 | Régime de croissance ; écart de croissance US/ZE (moteur du dollar et des écarts de taux) | Niveau et surprise | AMJ26 p. 6, 8, 10 | BEA, Eurostat, ONS [G] ; consensus [P] | P1 |
| G2 | Contributions au PIB US : consommation contre capex tech et IA | Le capex IA compense le ralentissement de la consommation | Dépendance de la croissance à un seul cycle : risque de rupture | Niveau | AMJ26 p. 15 | BEA NIPA [G] | P2 |
| G3 | Revenu réel disponible et épargne des ménages US | « savings erosion and real income squeeze » | Demande des ménages et désinflation par la demande | Variation | AMJ26 p. 6, 9 | BEA / FRED [G] | P2 |
| G4 | Stagnation des grandes économies de la ZE | Stagnation possible sur 2 trimestres ; pas de reprise nette avant 2027 | Soutient la duration courte en ZE et le retour de la BCE à 2,25 % | Niveau et surprise | AMJ26 p. 6, 9 | Eurostat [G] | P1 |
| G5 | Impulsion budgétaire allemande | +0,8 pt de croissance en 2026 | Offre de Bund, pente de la courbe euro, croissance | Contexte | AMJ26 p. 20 | Finanzagentur, budget fédéral [G] | P2 |
| G6 | PIB nominal du Japon | 0,4 % (moyenne 2000-19) contre 4,5 % (2025) et 4,0 % (T1 2026) | Sortie de la déflation, pression haussière sur les JGB | Niveau | AMJ26 p. 9 | Cabinet Office [G] | P2 |
| G7 | Impulsion du crédit en Chine | « set to improve » | Demande mondiale et matières premières | Variation | AMJ26 p. 27 | PBoC [G] ; Bloomberg [P] | P3 |
| G8 | Probabilité de récession par région | Pas de récession en central ; récession possible en Europe et en Asie du Sud-Est en défavorable | Duration contre crédit | Niveau | AMJ26 p. 8, 11 | Calcul interne | P2 |

### 2.3 Marché du travail

| # | Indicateur | Lecture d'Amundi (date) | Pourquoi pour le FI | Traitement | Réf. | Source suggérée | Prio |
|---|---|---|---|---|---|---|---|
| L1 | Créations d'emplois US (NFP) et révisions | Deux lectures opposées : « moderating payroll growth » (p. 9) et « robust US labour data » (p. 29). À trancher sur les données | Choc de taux du mois ; mandat d'emploi de la Fed | Surprise (avec révisions) | AMJ26 p. 9, 29 | BLS / FRED PAYEMS [G] ; consensus [P] | P1 |
| L2 | Seuil d'emplois neutre (« payroll breakeven ») | Abaissé par le vieillissement, la baisse de la participation et la politique migratoire | Un NFP faible n'est plus forcément mauvais : le seuil de surprise change | Niveau (estimation interne) | AMJ26 p. 14 | Calcul interne à partir de l'emploi et de la démographie [G] | P1 |
| L3 | Taux de participation et immigration | « lower labour force participation, tighter immigration » | Offre de travail, inflation salariale | Niveau | AMJ26 p. 14 | BLS / FRED CIVPART [G] | P2 |
| L4 | Tensions sur le marché du travail par rapport à 2022 | « labour markets are less tight » qu'en 2022 | Moindre risque d'effets de second tour | Niveau | AMJ26 p. 7 | JOLTS, chômage [G] | P2 |

### 2.4 Politique monétaire et banques centrales

| # | Indicateur | Lecture d'Amundi (date) | Pourquoi pour le FI | Traitement | Réf. | Source suggérée | Prio |
|---|---|---|---|---|---|---|---|
| M1 | Taux directeur Fed : sentier anticipé | Pause à 3,75 % jusqu'au T2 2027, puis deux baisses en 2027 ; pas de hausse en 2026 | Partie courte US, dollar, valorisations | Niveau, et écart au sentier implicite des OIS | AMJ26 p. 7, 14, 29 | Fed [G] ; OIS SOFR [P] | P1 |
| M2 | Taux BCE : sentier anticipé | 2,25 %, puis une dernière hausse de précaution (septembre ou S2 2026) à 2,50 %, puis 2,25 % au T3 2027 | Partie courte euro : « short rates have gone too far », d'où la valeur du 2-3 ans | Niveau, et écart à l'OIS €STR | AMJ26 p. 7, 9, 15, 29 | ECB Data Portal [G] ; OIS €STR [P] | P1 |
| M3 | Taux BoE : sentier anticipé | Encore une hausse (≈ 4,0 %) | Gilts : Amundi reste à +2 malgré la hausse, au nom de la valorisation | Niveau | AMJ26 p. 7, 29 | BoE [G] ; OIS SONIA [P] | P2 |
| M4 | Taux BoJ : sentier anticipé | Hausse en octobre pour contenir la faiblesse du yen ; politique toujours accommodante | Duration japonaise passée de −1 à 0 ; une BoJ plus restrictive pourrait faire baisser les taux longs | Niveau | AMJ26 p. 9, 29 | BoJ [G] | P2 |
| M5 | Banques centrales émergentes (RBI, Banxico, BCB, PBoC) | RBI en pause à 5,25 % ; Banxico a fini de baisser (6,50 %) ; Brésil en pause probable ; PBoC en pause | Dette émergente en devises locales (+2 → +3) | Niveau | AMJ26 p. 7, 10 | Sites des banques centrales [G] | P2 |
| M6 | Indépendance de la Fed et gouvernance | Nouveau président (Warsh) ; révision possible de l'accord Fed-Trésor de 1951 ; risque de dominance budgétaire | Prime de terme, statut de valeur refuge des Treasuries, dollar | Indice textuel | AMJ26 p. 14-15 ; AMN25 p. 7 | Communications Fed, discours [G] | P1 |
| M7 | Communication de la Fed | « shorter statements, increasing reluctance to provide clear forward guidance » | Volatilité des taux, plus grande valeur des surprises | Indice textuel (nouveauté, tonalité) | AMJ26 p. 14 | Communiqués FOMC [G] | P1 |
| M8 | Bilan de la Fed et réserves bancaires | Bilan de 6 700 Md$ ; réduction via la baisse des réserves ; cadre « ample reserves » ; portefeuille de duration plus courte | Offre nette de duration au marché, liquidité | Niveau et variation | AMJ26 p. 15 | FRED WALCL, WRESBAL [G] | P2 |
| M9 | Pente de la fonction de réaction face au choc d'offre | Pas de hausse de la Fed si l'inflation reste un choc d'offre ; hausses en cas d'effets de second tour | Ce qui fait basculer vers le scénario défavorable | Contexte | AMJ26 p. 7, 14 | Calcul interne | P1 |

### 2.5 Courbes, prime de terme et taux réels

| # | Indicateur | Lecture d'Amundi (date) | Pourquoi pour le FI | Traitement | Réf. | Source suggérée | Prio |
|---|---|---|---|---|---|---|---|
| C1 | Pente 2-10 ans US | Aplatie depuis le conflit avec l'Iran ; pentification attendue (« continue to believe in curve steepening ») | Positionnement sur la pente ; Amundi voit de la valeur sur le milieu de courbe | Niveau et variation | AMJ26 p. 4, 15, 29 ; AMN25 p. 7 | FRED T10Y2Y [G] | P1 |
| C2 | Prime de terme US | Pourrait monter si le cadre monétaire et budgétaire est remis en cause | Explique un 10 ans qui monte sans hausse anticipée des taux directeurs | Niveau et variation | AMJ26 p. 15, 23 | NY Fed ACM [G] | P1 |
| C3 | Pression sur la partie longue des courbes (pays développés) | Pentification attendue, sous l'effet de la dette et de l'offre | Duration longue contre courte | Variation | AMJ26 p. 4 | Courbes Trésor US, BCE, BoE [G] | P1 |
| C4 | Taux réels longs | Pourraient se stabiliser plus haut que sur les 20 dernières années (AMN25) ; « we favour long-term real rates » (AMJ26) | Valorisation de la duration ; arbitrage réel contre nominal | Niveau | AMN25 p. 7 ; AMJ26 p. 4 | FRED DFII10 [G] ; réels EUR [P] | P1 |
| C5 | Valorisation des obligations US par rapport à leur juste valeur | « close to fair value levels » | Justifie la neutralité sur la duration US | Niveau (modèle interne) | AMJ26 p. 15 | Modèle interne | P2 |
| C6 | Écart Gilts-Treasuries | Les Gilts ont suivi la hausse des taux US malgré une croissance plus faible : valorisation attractive | Valeur relative entre pays | Niveau | AMJ26 p. 15, 29 | BoE, Trésor US [G] | P2 |
| C7 | Rendement des JGB par rapport au coût de financement | « very appealing relative to funding costs » | Point d'entrée sur la duration japonaise | Niveau | AMJ26 p. 29 | MoF Japon [G] | P2 |
| C8 | Volatilité des taux | « rate volatility should stay elevated » | Taille des positions, valeur des options | Niveau | AMJ26 p. 23 | MOVE [P] ; volatilité réalisée [G] | P2 |
| C9 | Corrélation actions-obligations sur 12 mois | Positive en régime de CPI ≥ 3 % | Rôle de couverture de la duration (§ 1.4) | Niveau | AMJ26 p. 24 | Calcul interne (S&P 500, indice Treasury) [P] | P1 |

### 2.6 Dette publique et offre souveraine

| # | Indicateur | Lecture d'Amundi (date) | Pourquoi pour le FI | Traitement | Réf. | Source suggérée | Prio |
|---|---|---|---|---|---|---|---|
| F1 | Déficits et dette des pays développés | Dette élevée ; marges budgétaires limitées ; coût de la dette en hausse | Prime de risque budgétaire, pentification | Niveau | AMJ26 p. 4, 7 ; AMN25 p. 7 | CBO, Commission européenne, FMI [G] | P1 |
| F2 | Demande étrangère de dette US | « foreign appetite for US debt is weakening » | Prime de terme, dollar | Variation | AMJ26 p. 15 | TIC du Trésor US [G] | P1 |
| F3 | Politique d'émission du Trésor US et coordination avec la Fed | « wary of fighting the US Treasury » ; le Trésor cherche à éviter une hausse trop rapide des taux | Plafond implicite sur les taux longs US, choix des maturités émises | Indice textuel et niveau | AMN25 p. 7 ; AMJ26 p. 14 | Quarterly refunding [G] | P1 |
| F4 | Offre souveraine nette et besoins de financement | « debt supply » cité parmi les moteurs de valeur relative | Duration à absorber par le marché | Niveau | AMJ26 p. 4 | Agences de dette, ECB SEC [G] | P1 |
| F5 | Dépenses de défense en % du PIB (Europe) | 1,9 % (2024) → 2,8 % (2030) en moyenne pondérée | Offre souveraine européenne, financement par la dette | Contexte | AMJ26 p. 21 | OTAN [G] ; Bloomberg Economics [P] | P2 |
| F6 | Règles budgétaires européennes | Flexibilité pour les investissements stratégiques, sans changement du cadre | Écarts des pays périphériques (préférence d'Amundi) | Indice textuel | AMJ26 p. 21-22 | Commission européenne [G] | P2 |
| F7 | Discipline budgétaire par souverain | Dans le scénario défavorable : « high premia on govies with scarce fiscal discipline » | Écarts souverains | Niveau | AMJ26 p. 11 | Notations, soldes budgétaires [G] | P1 |
| F8 | Politique budgétaire japonaise | « expansionary fiscal policy keeps discouraging investors » | Duration japonaise | Indice textuel | AMJ26 p. 9, 29 | MoF Japon [G] | P2 |

### 2.7 Crédit

| # | Indicateur | Lecture d'Amundi (date) | Pourquoi pour le FI | Traitement | Réf. | Source suggérée | Prio |
|---|---|---|---|---|---|---|---|
| K1 | Écarts IG US et euro, et écart euro/US | IG euro « cheap versus US », devrait se resserrer ; écarts « near cyclical lows » | Allocation de crédit ; valeur relative entre zones | Niveau et variation | AMJ26 p. 21, 29 | FRED BAMLC0A0CM [G, licence ICE restreinte] ; indices euro [P] | P1 |
| K2 | Écarts HY US et euro par rapport aux fondamentaux | HY US « still expensive and vulnerable » ; resserrement porté par les actions, pas par les fondamentaux | Risque de rattrapage à l'écartement | Niveau | AMJ26 p. 29 ; AMN25 p. 7 | FRED BAMLH0A0HYM2 [G, licence ICE restreinte] [P] | P1 |
| K3 | Offre primaire de crédit IG | Volume élevé aux États-Unis, qui limite le resserrement ; stock IG européen passé de 16,8 % à 14,8 % du PIB, donc place pour plus d'émissions | Technique de marché, écarts | Niveau | AMJ26 p. 21, 29 | Bloomberg [P] | P2 |
| K4 | Flux de trésorerie et pouvoir de fixation des prix des entreprises | Les flux de l'IG sont protégés du choc ; ceux du HY européen sont exposés (coûts, faible pouvoir de prix) | Résistance du crédit au choc d'inflation | Niveau | AMJ26 p. 29 | Résultats d'entreprises [P] | P2 |
| K5 | Levier lié au capex IA | Capex financé par la dette, garanties à obsolescence rapide, revenus circulaires | Risque systémique dans le crédit tech ; thème du financement de l'IA | Contexte | AMJ26 p. 8, 17-18 | Émissions tech [P] | P2 |
| K6 | Défauts sur la dette privée | « defaults pick up selectively » ; milieu de cycle du crédit | Signal avancé pour le HY | Variation | AMJ26 p. 30 | Agences de notation [P] | P3 |
| K7 | Écarts souverains périphériques (Espagne, Italie) | Attractifs pour le revenu, par rapport aux souverains du cœur | Portage | Niveau | AMJ26 p. 15, 22 | ECB, Bloomberg [G/P] | P1 |
| K8 | Dette émergente en devise forte et en devise locale | HC +2 (portage élevé) ; LC +2 → +3 (taux en hausse, Amérique latine, Pologne, Tchéquie) | Portage et diversification | Niveau | AMJ26 p. 29 | JPM EMBI, GBI-EM [P] | P2 |

### 2.8 Énergie, matières premières et géopolitique

| # | Indicateur | Lecture d'Amundi (date) | Pourquoi pour le FI | Traitement | Réf. | Source suggérée | Prio |
|---|---|---|---|---|---|---|---|
| E1 | Brent | 80 à 90 $ en fin d'année (p. 6) **ou** juste valeur ≈ 75 $ + 10 $ de prime (p. 28) : voir rapport J2 | Inflation totale, banques centrales, scénario | Niveau et variation | AMJ26 p. 6, 28 ; AMN25 p. 16 | FRED DCOILBRENTEU, EIA [G] | P1 |
| E2 | Trafic dans le détroit d'Ormuz | 40 à 50 % du commerce dérouté ; seulement 20 % pour le GNL ; réouverture partielle | Variable déclenchante des trois scénarios | Niveau (événementiel) | AMJ26 p. 6, 8, 11 | Données de suivi maritime [P] ; GDELT [G] | P1 |
| E3 | Prix du gaz européen | Hausse qui érode le pouvoir d'achat européen | Inflation zone euro, croissance | Variation | AMJ26 p. 9 | TTF [P] | P1 |
| E4 | Dépendance énergétique de l'UE | 57 % (2024), contre 50 % en 1990 et 63 % en 2022 | Sensibilité structurelle de la zone euro aux chocs | Contexte | AMJ26 p. 9 | Eurostat [G] | P3 |
| E5 | Or | Cible à 1 an : 5 500 $ ; achats des banques centrales ; dédollarisation | Signal de défiance envers la monnaie et les politiques budgétaires ; couverture alternative à la duration | Niveau et variation | AMJ26 p. 24, 28 ; AMN25 p. 16 | Bloomberg [P] ; LBMA [P] | P2 |
| E6 | Événements géopolitiques (Iran, Israël-Hezbollah, élections de mi-mandat US, élections brésiliennes d'octobre) | Risque « chronic but manageable » ; politique étrangère américaine plus offensive après les élections de mi-mandat | Fuite vers la qualité, primes de risque | Indice textuel | AMJ26 p. 7-8, 27 ; AMN25 p. 6 | Flux RSS, GDELT [G] ; EPU, GPR [G] | P1 |

### 2.9 Change et flux de capitaux (en tant que facteurs FI)

| # | Indicateur | Lecture d'Amundi (date) | Pourquoi pour le FI | Traitement | Réf. | Source suggérée | Prio |
|---|---|---|---|---|---|---|---|
| X1 | Dollar contre G10 | Baisse « retardée, pas abandonnée » (0 → −1) ; risque de rebond si la Fed ouvre la porte aux hausses | Coût de couverture, flux vers les obligations non américaines | Variation et z-score | AMJ26 p. 15, 29 | FRED DTWEXBGS [G] | P1 |
| X2 | Dédollarisation et rotation des capitaux | Capitaux qui quittent les actifs en dollars au profit de l'Europe et des émergents | Demande de Bund, d'OAT et d'obligations émergentes | Variation | AMJ26 p. 15, 24 | TIC, COFER du FMI [G] | P2 |
| X3 | GBP/USD | Cible de 1,40 en fin d'année | Rendement des Gilts pour un investisseur en dollars | Niveau | AMJ26 p. 15 | FRED DEXUSUK [G] | P3 |
| X4 | Yen | Faiblesse qui pousse la BoJ à monter | Duration japonaise | Variation | AMJ26 p. 9 | Bloomberg [P] ; BCE [G] | P2 |
| X5 | Taux réels émergents | « still attractive real yields » | Dette émergente en devise locale, change émergent | Niveau | AMJ26 p. 29 | Calcul interne [G/P] | P2 |

### 2.10 Risque de marché et valorisations (contexte du FI)

| # | Indicateur | Lecture d'Amundi (date) | Pourquoi pour le FI | Traitement | Réf. | Source suggérée | Prio |
|---|---|---|---|---|---|---|---|
| R1 | PER à 12 mois par rapport à la moyenne sur 20 ans | Proche des plus hauts (Magnificent 7 ≈ 30x) | Risque de correction des actions, donc fuite vers la qualité | Niveau | AMN25 p. 6 | Bloomberg [P] | P3 |
| R2 | Concentration des marchés et du cycle IA | « serious systemic risk » | Scénario défavorable (atterrissage brutal de l'IA) | Contexte | AMJ26 p. 8, 17 | Calcul interne [P] | P2 |
| R3 | Volatilité et liquidité de marché | Un pic de volatilité peut assécher la liquidité | Écarts de crédit, prime de liquidité | Niveau | AMN25 p. 6 ; AMJ26 p. 4 | VIX, CISS, OFR FSI [G] | P2 |
| R4 | Conditions financières | « easy financial conditions » (nov. 2025) ; plus tendues dans le scénario défavorable | Transmission de la politique monétaire | Niveau | AMN25 p. 6 ; AMJ26 p. 8 | NFCI de la Fed de Chicago [G] | P2 |

## 3. Chaînes causales utilisées par Amundi

Ce sont des gabarits de raisonnement. L'agent doit vérifier chaque maillon sur les données avant d'en tirer une vue.

1. **Choc énergétique**
   - Hausse du pétrole et du gaz, donc de l'inflation totale.
   - Les banques centrales montrent leur vigilance : hausse de précaution de la BCE et de la BoE, pause de la Fed.
   - La partie courte monte, la pente 2-10 ans s'aplatit (observé depuis le conflit).
   - Quand le choc reflue, la désinflation permet aux banques centrales de baisser, et la pente se redresse.
   - *Sources : AMJ26 p. 6-7, 15, 29.*
2. **Choc d'offre et anticipations**
   - Si les anticipations restent ancrées : pas de hausse de la Fed.
   - Si elles se désancrent : hausses supplémentaires, bascule vers le scénario défavorable, primes plus élevées sur les souverains peu disciplinés.
   - *Sources : AMJ26 p. 7, 11.*
3. **Dominance budgétaire**
   - Coordination Fed-Trésor ou doute sur l'indépendance de la Fed.
   - La prime de terme monte, les taux longs aussi, la courbe se pentifie.
   - Le statut de valeur refuge des Treasuries s'érode, le dollar baisse.
   - Les capitaux se dirigent vers l'Europe et les émergents.
   - *Sources : AMJ26 p. 14-15 ; AMN25 p. 7.*
4. **Plafond implicite du Trésor**
   - L'administration américaine cherche à éviter une hausse trop rapide des taux.
   - Ne pas se positionner contre le Trésor (en vendant la duration longue) de façon trop agressive.
   - *Source : AMN25 p. 7.*
5. **Inflation au-dessus de 3 %**
   - La corrélation actions-obligations devient positive.
   - La duration couvre moins bien un portefeuille.
   - Préférer le portage IG, les obligations indexées sur l'inflation et l'or.
   - *Source : AMJ26 p. 23-24.*
6. **Marché du travail sous contrainte d'offre**
   - Le seuil d'emplois neutre baisse : un NFP faible n'est plus un signal d'assouplissement automatique.
   - La lecture de la surprise doit être ajustée au nouveau seuil.
   - *Source : AMJ26 p. 14.*
7. **Capex européen**
   - Plus d'investissement, donc plus de croissance potentielle et des taux réels plus élevés.
   - Plus d'émissions d'entreprises, d'agences et de dette de projet.
   - Préférence pour les souverains périphériques et l'IG, par rapport aux souverains du cœur.
   - *Source : AMJ26 p. 21-22.*
8. **Fragilité du crédit HY**
   - Les écarts HY se sont resserrés avec les actions, sans amélioration des fondamentaux.
   - Les coûts montent et le pouvoir de prix est faible.
   - Rester sous-pondéré sur le HY US.
   - *Source : AMJ26 p. 29.*

## 4. Vues Fixed Income d'Amundi à titre de comparaison (au 17 juin 2026)

Échelle −4 à +4. **À utiliser uniquement pour comparer la vue de l'agent, jamais comme résultat.**

| Segment | Actuelle | S2 2026 | Évolution depuis nov. 2025 |
|---|---|---|---|
| US Duration | 0 | 0 | Souverains neutres en nov. 2025 |
| EU Duration | +1 | +1 | Plus favorable (partie courte) |
| UK Duration | +2 | +2 | n.d. en nov. 2025 |
| Japan Duration | −1 | 0 | n.d. |
| US IG | +1 | +1 | Préférence IG constante |
| US HY | −2 | −2 | « vulnerable » dans les deux documents |
| EU IG | +2 | +2 | Préférence IG constante |
| EU HY | 0 | 0 | « vulnerable » en nov. 2025 |
| EM HC (souverain et entreprises) | +2 | +2 | n.d. |
| EM LC | +2 | +3 | n.d. |
| USD vs G10 | 0 | −1 | Baisse du dollar attendue dans les deux documents |

**Positions qualitatives** :
- neutralité sur la duration US, avec de la valeur sur le milieu de courbe et un pari sur la pentification ;
- préférence pour les obligations indexées sur l'inflation et les points morts US ;
- 2-3 ans en zone euro ;
- souverains périphériques ;
- portage plutôt que duration.

## 5. Déclencheurs de révision cités par Amundi

L'agent doit surveiller ces événements en priorité. Chacun est présenté par Amundi comme capable de changer sa vue.

| Déclencheur | Effet annoncé | Réf. |
|---|---|---|
| La Fed ouvre la porte à des hausses (économie en surchauffe, effets de second tour) | Le dollar touche un point bas puis rebondit fortement ; risque sur la duration US | AMJ26 p. 14-15, 29 |
| Nouvelle escalade au Moyen-Orient ou nouvelle fermeture d'Ormuz | Bascule vers le scénario défavorable (25 %) : stagflation, hausses des banques centrales | AMJ26 p. 8, 11 |
| Accord crédible et réouverture d'Ormuz | Bascule vers le scénario favorable (15 %) : désinflation, obligations soutenues | AMJ26 p. 8, 11 |
| Déception sur l'IA (capex, résultats) | Correction des actions, levier en hausse, risque sur le crédit tech | AMJ26 p. 8, 18 |
| Atteinte à l'indépendance de la Fed ou révision de l'accord de 1951 | Hausse de la prime de terme, pression sur la partie longue, dollar en baisse | AMJ26 p. 14-15 |
| Désancrage des anticipations d'inflation | Hausses supplémentaires, primes souveraines plus élevées | AMJ26 p. 7, 11 |
| Retour de la désinflation en 2027 | Baisses de la Fed (2 en 2027) ; BCE ramenée à 2,25 % au T3 2027 | AMJ26 p. 14-15, 29 |
| Élections de mi-mandat US et élections brésiliennes d'octobre | Nouvelle phase budgétaire et réglementaire ; volatilité de la dette émergente | AMJ26 p. 4, 7, 27 |

## 6. Angles morts : ce qu'un agent FI doit regarder et que ces documents ne couvrent pas

| Manque | Pourquoi c'est nécessaire | Source suggérée |
|---|---|---|
| PMI et enquêtes avancées | Absents des deux documents, alors qu'ils sont prioritaires selon le retour d'Amundi au projet | HCOB, ISM [P] ; ESI de la Commission [G] |
| Prix implicites des OIS | Indispensable pour mesurer l'écart entre le sentier d'Amundi et celui du marché (« short rates have gone too far ») | Bloomberg [P] |
| Écarts OAT-Bund et BTP-Bund | La France est absente des deux documents ; aucun niveau d'écart périphérique n'est chiffré | ECB, Bundesbank, Banque de France [G] ; Bloomberg [P] |
| Points morts et swaps d'inflation en euro | La préférence d'Amundi pour les indexés n'est chiffrée que côté US | Bloomberg [P] |
| Calendriers et résultats d'adjudications | « debt supply » est cité sans aucune donnée | AFT, Finanzagentur, Trésor US [G] |
| Niveaux d'écarts de crédit | Les écarts sont décrits sans être chiffrés | Bloomberg [P] ; FRED [G, licence ICE] |
| Positionnement (CFTC) | Absent des deux documents | CFTC [G] |
| Révisions des données | Le document ne parle que de révisions de prévisions, pas des révisions des séries publiées | ALFRED, base temps réel BCE [G] |

**Raccordement à l'index de sources du projet** : chaque indicateur ci-dessus doit avoir une ligne dans l'onglet Index_Séries (nature, délai de publication, révisions, gratuité, justification). Les identifiants de ce fichier (I1, G1, M1…) peuvent servir de lien dans la colonne « Usage dans l'agent ».

## 7. Règles de prudence pour l'agent

- Ne jamais présenter une vue d'Amundi comme la sienne. Écrire : « Amundi (juin 2026) estimait que… ; nos données à [date] indiquent… ».
- Ne jamais mélanger les deux millésimes : les sentiers de banques centrales sont inversés entre novembre 2025 et juin 2026.
- Traiter les chiffres marqués [≈] dans les conversions comme des ordres de grandeur.
- En cas de contradiction interne relevée dans le rapport (J1 à J7), s'appuyer sur la donnée brute plutôt que sur le texte d'Amundi, et le signaler dans la justification.
