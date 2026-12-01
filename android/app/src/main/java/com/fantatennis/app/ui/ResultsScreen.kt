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
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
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
import com.fantatennis.app.data.FixtureDto
import com.fantatennis.app.data.SetDetailDto
import com.fantatennis.app.data.TournamentDto

@Composable
fun ResultsScreen(
    state: UiState,
    tournament: TournamentDto,
    isPresident: Boolean,
    onBack: () -> Unit,
    onLoad: () -> Unit,
    onScore: (fixtureId: Int) -> Unit,
) {
    LaunchedEffect(tournament.id) { onLoad() }

    val names = remember(state.participants) {
        state.participants.associate { it.id to it.displayName }
    }
    fun nameOf(userId: Int): String = names[userId] ?: "Partecipante $userId"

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
                    "Tabellone e risultati",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                TextButton(onClick = onBack) { Text("← Torna ai tornei") }
            }
        }

        val fixtures = state.scoreboard?.fixtures.orEmpty()
        if (fixtures.isEmpty()) {
            item { Text("Nessun accoppiamento generato: il presidente deve creare il tabellone.") }
        }

        items(fixtures) { fixture ->
            FixtureCard(
                fixture = fixture,
                homeName = nameOf(fixture.homeUserId),
                awayName = nameOf(fixture.awayUserId),
                canScore = isPresident && fixture.result == null,
                onScore = { onScore(fixture.id) },
            )
        }

        state.error?.let { item { ErrorText(it) } }
        state.message?.let { item { Text(it, color = MaterialTheme.colorScheme.primary) } }
        item { Spacer(Modifier.height(24.dp)) }
    }
}


@Composable
private fun FixtureCard(
    fixture: FixtureDto,
    homeName: String,
    awayName: String,
    canScore: Boolean,
    onScore: () -> Unit,
) {
    var expanded by remember(fixture.id) { mutableStateOf(false) }
    val result = fixture.result

    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "Giornata ${fixture.matchday}",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.weight(1f),
                )
                if (result != null) {
                    Text(
                        "${result.homeSets}-${result.awaySets} set · ${result.homeGames}-${result.awayGames} game",
                        style = MaterialTheme.typography.labelMedium,
                    )
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(
                        homeName,
                        fontWeight = if (result?.winnerUserId == fixture.homeUserId) FontWeight.Bold else FontWeight.Normal,
                    )
                    Text(
                        awayName,
                        fontWeight = if (result?.winnerUserId == fixture.awayUserId) FontWeight.Bold else FontWeight.Normal,
                    )
                }
                if (result != null) {
                    Text(
                        "+${result.winnerPoints}",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
            }

            if (result?.detail != null) {
                TextButton(onClick = { expanded = !expanded }) {
                    Text(if (expanded) "Nascondi dettagli" else "Mostra dettagli")
                }
                if (expanded) {
                    ResultDetails(result.detail.sets)
                    Text(
                        "Serve per primo: ${if (result.detail.servedFirst == "HOME") homeName else awayName}",
                        style = MaterialTheme.typography.bodySmall,
                    )
                    if (result.detail.inherited.home || result.detail.inherited.away) {
                        Text(
                            "Formazione ereditata: " +
                                listOfNotNull(
                                    if (result.detail.inherited.home) homeName else null,
                                    if (result.detail.inherited.away) awayName else null,
                                ).joinToString(", "),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }

            if (canScore) {
                Button(onClick = onScore) { Text("Calcola risultato") }
            }
        }
    }
}


@Composable
private fun ResultDetails(sets: List<SetDetailDto>) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        sets.forEach { set ->
            HorizontalDivider()
            Text(
                "Set ${set.setIndex + 1}: ${set.homeGames}-${set.awayGames} (break ${set.homeBreaks}-${set.awayBreaks})" +
                    if (set.tiebreak) " · tiebreak" else "",
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.SemiBold,
            )
            if (set.tiebreakReason != null) {
                Text(set.tiebreakReason, style = MaterialTheme.typography.bodySmall)
            }
            set.pairs.forEach { pair ->
                Text(
                    "${pair.home.name} (${pair.home.atpPoints}) vs ${pair.away.name} (${pair.away.atpPoints})" +
                        " → ${pair.winner} · ${pair.reason}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}
