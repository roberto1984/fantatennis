package com.fantatennis.app.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import com.fantatennis.app.data.SessionStore
import com.fantatennis.app.data.TournamentDto

sealed interface Route {
    data object Home : Route
    data object Standings : Route
    data object Roster : Route
    data class Lineup(val tournament: TournamentDto) : Route
    data class Results(val tournament: TournamentDto) : Route
}

@Composable
fun FantaTennisTheme(content: @Composable () -> Unit) {
    val dark = isSystemInDarkTheme()
    val context = LocalContext.current
    val colors = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.S) {
        if (dark) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
    } else {
        if (dark) darkColorScheme() else lightColorScheme()
    }
    MaterialTheme(colorScheme = colors, content = content)
}

@Composable
fun FantaTennisApp() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val session = remember { SessionStore(context) }
    val app = remember { AppState(session, scope) }
    val state by app.state.collectAsState()

    var loggedIn by remember { mutableStateOf(session.token != null) }
    var route by remember { mutableStateOf<Route>(Route.Home) }

    LaunchedEffect(Unit) {
        if (session.token != null) {
            app.resumeSession()
            app.refreshHome()
        }
    }

    // Se il token scade (401) o l'utente esce, si torna alla schermata di login.
    LaunchedEffect(state) {
        if (!app.isLoggedIn) {
            loggedIn = false
            route = Route.Home
        }
    }

    FantaTennisTheme {
        if (!loggedIn) {
            LoginScreen(
                state = state,
                baseUrl = app.baseUrl,
                onLogin = { username, password, server ->
                    app.updateBaseUrl(server)
                    app.login(username, password) {
                        loggedIn = true
                        route = Route.Home
                        app.refreshHome()
                    }
                },
            )
        } else {
            Scaffold(
                bottomBar = {
                    NavigationBar {
                        NavigationBarItem(
                            selected = route == Route.Home,
                            onClick = { route = Route.Home },
                            icon = { Text("🏆") },
                            label = { Text("Tornei") },
                        )
                        NavigationBarItem(
                            selected = route == Route.Roster,
                            onClick = {
                                app.loadRoster()
                                route = Route.Roster
                            },
                            icon = { Text("🎾") },
                            label = { Text("Rosa") },
                        )
                        NavigationBarItem(
                            selected = route == Route.Standings,
                            onClick = {
                                app.loadStandings()
                                route = Route.Standings
                            },
                            icon = { Text("📊") },
                            label = { Text("Classifica") },
                        )
                    }
                },
            ) { padding ->
                ScreenContent(
                    route = route,
                    state = state,
                    app = app,
                    modifier = Modifier.padding(padding),
                    onNavigate = { route = it },
                )
            }
        }
    }
}

@Composable
private fun ScreenContent(
    route: Route,
    state: UiState,
    app: AppState,
    modifier: Modifier = Modifier,
    onNavigate: (Route) -> Unit,
) {
    val isPresident = state.user?.role == "PRESIDENT"
    androidx.compose.foundation.layout.Box(modifier) {
        when (route) {
            Route.Home -> HomeScreen(
                state = state,
                onOpenLineup = { tournament ->
                    app.clearLineup()
                    app.loadRoster()
                    onNavigate(Route.Lineup(tournament))
                },
                onOpenResults = { tournament ->
                    app.clearScoreboard()
                    if (state.participants.isEmpty()) app.loadParticipants()
                    onNavigate(Route.Results(tournament))
                },
                onOpenStandings = {
                    app.loadStandings()
                    onNavigate(Route.Standings)
                },
                onOpenRoster = {
                    app.loadRoster()
                    onNavigate(Route.Roster)
                },
                onRefresh = { app.refreshHome() },
                onLogout = { app.logout() },
            )

            Route.Standings -> StandingsScreen(state, onBack = { onNavigate(Route.Home) })
            Route.Roster -> RosterScreen(state, onBack = { onNavigate(Route.Home) })

            is Route.Lineup -> LineupScreen(
                state = state,
                tournament = route.tournament,
                onBack = { onNavigate(Route.Home) },
                onLoad = { app.loadLineup(route.tournament.id) },
                onSave = { submission -> app.saveLineup(route.tournament.id, submission) },
            )

            is Route.Results -> ResultsScreen(
                state = state,
                tournament = route.tournament,
                isPresident = isPresident,
                onBack = { onNavigate(Route.Home) },
                onLoad = { app.loadScoreboard(route.tournament.id) },
                onScore = { fixtureId ->
                    app.scoreFixture(fixtureId, route.tournament.id)
                    app.loadStandings()
                },
            )
        }

        if (state.loading && state.tournaments.isEmpty()) {
            androidx.compose.foundation.layout.Box(
                modifier = Modifier.fillMaxSize(),
                contentAlignment = Alignment.Center,
            ) {
                CircularProgressIndicator()
            }
        }
    }
}

