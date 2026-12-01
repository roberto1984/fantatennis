import { Category, MAX_SETS, PlayerWeek, SLOTS_PER_SET, SetSlot, starterCount } from './types.js';

/** Massimo numero di riserve schierabili. */
export const MAX_RESERVES = 2;

/** Dimensione della rosa. */
export const ROSTER_SIZE = 22;

export interface LineupSubmission {
  /** Un array di 3 playerId per ogni set (3 set per ATP/Masters, 5 per gli Slam). */
  sets: number[][];
  /** Riserve in ordine di ingresso (0-2). */
  reserves: number[];
}

/** Tutti i tennis player della lega (anagrafica). */
export interface PlayerCatalogEntry {
  id: number;
  name: string;
}

function duplicates(values: number[]): number[] {
  const seen = new Set<number>();
  const dup = new Set<number>();
  for (const value of values) {
    if (seen.has(value)) dup.add(value);
    seen.add(value);
  }
  return [...dup];
}

/**
 * Valida una formazione rispetto a categoria del torneo e rosa del partecipante.
 * Ritorna la lista degli errori (vuota se la formazione e' valida).
 */
export function validateLineup(
  category: Category,
  rosterIds: number[],
  submission: LineupSubmission,
): string[] {
  const errors: string[] = [];
  const expectedSets = MAX_SETS[category];
  const expectedStarters = starterCount(category);

  if (!Array.isArray(submission.sets)) {
    errors.push('Formazione non valida: manca l\'elenco dei set');
    return errors;
  }
  if (submission.sets.length !== expectedSets) {
    errors.push(
      `La categoria ${category} richiede ${expectedSets} set (${expectedStarters} titolari), ricevuti ${submission.sets.length}`,
    );
  }

  submission.sets.forEach((set, index) => {
    if (!Array.isArray(set) || set.length !== SLOTS_PER_SET) {
      errors.push(`Il set ${index + 1} deve contenere esattamente ${SLOTS_PER_SET} tennisti`);
    }
  });

  const starters = submission.sets.flat();
  if (starters.length !== expectedStarters) {
    errors.push(`Servono esattamente ${expectedStarters} titolari, ricevuti ${starters.length}`);
  }

  const reserves = submission.reserves ?? [];
  if (reserves.length > MAX_RESERVES) {
    errors.push(`Massimo ${MAX_RESERVES} riserve, ricevute ${reserves.length}`);
  }

  const rosterSet = new Set(rosterIds);
  const allIds = [...starters, ...reserves];
  for (const id of allIds) {
    if (!rosterSet.has(id)) {
      errors.push(`Il tennista ${id} non fa parte della tua rosa`);
    }
  }

  for (const id of duplicates(allIds)) {
    errors.push(`Il tennista ${id} e' schierato piu' di una volta`);
  }

  return errors;
}

/** Dati settimanali "vuoti": tennista che non ha giocato (0 punti). */
export function emptyWeek(playerId: number, name: string): PlayerWeek {
  return {
    playerId,
    name,
    atpPoints: 0,
    played: false,
    retired: false,
    entryList: 9999,
    atpRank: 9999,
  };
}

export interface Substitution {
  setIndex: number;
  slotIndex: number;
  out: { playerId: number; name: string };
  in: { playerId: number; name: string } | null;
}

export interface ResolvedLineup {
  sets: SetSlot[][];
  substitutions: Substitution[];
}

/**
 * Applica le riserve: se un titolare non ha giocato entra la prima riserva
 * disponibile (in ordine di scrittura) che ha giocato. Se nessuna riserva ha
 * giocato, lo slot resta al titolare con 0 punti ("vale il titolare suo malgrado").
 * Una riserva gia' entrata non puo' entrare due volte.
 */
export function applyReserves(
  submission: LineupSubmission,
  weekByPlayer: Map<number, PlayerWeek>,
  catalog: Map<number, PlayerCatalogEntry>,
): ResolvedLineup {
  const nameOf = (id: number) => weekByPlayer.get(id)?.name ?? catalog.get(id)?.name ?? `#${id}`;
  const weekOf = (id: number) => weekByPlayer.get(id) ?? emptyWeek(id, nameOf(id));

  const usedReserves = new Set<number>();
  const substitutions: Substitution[] = [];

  const sets: SetSlot[][] = submission.sets.map((set, setIndex) =>
    set.map((playerId, slotIndex) => {
      const titolare = weekOf(playerId);
      if (titolare.played) {
        return { ...titolare, isReserve: false };
      }

      // cerca la prima riserva disponibile che ha giocato
      const reserveId = (submission.reserves ?? []).find((id) => {
        if (usedReserves.has(id)) return false;
        return weekOf(id).played;
      });

      if (reserveId === undefined) {
        substitutions.push({
          setIndex,
          slotIndex,
          out: { playerId, name: titolare.name },
          in: null,
        });
        // "vale il titolare suo malgrado senza punti ATP"
        return { ...titolare, atpPoints: 0, isReserve: false };
      }

      usedReserves.add(reserveId);
      const reserve = weekOf(reserveId);
      substitutions.push({
        setIndex,
        slotIndex,
        out: { playerId, name: titolare.name },
        in: { playerId: reserveId, name: reserve.name },
      });
      return { ...reserve, isReserve: true };
    }),
  );

  return { sets, substitutions };
}
