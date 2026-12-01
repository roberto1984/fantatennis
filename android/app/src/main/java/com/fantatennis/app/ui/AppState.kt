package com.fantatennis.app.ui

import com.fantatennis.app.data.ApiException
import com.fantatennis.app.data.FantaApi
import com.fantatennis.app.data.LineupDto
import com.fantatennis.app.data.LineupSubmissionDto
import com.fantatennis.app.data.ParticipantDto
import com.fantatennis.app.data.PlayerDto
import com.fantatennis.app.data.ScoreboardDto
import com.fantatennis.app.data.SeasonDto
import com.fantatennis.app.data.SessionStore
import com.fantatennis.app.data.StandingDto
import com.fantatennis.app.data.TournamentDto
import com.fantatennis.app.data.UserDto
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class UiState(
    val user: UserDto? = null,
    val season: SeasonDto? = null,
    val tournaments: List<TournamentDto> = emptyList(),
    val standings: List<StandingDto> = emptyList(),
    val participants: List<ParticipantDto> = emptyList(),
    val roster: List<PlayerDto> = emptyList(),
    val lineup: LineupDto? = null,
    val scoreboard: ScoreboardDto? = null,
    val loading: Boolean = false,
    val error: String? = null,
    val message: String? = null,
)

/**
 * Stato applicativo condiviso dalle schermate. Le chiamate di rete girano in
 * [scope] (il rememberCoroutineScope della UI principale).
 */
class AppState(
    private val session: SessionStore,
    private val scope: CoroutineScope,
) {
    private val api = FantaApi(session)

    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()

    val isLoggedIn: Boolean get() = session.token != null
    val baseUrl: String get() = session.baseUrl

    fun updateBaseUrl(value: String) {
        session.baseUrl = value
    }

    fun clearError() = _state.update { it.copy(error = null, message = null) }

    private fun launchTask(task: suspend () -> Unit) {
        scope.launch {
            _state.update { it.copy(loading = true, error = null) }
            try {
                task()
            } catch (error: Exception) {
                if (error is ApiException && error.status == 401 && session.token != null) {
                    // Token scaduto o revocato: si torna al login.
                    session.clear()
                    _state.value = UiState(error = "Sessione scaduta, esegui di nuovo il login")
                } else {
                    _state.update { it.copy(error = error.message ?: "Errore di rete") }
                }
            } finally {
                _state.update { it.copy(loading = false) }
            }
        }
    }

    fun login(username: String, password: String, onSuccess: () -> Unit = {}) = launchTask {
        val auth = api.login(username, password)
        session.saveSession(auth)
        val season = api.season()
        val tournaments = api.tournaments()
        _state.update {
            it.copy(user = auth.user, season = season, tournaments = tournaments, error = null)
        }
        onSuccess()
    }

    fun resumeSession() {
        if (session.token == null) return
        launchTask {
            val user = api.me()
            val season = api.season()
            val tournaments = api.tournaments()
            _state.update {
                it.copy(user = user, season = season, tournaments = tournaments)
            }
        }
    }

    fun logout() {
        session.clear()
        _state.value = UiState()
    }

    fun refreshHome() = launchTask {
        val season = api.season()
        val tournaments = api.tournaments()
        val standings = api.standings()
        val participants = api.participants()
        _state.update {
            it.copy(
                season = season,
                tournaments = tournaments,
                standings = standings,
                participants = participants,
            )
        }
    }

    fun loadStandings() = launchTask {
        _state.update { it.copy(standings = api.standings()) }
    }

    fun loadParticipants() = launchTask {
        _state.update { it.copy(participants = api.participants()) }
    }

    fun loadRoster(userId: Int? = null) = launchTask {
        _state.update { it.copy(roster = api.roster(userId)) }
    }

    fun loadLineup(tournamentId: Int, onLoaded: () -> Unit = {}) = launchTask {
        val lineup = api.lineup(tournamentId)
        _state.update { it.copy(lineup = lineup) }
        onLoaded()
    }

    /** Svuota la formazione in memoria quando si cambia torneo. */
    fun clearLineup() = _state.update { it.copy(lineup = null, message = null) }

    fun saveLineup(tournamentId: Int, submission: LineupSubmissionDto) = launchTask {
        val lineup = api.saveLineup(tournamentId, submission)
        _state.update { it.copy(lineup = lineup, message = "Formazione inviata") }
    }

    fun loadScoreboard(tournamentId: Int) = launchTask {
        _state.update { it.copy(scoreboard = api.scoreboard(tournamentId)) }
    }

    /** Svuota il tabellone in memoria quando si cambia torneo. */
    fun clearScoreboard() = _state.update { it.copy(scoreboard = null, message = null) }

    fun scoreFixture(fixtureId: Int, tournamentId: Int) = launchTask {
        api.scoreFixture(fixtureId)
        _state.update { it.copy(scoreboard = api.scoreboard(tournamentId), message = "Risultato calcolato") }
    }

    fun loadPlayers() = launchTask {
        _state.update { it.copy(roster = api.players()) }
    }

    fun isPresident(): Boolean = _state.value.user?.role == "PRESIDENT"
}
