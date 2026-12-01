package com.fantatennis.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.fantatennis.app.data.LineupSubmissionDto
import com.fantatennis.app.data.PlayerDto
import com.fantatennis.app.data.TournamentDto

private data class SlotTarget(val setIndex: Int, val slotIndex: Int)

@Composable
fun LineupScreen(
    state: UiState,
    tournament: TournamentDto,
    onBack: () -> Unit,
    onLoad: () -> Unit,
    onSave: (LineupSubmissionDto) -> Unit,
) {
    val setsRequired = if (tournament.category == "SLAM") 5 else 3
    var sets by remember(tournament.id) {
        mutableStateOf(List(setsRequired) { listOf<Int?>(null, null, null) })
    }
    var reserves by remember(tournament.id) { mutableStateOf(listOf<Int?>(null, null)) }
    var pickerTarget by remember { mutableStateOf<SlotTarget?>(null) }
    var pickerReserve by remember { mutableStateOf<Int?>(null) }
    var appliedLineupAt by remember(tournament.id) { mutableStateOf<String?>(null) }

    LaunchedEffect(tournament.id) { onLoad() }

    LaunchedEffect(state.lineup?.submittedAt) {
        val lineup = state.lineup ?: return@LaunchedEffect
        if (appliedLineupAt == lineup.submittedAt) return@LaunchedEffect
        if (lineup.submission.sets.isNotEmpty()) {
            sets = List(setsRequired) { index ->
                val saved = lineup.submission.sets.getOrNull(index).orEmpty()
                List(3) { slot -> saved.getOrNull(slot) }
            }
            reserves = listOf(
                lineup.submission.reserves.getOrNull(0),
                lineup.submission.reserves.getOrNull(1),
            )
            appliedLineupAt = lineup.submittedAt
        }
    }

    val playersById = remember(state.roster) { state.roster.associateBy { it.id } }
    val used = (sets.flatten() + reserves).filterNotNull().toSet()

    fun nameOf(id: Int?): String = id?.let { playersById[it]?.name ?: "Tennista $it" } ?: "Scegli…"

    val complete = sets.all { set -> set.all { it != null } }

    if (pickerTarget != null) {
        val target = pickerTarget!!
        val current = sets[target.setIndex][target.slotIndex]
        PlayerPicker(
            title = "Set ${target.setIndex + 1} · posto ${target.slotIndex + 1}",
            players = state.roster,
            excluded = used - setOfNotNull(current),
            onDismiss = { pickerTarget = null },
            onClear = {
                sets = sets.mapIndexed { setIndex, set ->
                    if (setIndex != target.setIndex) set
                    else set.mapIndexed { slotIndex, value ->
                        if (slotIndex == target.slotIndex) null else value
                    }
                }
                pickerTarget = null
            },
            onPick = { playerId ->
                sets = sets.mapIndexed { setIndex, set ->
                    if (setIndex != target.setIndex) set
                    else set.mapIndexed { slotIndex, value ->
                        if (slotIndex == target.slotIndex) playerId else value
                    }
                }
                pickerTarget = null
            },
        )
    }

    if (pickerReserve != null) {
        val index = pickerReserve!!
        val current = reserves[index]
        PlayerPicker(
            title = "Riserva ${index + 1}",
            players = state.roster,
            excluded = used - setOfNotNull(current),
            onDismiss = { pickerReserve = null },
            onClear = {
                reserves = reserves.mapIndexed { i, value -> if (i == index) null else value }
                pickerReserve = null
            },
            onPick = { playerId ->
                reserves = reserves.mapIndexed { i, value -> if (i == index) playerId else value }
                pickerReserve = null
            },
        )
    }

    LazyColumn(
        contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Column {
                Text(
                    tournament.name,
                    style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    "${categoryLabel(tournament.category)} · scadenza ${formatKickoff(tournament.firstMatchAt)}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                state.lineup?.let { lineup ->
                    Text(
                        if (lineup.inherited) {
                            "Stai vedendo la formazione ereditata dalla settimana precedente"
                        } else {
                            "Ultimo invio: ${formatKickoff(lineup.submittedAt ?: "")}"
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
                TextButton(onClick = onBack) { Text("← Torna ai tornei") }
            }
        }

        items(setsRequired) { setIndex ->
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "Set ${setIndex + 1}",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                    )
                    sets[setIndex].forEachIndexed { slotIndex, playerId ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                listOf("1° incrocio", "2° incrocio", "3° incrocio")[slotIndex],
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.weight(1f),
                            )
                            OutlinedButton(onClick = { pickerTarget = SlotTarget(setIndex, slotIndex) }) {
                                Text(nameOf(playerId))
                            }
                        }
                    }
                }
            }
        }

        item {
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Riserve (in ordine di ingresso)", fontWeight = FontWeight.SemiBold)
                    reserves.forEachIndexed { index, playerId ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("Riserva ${index + 1}", modifier = Modifier.weight(1f))
                            OutlinedButton(onClick = { pickerReserve = index }) { Text(nameOf(playerId)) }
                        }
                    }
                    Text(
                        "Entra la prima riserva che ha giocato quando un titolare non scende in campo. " +
                            "Le riserve sono facoltative.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Button(
                    onClick = {
                        onSave(
                            LineupSubmissionDto(
                                sets = sets.map { set -> set.mapNotNull { it } },
                                reserves = reserves.mapNotNull { it },
                            ),
                        )
                    },
                    enabled = complete && !state.loading,
                ) { Text("Salva formazione") }
                if (!complete) {
                    Text(
                        "Completa tutti i posti per inviare",
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }

        state.error?.let { item { ErrorText(it) } }
        state.message?.let { item { Text(it, color = MaterialTheme.colorScheme.primary) } }
        item { Spacer(Modifier.height(24.dp)) }
    }
}

@Composable
private fun PlayerPicker(
    title: String,
    players: List<PlayerDto>,
    excluded: Set<Int>,
    onDismiss: () -> Unit,
    onClear: () -> Unit,
    onPick: (Int) -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = {
            LazyColumn(modifier = Modifier.height(360.dp)) {
                val available = players.filter { it.id !in excluded }
                items(available) { player ->
                    TextButton(
                        onClick = { onPick(player.id) },
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(player.name, modifier = Modifier.fillMaxWidth())
                    }
                }
                if (available.isEmpty()) {
                    item { Text("Nessun tennista disponibile") }
                }
            }
        },
        confirmButton = { TextButton(onClick = onClear) { Text("Svuota") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Annulla") } },
    )
}

