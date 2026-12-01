# Regolamento FantaTennis — interpretazioni codificate

Questo documento descrive le regole **così come sono implementate** nel motore
(`server/src/domain/`) e nei servizi (`server/src/services/`). Dove il
regolamento originale lasciava spazio a dubbi, qui è indicata la scelta fatta.

## 1. Rosa

- Ogni partecipante schiera una **rosa di 22 tennisti** (`ROSTER_SIZE` in
  `domain/lineup.ts`), scelti dal catalogo `tennis_players`.
- La rosa è legata alla stagione (`roster_entries`), non al singolo torneo.
- La validazione rifiuta rose con un numero di tennisti diverso da 22
  (`setRoster` → errore 400 con messaggio che cita il numero atteso).

## 2. Formazione settimanale

- **Titolari**: 9 per ATP e Masters 1000 (3 set × 3 tennisti), 15 per gli Slam
  (5 set × 3). Fonte: `MAX_SETS` e `starterCount()` in `domain/types.ts`.
- **Riserve**: da 0 a 2 (`MAX_RESERVES = 2`), in **ordine di ingresso**.
- Ogni tennista (titolare o riserva) può comparire una sola volta; ogni id deve
  appartenere alla rosa del partecipante (`validateLineup`).
- L'ordine dei 3 tennisti dentro un set **non conta**: prima del calcolo il set
  viene riordinato per punti ATP della settimana, poi classifica ATP, poi entry
  list, poi nome (`rankSlots`). Conta invece **quale set** (1..3 / 1..5) viene
  consegnato: i set si giocano in sequenza.

## 3. Scadenza e formazioni ereditate

- La scadenza è `tournaments.first_match_at` (inizio del primo match del
  tabellone principale).
- Dopo la scadenza `PUT /api/tournaments/:id/lineup` risponde **409**; il
  presidente può forzare con `?force=1`.
- Prima della scadenza le formazioni **altrui** non sono visibili (403), tranne
  al presidente.
- Se un partecipante non consegna, si usa la **formazione dell'ultimo torneo
  precedente della stessa stagione** in cui ha consegnato
  (`previousLineup`, ordinamento per `first_match_at DESC`). La risposta espone
  `inherited: true`.
- Una formazione ereditata **non** viene copiata nella tabella `lineups` del
  torneo corrente: resta un riferimento al torneo di origine.
- Se non esiste alcuna formazione precedente, il calcolo del risultato fallisce
  con 400 («non ha mai consegnato una formazione»).

## 4. Ordine di servizio

Il "primo giocatore a servire" è chi ha consegnato **prima** la formazione:

1. se solo uno dei due ha una formazione **ereditata**, serve secondo;
2. altrimenti vince chi ha `submittedAt` minore (ISO 8601, confronto di stringhe);
3. a parità esatta serve la squadra di casa.

L'ordine di servizio influenza solo i game del set (vedi §6), mai i break.

## 5. Break: confronto dei 3 incroci

Per ogni set si affrontano, nell'ordine di ranking interno:

| incrocio | casa | ospite |
|---|---|---|
| 1 | miglior tennista | miglior tennista |
| 2 | secondo | secondo |
| 3 | terzo | terzo |

Regola del singolo incrocio (`resolvePair`):

1. **più punti ATP** nella settimana → break (motivo `ATP_POINTS`);
2. punti uguali → break a chi ha **concluso il match** (`played && !retired`),
   l'altro si è ritirato o non ha giocato (motivo `COMPLETED_MATCH`);
3. punti uguali e stesso stato → **nessun break** (`DRAW`).

I punti ATP includono quelli conquistati nei **challenger** della settimana: il
presidente inserisce il totale settimanale, non solo i punti del torneo ATP.

## 6. Da break a game

Con `winnerBreaks` = break del lato che vince il set e `loserBreaks` = break
dell'altro (`gamesFromBreaks`):

| break | game | note |
|---|---|---|
| 3-0 | 6-0 | |
| 2-0 | 6-1 | se il vincente serviva per primo |
| 2-0 | 6-2 | se il vincente serviva per secondo |
| 1-0 | 6-3 | se il vincente serviva per primo |
| 1-0 | 6-4 | se il vincente serviva per secondo |
| 2-1 (o comunque loserBreaks > 0) | 7-5 | «break alternati» |
| parità di break | 7-6 | set deciso al tie-break (vedi §7) |

## 7. Tie-break del set (parità di break)

Applicato in `resolveSetTiebreak`, nell'ordine:

1. **somma dei punti ATP** dei 3 tennisti del set (motivo `POINTS_SUM`);
2. **somma delle entry list**, vince il numero più basso (`ENTRY_LIST_SUM`);
3. criterio configurabile per stagione (`PUT /api/season/tiebreak`):
   - `BEST_PLAYER_RANKING` (default): vince chi schiera il tennista con la
     **migliore classifica ATP** (numero più basso);
   - `HIGHEST_ENTRY_LIST`: si guarda il tennista con l'entry list più alta
     (numero più alto) e vince chi di questi ha la migliore classifica ATP.
4. fallback deterministico: confronto delle classifiche ATP ordinate, poi dei
   nomi in ordine alfabetico (`FALLBACK_ATP_RANK`).

Tutti i motivi sono esposti in `detail.sets[].tiebreakReason` per la UI.

## 8. Riserve

`applyReserves` lavora su ogni slot del set:

- se il titolare ha **giocato** (`played = true`, anche se poi ritirato), resta
  in campo;
- altrimenti entra la **prima riserva dell'elenco** che non è ancora entrata e
  che ha giocato;
- se nessuna riserva ha giocato, lo slot resta al titolare **con 0 punti**
  («vale il titolare suo malgrado»);
- una riserva entrata non può sostituire un secondo titolare; ogni sostituzione
  è registrata in `detail.substitutions`.

## 9. Punteggio del match

- Al meglio dei 3 set (ATP, Masters 1000) o dei 5 (Slam): si ferma appena una
  squadra raggiunge 2 (o 3) set.
- I game totali sono la somma dei game dei set giocati.
- **Punti classifica per vittoria** (`WEEKLY_WIN_POINTS`): Slam **3**, Masters
  1000 **2**, ATP **1**. Nessun punto per il perdente.
- Il torneo passa a `SCORED` quando tutte le sue partite hanno un risultato.

## 10. Classifica generale

`services/standings.ts`, ordinamento:

1. **punti settimanali** (somma dei punti vittoria);
2. **scontri diretti** (bilancio vittorie/sconfitte tra i due);
3. **differenza set** (set vinti − set persi);
4. **differenza game**;
5. **nome visualizzato** (ordine alfabetico), per determinismo.

Sono inclusi solo i partecipanti con almeno una voce in `roster_entries` della
stagione; partite tra utenti non più in rosa vengono ignorate.

## 11. Calendario e tabellone

- Il presidente crea i tornei (`POST /api/tournaments`) con categoria, settimana
  e `firstMatchAt`.
- I punti settimanali si caricano con `PUT /api/tournaments/:id/entries`
  (punti ATP, `played`, `retired`, entry list, classifica ATP).
- Gli accoppiamenti si creano uno alla volta con
  `POST /api/tournaments/:id/fixtures` (il seed ne genera uno completo a 4
  partecipanti).
- Il calcolo è idempotente: ricalcolare una partita sovrascrive il risultato
  precedente (`ON CONFLICT (fixture_id) DO UPDATE`).

