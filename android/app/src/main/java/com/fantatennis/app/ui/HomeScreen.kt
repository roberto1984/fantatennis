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
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.fantatennis.app.data.TournamentDto
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

private val dateFormatter = DateTimeFormatter.ofPattern("EEE d MMM · HH:mm", Locale.ITALIAN)

fun formatKickoff(iso: String): String = runCatching {
    OffsetDateTime.parse(iso).format(dateFormatter)
}.getOrDefault(iso)

fun categoryLabel(category: String): String = when (category) {
    "SLAM" -> "Slam · 15 titolari"
    "MASTERS_1000" -> "Masters 1000 · 9 titolari"
    else -> "ATP · 9 titolari"
}

@Composable
fun HomeScreen(
    state: UiState,
    onOpenLineup: (TournamentDto) -> Unit,
    onOpenResults: (TournamentDto) -> Unit,
    onOpenStandings: () -> Unit,
    onOpenRoster: () -> Unit,
    onRefresh: () -> Unit,
    onLogout: () -> Unit,
) {
    LazyColumn(
        modifier = Modifier.fillMaxWidth(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Column {
                Text(
                    state.season?.name ?: "Stagione",
                    style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    "Ciao ${state.user?.displayName ?: ""} · ${state.user?.role ?: ""}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    TextButton(onClick = onRefresh) { Text("Aggiorna") }
                    Spacer(Modifier.weight(1f))
                    TextButton(onClick = onLogout) { Text("Esci") }
                }
            }
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                AssistChip(onClick = onOpenRoster, label = { Text("La mia rosa") })
                AssistChip(onClick = onOpenStandings, label = { Text("Classifica") })
            }
        }

        if (state.tournaments.isEmpty()) {
            item {
                Text(
                    "Nessun torneo in calendario. Il presidente deve crearne uno.",
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
        }

        items(state.tournaments) { tournament ->
            TournamentCard(
                tournament = tournament,
                onOpenLineup = { onOpenLineup(tournament) },
                onOpenResults = { onOpenResults(tournament) },
            )
        }

        state.error?.let { error ->
            item { ErrorText(error) }
        }
        item { Spacer(Modifier.height(24.dp)) }
    }
}

@Composable
private fun TournamentCard(
    tournament: TournamentDto,
    onOpenLineup: () -> Unit,
    onOpenResults: () -> Unit,
) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(tournament.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            Text(categoryLabel(tournament.category), style = MaterialTheme.typography.bodySmall)
            Text(
                "${tournament.weekLabel} · scadenza ${formatKickoff(tournament.firstMatchAt)}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                TextButton(onClick = onOpenLineup) { Text("Formazione") }
                TextButton(onClick = onOpenResults) { Text("Risultati") }
                Spacer(Modifier.weight(1f))
                Text(
                    when (tournament.status) {
                        "SCORED" -> "Calcolato"
                        "CLOSED" -> "Chiuso"
                        else -> "Aperto"
                    },
                    style = MaterialTheme.typography.labelMedium,
                )
            }
        }
    }
}
